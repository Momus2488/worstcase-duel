import { NextRequest, NextResponse } from "next/server";
import {
  BlueTeamRequestSchema,
  buildBlueTeamPrompts,
  extractGeminiText,
  GEMINI_THINKING_BUDGET,
  GeminiEnvelopeSchema,
  parseBlueTeamPatch,
  readJsonBodyWithLimit,
  SHARED_BLUE_MAX_OUTPUT_TOKENS,
} from "@/lib/prompts";
import {
  checkRequestRateLimit,
  sharedKeysEnabled,
  sharedRateLimiter,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_BLUE_MODEL = "gemini-3.5-flash";
const UPSTREAM_TIMEOUT_MS = 45_000;

function supportsGeminiThinkingBudget(model: string): boolean {
  return /(?:gemini-3|gemini-2\.5|gemini-flash-latest)/i.test(model);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const customKey = request.headers.get("x-gemini-key")?.trim() ?? "";
  const hasCustomKey = customKey.length > 0;

  // Enforce ingress ceiling before returning 403 so disabled shared mode never burns shared quota buckets
  if (!hasCustomKey && !sharedKeysEnabled()) {
    const ingress = sharedRateLimiter.check("global:ingress", {
      maxRequests: 600,
    });
    if (!ingress.allowed) {
      return NextResponse.json(
        {
          error: `Rate limit exceeded (${ingress.limit} requests/hour). Retry in ${ingress.retryAfterSeconds}s.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(ingress.retryAfterSeconds),
            "X-RateLimit-Limit": String(ingress.limit),
            "X-RateLimit-Remaining": "0",
          },
        }
      );
    }
    return NextResponse.json(
      {
        error:
          "This demo requires your own API keys. Use Instant Replay for a free preview.",
      },
      { status: 403 }
    );
  }

  const rate = checkRequestRateLimit(request.headers, {
    hasCustomKey,
    scope: "duel-api",
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded (${rate.limit} requests/hour). Retry in ${rate.retryAfterSeconds}s.`,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfterSeconds),
          "X-RateLimit-Limit": String(rate.limit),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  // P1 #06: Enforce hard 64KB request body cap on the raw stream BEFORE JSON.parse
  const bodyResult = await readJsonBodyWithLimit(request);
  if (!bodyResult.ok) {
    return NextResponse.json(
      { error: bodyResult.error },
      { status: bodyResult.status }
    );
  }

  const validated = BlueTeamRequestSchema.safeParse(bodyResult.data);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    const path = issue?.path?.join(".") || "request";
    return NextResponse.json(
      {
        error: `Invalid Blue Team request (${path}): ${issue?.message ?? "validation failed"}`,
      },
      { status: 400 }
    );
  }

  const reqData = validated.data;
  // Never fall back to the shared server key if the caller supplied a BYOK header
  const apiKey = hasCustomKey
    ? customKey
    : process.env.GEMINI_API_KEY?.trim() || "";
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Gemini API key not configured. Provide x-gemini-key header in API Settings or set GEMINI_API_KEY on the server.",
      },
      { status: 400 }
    );
  }

  const serverDefaultModel =
    process.env.GEMINI_BLUE_MODEL?.trim() || DEFAULT_BLUE_MODEL;

  // P1 #05: Pin model to server default and cap output tokens when using shared server quota
  const model = hasCustomKey
    ? reqData.model || serverDefaultModel
    : serverDefaultModel;

  const { systemPrompt, userPrompt } = buildBlueTeamPrompts(reqData);
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

  const generationConfig: Record<string, unknown> = {
    temperature: 0.15,
    responseMimeType: "application/json",
  };
  if (supportsGeminiThinkingBudget(model)) {
    generationConfig.thinkingConfig = {
      thinkingBudget: GEMINI_THINKING_BUDGET,
    };
  }
  if (!hasCustomKey) {
    generationConfig.maxOutputTokens = SHARED_BLUE_MAX_OUTPUT_TOKENS;
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig,
      }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)]),
    });
  } catch {
    return NextResponse.json(
      { error: "Blue Team upstream request timed out or failed to connect." },
      { status: 502 }
    );
  }

  if (!upstreamRes.ok) {
    await upstreamRes.body?.cancel().catch(() => {});
    if (upstreamRes.status === 401 || upstreamRes.status === 403) {
      return NextResponse.json(
        {
          error: "Authentication failed with Gemini API (check your API key).",
        },
        { status: 502 }
      );
    }
    if (upstreamRes.status === 429) {
      return NextResponse.json(
        { error: "Gemini API rate limit reached. Please retry shortly." },
        { status: 429 }
      );
    }
    return NextResponse.json(
      {
        error: `Gemini API returned upstream error (HTTP ${upstreamRes.status}).`,
      },
      { status: 502 }
    );
  }

  let upstreamRaw: unknown;
  try {
    upstreamRaw = await upstreamRes.json();
  } catch {
    return NextResponse.json(
      { error: "Gemini API returned malformed JSON." },
      { status: 502 }
    );
  }

  // P2 #10: Strictly validate provider JSON envelope with Zod before property access
  const envelope = GeminiEnvelopeSchema.safeParse(upstreamRaw);
  if (!envelope.success) {
    return NextResponse.json(
      { error: "Gemini API returned an invalid response envelope." },
      { status: 502 }
    );
  }

  const content = extractGeminiText(envelope.data);
  if (!content) {
    return NextResponse.json(
      { error: "Gemini API returned an empty completion." },
      { status: 502 }
    );
  }

  try {
    const patch = parseBlueTeamPatch(content, {
      round: reqData.round,
      modelUsed: model,
      fnName: reqData.fnName,
      language: reqData.language,
    });
    if (apiKey.length >= 8 && JSON.stringify(patch).includes(apiKey)) {
      throw Error("Credential in response");
    }
    return NextResponse.json(patch, {
      status: 200,
      headers: {
        "X-RateLimit-Limit": String(rate.limit),
        "X-RateLimit-Remaining": String(rate.remaining),
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Model output failed contract validation. Retry or use Instant Replay." },
      { status: 502 }
    );
  }
}
