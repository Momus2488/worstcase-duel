import { NextRequest, NextResponse } from "next/server";
import {
  buildRedTeamPrompts,
  DeepSeekEnvelopeSchema,
  parseRedTeamAttack,
  readJsonBodyWithLimit,
  RedTeamRequestSchema,
  SHARED_MAX_OUTPUT_TOKENS,
} from "@/lib/prompts";
import {
  checkRequestRateLimit,
  sharedKeysEnabled,
  sharedRateLimiter,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEFAULT_RED_MODEL = "deepseek-chat";
const UPSTREAM_TIMEOUT_MS = 45_000;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const customKey = request.headers.get("x-deepseek-key")?.trim() ?? "";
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

  const validated = RedTeamRequestSchema.safeParse(bodyResult.data);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    const path = issue?.path?.join(".") || "request";
    return NextResponse.json(
      {
        error: `Invalid Red Team request (${path}): ${issue?.message ?? "validation failed"}`,
      },
      { status: 400 }
    );
  }

  const reqData = validated.data;
  // Never fall back to the shared server key if the caller supplied a BYOK header
  const apiKey = hasCustomKey
    ? customKey
    : process.env.DEEPSEEK_API_KEY?.trim() || "";
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "DeepSeek API key not configured. Provide x-deepseek-key header in API Settings or set DEEPSEEK_API_KEY on the server.",
      },
      { status: 400 }
    );
  }

  const baseUrl = (
    hasCustomKey ? DEFAULT_DEEPSEEK_BASE_URL : process.env.DEEPSEEK_BASE_URL?.trim() || DEFAULT_DEEPSEEK_BASE_URL
  ).replace(/\/+$/, "");
  const serverDefaultModel =
    process.env.DEEPSEEK_RED_MODEL?.trim() || DEFAULT_RED_MODEL;

  // P1 #05: Pin model to server default and cap output tokens when using shared server quota
  const model = hasCustomKey
    ? reqData.model || serverDefaultModel
    : serverDefaultModel;

  const { systemPrompt, userPrompt } = buildRedTeamPrompts(reqData);
  const isReasonerModel = /(?:reasoner|r1)/i.test(model);

  const payload: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };

  if (!hasCustomKey) {
    payload.max_tokens = SHARED_MAX_OUTPUT_TOKENS;
  }

  if (!isReasonerModel) {
    payload.temperature = 0.2;
    payload.response_format = { type: "json_object" };
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)]),
    });
  } catch {
    return NextResponse.json(
      { error: "Red Team upstream request timed out or failed to connect." },
      { status: 502 }
    );
  }

  if (!upstreamRes.ok) {
    await upstreamRes.body?.cancel().catch(() => {});
    if (upstreamRes.status === 401 || upstreamRes.status === 403) {
      return NextResponse.json(
        {
          error:
            "Authentication failed with DeepSeek API (check your API key).",
        },
        { status: 502 }
      );
    }
    if (upstreamRes.status === 429) {
      return NextResponse.json(
        { error: "DeepSeek API rate limit reached. Please retry shortly." },
        { status: 429 }
      );
    }
    return NextResponse.json(
      {
        error: `DeepSeek API returned upstream error (HTTP ${upstreamRes.status}).`,
      },
      { status: 502 }
    );
  }

  let upstreamRaw: unknown;
  try {
    upstreamRaw = await upstreamRes.json();
  } catch {
    return NextResponse.json(
      { error: "DeepSeek API returned malformed JSON." },
      { status: 502 }
    );
  }

  // P2 #10: Strictly validate provider JSON envelope with Zod before property access
  const envelope = DeepSeekEnvelopeSchema.safeParse(upstreamRaw);
  if (!envelope.success) {
    return NextResponse.json(
      { error: "DeepSeek API returned an invalid response envelope." },
      { status: 502 }
    );
  }

  const content = envelope.data.choices[0]?.message?.content;
  if (!content || content.trim().length === 0) {
    return NextResponse.json(
      { error: "DeepSeek API returned an empty completion." },
      { status: 502 }
    );
  }

  try {
    const attack = parseRedTeamAttack(content, {
      round: reqData.round,
      modelUsed: model,
      fallbackScaleGrid: reqData.scaleGrid,
      language: reqData.language,
    });
    if (apiKey.length >= 8 && JSON.stringify(attack).includes(apiKey)) {
      throw Error("Credential in response");
    }
    return NextResponse.json(attack, {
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
