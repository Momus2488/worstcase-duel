import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RANDOM_EQUIV_SCALES, RED_SCALED_EQUIV_SCALES } from "./sandbox-logic";
import { NextRequest } from "next/server";
import {
  BlueTeamRequestSchema,
  buildBlueTeamPrompts,
  buildRedTeamPrompts,
  extractGeminiText,
  extractJsonObject,
  MAX_CODE_LENGTH,
  parseBlueTeamPatch,
  parseRedTeamAttack,
  RedTeamRequestSchema,
} from "./prompts";
import {
  extractClientIp,
  sharedRateLimiter,
  SlidingWindowRateLimiter,
} from "./rate-limit";
import { getPresetById, PRESET_PROBLEMS } from "./presets";
import { POST as postRedTeam } from "@/app/api/red-team/route";
import { POST as postBlueTeam } from "@/app/api/blue-team/route";
import { GET as getHealth } from "@/app/api/health/route";

describe("extractJsonObject", () => {
  it("parses raw JSON object directly", () => {
    const out = extractJsonObject('{"a": 1, "b": "hello"}');
    expect(out).toEqual({ a: 1, b: "hello" });
  });

  it("strips markdown json fences and surrounding prose", () => {
    const raw = [
      "Here is the adversarial attack payload:",
      "```json",
      '{"vulnerabilityType": "O(n^2) scan", "code": "def f(x):\\n    return {x: 1}"}',
      "```",
      "Hope this helps!",
    ].join("\n");

    const out = extractJsonObject(raw);
    expect(out).toEqual({
      vulnerabilityType: "O(n^2) scan",
      code: "def f(x):\n    return {x: 1}",
    });
  });

  it("strips <think> reasoning preamble containing decoy braces", () => {
    const raw = `<think>
Let's analyze complexity O({n^2}) and test {invalid: json} before answering.
</think>
Analysis complete: {not_valid_json}
{"optimizedCode": "def foo(x):\\n    return {\\"k\\": x}", "dataStructureUsed": "HashSet"}`;

    const out = extractJsonObject(raw);
    expect(out).toEqual({
      optimizedCode: 'def foo(x):\n    return {"k": x}',
      dataStructureUsed: "HashSet",
    });
  });

  it("throws on empty or non-object JSON", () => {
    expect(() => extractJsonObject("")).toThrow();
    expect(() => extractJsonObject("no json here at all")).toThrow();
    expect(() => extractJsonObject("[1, 2, 3]")).toThrow();
  });
});

describe("Zod request validation and Red/Blue output parsers", () => {
  it("rejects RedTeamRequest with code exceeding 12,000 chars or invalid fnName", () => {
    const tooLong = RedTeamRequestSchema.safeParse({
      language: "python",
      fnName: "solve",
      code: "a".repeat(MAX_CODE_LENGTH + 1),
      round: 1,
      scaleGrid: [100, 200],
    });
    expect(tooLong.success).toBe(false);

    const badFn = RedTeamRequestSchema.safeParse({
      language: "python",
      fnName: "bad-fn()",
      code: "def solve(x): return x",
      round: 1,
      scaleGrid: [100, 200],
    });
    expect(badFn.success).toBe(false);
  });

  it("parses valid Python RedTeamAttack and falls back to sorted scaleGrid", () => {
    const raw = JSON.stringify({
      vulnerabilityType: "Quadratic list scan",
      hypothesis: "Unique elements force linear scan per iteration",
      predictedComplexity: "O(n^2)",
      generatorCode: "```python\ndef generate_worst_case(n):\n    return list(range(n))\n```",
      attackSummary: "Unique ascending sequence.",
    });

    const parsed = parseRedTeamAttack(raw, {
      round: 1,
      modelUsed: "deepseek-chat",
      fallbackScaleGrid: [1000, 250, 500],
      language: "python",
    });

    expect(parsed.round).toBe(1);
    expect(parsed.modelUsed).toBe("deepseek-chat");
    expect(parsed.scaleGrid).toEqual([250, 500, 1000]);
    expect(parsed.generatorCode).toBe(
      "def generate_worst_case(n):\n    return list(range(n))"
    );
  });

  it("safely clamps verbose descriptive fields from Red/Blue models without throwing 502", () => {
    const verboseComplexity = `O(n^2) — ${"very verbose complexity explanation ".repeat(10)}`;
    expect(verboseComplexity.length).toBeGreaterThan(120);

    const redParsed = parseRedTeamAttack(
      JSON.stringify({
        vulnerabilityType: `  ${"Quadratic Trap ".repeat(30)}  `,
        hypothesis: "H".repeat(2500),
        predictedComplexity: verboseComplexity,
        generatorCode: "def generate_worst_case(n):\n    return list(range(n))",
        attackSummary: "S".repeat(1500),
      }),
      {
        round: 2,
        modelUsed: "deepseek-chat",
        fallbackScaleGrid: [100, 200],
        language: "python",
      }
    );

    expect(redParsed.predictedComplexity.length).toBe(120);
    expect(redParsed.vulnerabilityType.length).toBe(200);
    expect(redParsed.hypothesis.length).toBe(2000);
    expect(redParsed.attackSummary.length).toBe(1000);

    const blueParsed = parseBlueTeamPatch(
      JSON.stringify({
        optimizedCode: "function solve(x) { return x; }",
        dataStructureUsed: "D".repeat(300),
        algorithmChange: "A".repeat(800),
        expectedComplexity: verboseComplexity,
        rationale: "R".repeat(4000),
      }),
      {
        round: 2,
        modelUsed: "gemini-3.5-flash",
        fnName: "solve",
        language: "javascript",
      }
    );

    expect(blueParsed.dataStructureUsed.length).toBe(200);
    expect(blueParsed.algorithmChange.length).toBe(500);
    expect(blueParsed.expectedComplexity.length).toBe(120);
    expect(blueParsed.rationale.length).toBe(3000);
  });

  it("rejects RedTeamAttack missing required generator function name", () => {
    const raw = JSON.stringify({
      vulnerabilityType: "Quadratic scan",
      hypothesis: "Slow loop",
      predictedComplexity: "O(n^2)",
      generatorCode: "def wrong_name(n): return list(range(n))",
      attackSummary: "Wrong signature.",
    });

    expect(() =>
      parseRedTeamAttack(raw, {
        round: 1,
        modelUsed: "deepseek-chat",
        fallbackScaleGrid: [100, 200],
        language: "python",
      })
    ).toThrow(/generate_worst_case/);
  });

  it("parses valid BlueTeamPatch and rejects patches that rename target function", () => {
    const goodRaw = JSON.stringify({
      optimizedCode: "function countSubarraysWithSum(nums, target) { return 0; }",
      dataStructureUsed: "Prefix Sum HashMap (Map)",
      algorithmChange: "Nested loop -> single-pass prefix map",
      expectedComplexity: "O(n)",
      rationale: "Tracks prefix sum counts in O(1).",
    });

    const patch = parseBlueTeamPatch(goodRaw, {
      round: 1,
      modelUsed: "gemini-3.5-flash",
      fnName: "countSubarraysWithSum",
      language: "javascript",
    });
    expect(patch.dataStructureUsed).toBe("Prefix Sum HashMap (Map)");

    const renamedRaw = JSON.stringify({
      optimizedCode: "function renamedFn(nums, target) { return 0; }",
      dataStructureUsed: "Map",
      algorithmChange: "Renamed",
      expectedComplexity: "O(n)",
      rationale: "Oops.",
    });

    expect(() =>
      parseBlueTeamPatch(renamedRaw, {
        round: 1,
        modelUsed: "gemini-3.5-flash",
        fnName: "countSubarraysWithSum",
        language: "javascript",
      })
    ).toThrow(/countSubarraysWithSum/);
  });

  it("includes equivalence counterexample repair block in Blue Team prompt", () => {
    const req = BlueTeamRequestSchema.parse({
      language: "python",
      fnName: "longest_unique_window",
      originalCode: "def longest_unique_window(nums): return len(set(nums))",
      currentCode: "def longest_unique_window(nums): return 0",
      round: 1,
      redAttack: {
        round: 1,
        vulnerabilityType: "Test",
        hypothesis: "Test",
        predictedComplexity: "O(n^2)",
        generatorCode: "def generate_worst_case(n): return list(range(n))",
        scaleGrid: [100, 200],
        attackSummary: "Test",
        modelUsed: "deepseek-chat",
      },
      beforePoints: [{ n: 100, time_ms: 10, status: "OK" }],
      beforeFit: {
        alpha: 2.0,
        r2: 0.99,
        estimatedClass: "O(n^2)",
        validPoints: 2,
        tleTriggered: false,
        maxOkN: 200,
        maxOkMs: 40,
      },
      failedEquivalence: {
        layer: "edge",
        inputSummary: "[[1, 2, 1]]",
        expectedSummary: "2",
        actualSummary: "3",
      },
    });

    const { userPrompt } = buildBlueTeamPrompts(req);
    expect(userPrompt).toContain("CRITICAL EQUIVALENCE FAILURE");
    expect(userPrompt).toContain("[[1, 2, 1]]");

    const redPrompts = buildRedTeamPrompts({
      language: "javascript",
      fnName: "processEventQueue",
      code: "function processEventQueue(e, w) { return [0,0,0]; }",
      round: 2,
      previousRoundSummary: "Round 1 used Set",
      scaleGrid: [100, 200],
    });
    expect(redPrompts.systemPrompt).toContain("function generateWorstCase(n)");
    expect(redPrompts.userPrompt).toContain("Round 1 used Set");
  });
});

describe("SlidingWindowRateLimiter", () => {
  it("enforces per-IP limit, resets after window, and bypasses for BYOK", () => {
    const limiter = new SlidingWindowRateLimiter(2, 60_000);
    const t0 = 1_700_000_000_000;

    const r1 = limiter.check("1.2.3.4", { now: t0 });
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);

    const r2 = limiter.check("1.2.3.4", { now: t0 + 10_000 });
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);

    const r3 = limiter.check("1.2.3.4", { now: t0 + 20_000 });
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBe(40);

    // Custom API key bypasses rate limit without blocking
    const byok = limiter.check("1.2.3.4", {
      now: t0 + 25_000,
      hasCustomKey: true,
    });
    expect(byok.allowed).toBe(true);
    expect(byok.bypassed).toBe(true);

    // Different IP is unaffected
    const otherIp = limiter.check("5.6.7.8", { now: t0 + 25_000 });
    expect(otherIp.allowed).toBe(true);

    // After first request expires from the 60s sliding window, allowed again
    const r4 = limiter.check("1.2.3.4", { now: t0 + 60_001 });
    expect(r4.allowed).toBe(true);
  });

  it("ignores untrusted forwarded headers", () => {
    const h = new Headers({
      "x-forwarded-for": "203.0.113.10, 10.0.0.1",
      "x-real-ip": "198.51.100.2",
    });
    expect(extractClientIp(h)).toBe("unverified");
  });
});

describe("PRESET_PROBLEMS validity and JS equivalence verification", () => {
  it("contains all 6 required presets (4 Python + 2 JavaScript)", () => {
    expect(PRESET_PROBLEMS).toHaveLength(6);

    const ids = PRESET_PROBLEMS.map((p) => p.id);
    expect(ids).toEqual([
      "sliding_window_dup",
      "range_sum_updates",
      "prefix_log_search",
      "stream_top_k",
      "queue_dedup_shift",
      "subarray_target_sum",
    ]);

    const pyCount = PRESET_PROBLEMS.filter((p) => p.language === "python").length;
    const jsCount = PRESET_PROBLEMS.filter((p) => p.language === "javascript").length;
    expect(pyCount).toBe(4);
    expect(jsCount).toBe(2);

    expect(getPresetById("range_sum_updates").fnName).toBe("process_range_queries");
    expect(getPresetById("non_existent_id").id).toBe(PRESET_PROBLEMS[0].id);
  });

  it("validates metadata, edgeCasesJson, and complete replayRounds for every preset", () => {
    for (const preset of PRESET_PROBLEMS) {
      const edgeCases: unknown = JSON.parse(preset.edgeCasesJson);
      expect(Array.isArray(edgeCases)).toBe(true);
      expect((edgeCases as unknown[]).length).toBeGreaterThanOrEqual(3);
      for (const tc of edgeCases as unknown[]) {
        expect(Array.isArray(tc)).toBe(true);
      }

      expect(preset.defaultScaleGrid.length).toBeGreaterThanOrEqual(4);
      expect(preset.replayRounds.length).toBeGreaterThanOrEqual(1);

      for (const round of preset.replayRounds) {
        if (preset.language === "python") {
          expect(round.redAttack.generatorCode).toContain("def generate_worst_case(");
          expect(round.bluePatch.optimizedCode).toContain(`def ${preset.fnName}(`);
        } else {
          expect(round.redAttack.generatorCode).toContain("function generateWorstCase(");
          expect(round.bluePatch.optimizedCode).toContain(`function ${preset.fnName}(`);
        }
        expect(round.beforePoints.length).toBeGreaterThanOrEqual(4);
        expect(round.afterPoints.length).toBeGreaterThanOrEqual(4);
        expect(round.equivalence.passed).toBe(true);
      }

      const finalRound = preset.replayRounds[preset.replayRounds.length - 1];
      expect(finalRound.status).toBe("blue_won");
      expect(finalRound.speedup).not.toBeNull();
      expect(finalRound.speedup!).toBeGreaterThan(10);
    }
  });

  it("executes JS presets end-to-end and proves slowCode === optimizedCode equivalence", () => {
    const jsPresets = PRESET_PROBLEMS.filter((p) => p.language === "javascript");

    for (const preset of jsPresets) {
      const slowFn = new Function(
        `${preset.slowCode}\nreturn ${preset.fnName};`
      )() as (...args: unknown[]) => unknown;
      const randomGen = new Function(
        `${preset.randomGenCode}\nreturn generateRandom;`
      )() as (n: number) => unknown[];

      const finalRound = preset.replayRounds[preset.replayRounds.length - 1];
      const optFn = new Function(
        `${finalRound.bluePatch.optimizedCode}\nreturn ${preset.fnName};`
      )() as (...args: unknown[]) => unknown;
      const redGen = new Function(
        `${finalRound.redAttack.generatorCode}\nreturn generateWorstCase;`
      )() as (n: number) => unknown[];

      // Layer 1: Edge cases
      const edges = JSON.parse(preset.edgeCasesJson) as unknown[][];
      for (const args of edges) {
        const expected = slowFn(...structuredClone(args));
        const actual = optFn(...structuredClone(args));
        expect(actual).toEqual(expected);
      }

      // Layer 2: Random generated cases
      for (const n of RANDOM_EQUIV_SCALES) {
        const args = randomGen(n);
        const expected = slowFn(...structuredClone(args));
        const actual = optFn(...structuredClone(args));
        expect(actual).toEqual(expected);
      }

      // Layer 3: Scaled-down Red worst-case inputs
      for (const n of RED_SCALED_EQUIV_SCALES) {
        const args = redGen(n);
        const expected = slowFn(...structuredClone(args));
        const actual = optFn(...structuredClone(args));
        expect(actual).toEqual(expected);
      }
    }
  });
});

describe("API routes (/api/red-team and /api/blue-team)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    sharedRateLimiter.reset();
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.RATE_LIMIT_MAX_PER_HOUR;
    delete process.env.SHARED_DEMO_KEYS;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    sharedRateLimiter.reset();
  });

  it("POST /api/red-team validates payload, calls DeepSeek, and returns RedTeamAttack", async () => {
    const fakeKey = "sk-test-red-secret-1234567890";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  vulnerabilityType: "Quadratic list scan",
                  hypothesis: "Linear scan inside loop",
                  predictedComplexity: "O(n^2)",
                  generatorCode: "def generate_worst_case(n):\n    return list(range(n))",
                  scaleGrid: [100, 200, 400],
                  attackSummary: "Ascending unique integers.",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const req = new NextRequest("http://localhost:3000/api/red-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-deepseek-key": fakeKey,
      },
      body: JSON.stringify({
        language: "python",
        fnName: "longest_unique_window",
        code: "def longest_unique_window(nums): return len(nums)",
        round: 1,
        scaleGrid: [100, 200, 400],
      }),
    });

    const res = await postRedTeam(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.vulnerabilityType).toBe("Quadratic list scan");
    expect(data.modelUsed).toBe("deepseek-chat");
    expect(JSON.stringify(data)).not.toContain(fakeKey);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe("https://api.deepseek.com/chat/completions");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${fakeKey}`
    );
  });

  it("POST /api/red-team enforces rate limit on server key and returns fixed safe 502 message", async () => {
    process.env.DEEPSEEK_API_KEY = "sk-server-secret-9999999999";
    process.env.RATE_LIMIT_MAX_PER_HOUR = "1";

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Upstream rejected key sk-server-secret-9999999999", {
        status: 500,
      })
    );

    const makeReq = () =>
      new NextRequest("http://localhost:3000/api/red-team", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.77",
        },
        body: JSON.stringify({
          language: "python",
          fnName: "solve",
          code: "def solve(x): return x",
          round: 1,
          scaleGrid: [10, 20],
        }),
      });

    const first = await postRedTeam(makeReq());
    expect(first.status).toBe(502);
    const errPayload = (await first.json()) as { error: string };
    expect(errPayload.error).not.toContain("sk-server-secret-9999999999");
    expect(errPayload.error).not.toContain("Upstream rejected");
    expect(errPayload.error).toContain("HTTP 500");

    const second = await postRedTeam(makeReq());
    expect(second.status).toBe(429);
    expect(second.headers.get("Retry-After")).toBeTruthy();
  });

  it("rejects >64KB request body with HTTP 413 BEFORE JSON.parse (even without Content-Length)", async () => {
    const oversizedPadding = "x".repeat(70 * 1024);
    const oversizedJson = JSON.stringify({
      language: "python",
      fnName: "solve",
      code: "def solve(x): return x",
      round: 1,
      scaleGrid: [10, 20],
      junk: oversizedPadding,
    });

    const redReq = new NextRequest("http://localhost:3000/api/red-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-deepseek-key": "sk-byok-key-1234",
      },
      body: oversizedJson,
    });
    const redRes = await postRedTeam(redReq);
    expect(redRes.status).toBe(413);
    expect(await redRes.json()).toEqual({
      error: "Request body exceeds 64KB limit",
    });

    // Also verify chunked stream without trusting spoofed tiny Content-Length header on /api/blue-team
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoded = new TextEncoder().encode(oversizedJson);
        controller.enqueue(encoded.slice(0, 32 * 1024));
        controller.enqueue(encoded.slice(32 * 1024));
        controller.close();
      },
    });
    const blueReq = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "10",
        "x-gemini-key": "AIzaByokKey1234",
      },
      body: stream,
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]);
    const blueRes = await postBlueTeam(blueReq);
    expect(blueRes.status).toBe(413);
    expect(await blueRes.json()).toEqual({
      error: "Request body exceeds 64KB limit",
    });
  });

  it("pins default model and enforces 2500 output token cap when using shared server keys", async () => {
    process.env.DEEPSEEK_API_KEY = "sk-shared-red-key";
    process.env.GEMINI_API_KEY = "AIzaSharedBlueKey";

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    vulnerabilityType: "O(n^2)",
                    hypothesis: "Slow",
                    predictedComplexity: "O(n^2)",
                    generatorCode:
                      "def generate_worst_case(n):\n    return list(range(n))",
                    scaleGrid: [100, 200],
                    attackSummary: "Unique list",
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        optimizedCode:
                          "function countSubarraysWithSum(nums, target) { return 0; }",
                        dataStructureUsed: "Map",
                        algorithmChange: "Prefix map",
                        expectedComplexity: "O(n)",
                        rationale: "O(1) lookup",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
      );

    // Red Team shared key: attempt to override model to expensive model -> must be pinned
    const redReq = new NextRequest("http://localhost:3000/api/red-team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: "python",
        fnName: "solve",
        code: "def solve(x): return x",
        round: 1,
        scaleGrid: [100, 200],
        model: "deepseek-reasoner-ultra-expensive",
      }),
    });
    const redRes = await postRedTeam(redReq);
    expect(redRes.status).toBe(200);
    const redOut = (await redRes.json()) as { modelUsed: string };
    expect(redOut.modelUsed).toBe("deepseek-chat");

    const redSentBody = JSON.parse(
      String(fetchSpy.mock.calls[0]?.[1]?.body)
    ) as { model: string; max_tokens: number };
    expect(redSentBody.model).toBe("deepseek-chat");
    expect(redSentBody.max_tokens).toBe(2500);

    // Blue Team shared key: attempt to override model -> must be pinned + maxOutputTokens=2500 + accepts SKIPPED point
    const preset = getPresetById("subarray_target_sum");
    const round = preset.replayRounds[0];
    const blueReq = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: "javascript",
        fnName: preset.fnName,
        originalCode: preset.slowCode,
        currentCode: preset.slowCode,
        round: 1,
        redAttack: round.redAttack,
        beforePoints: [
          { n: 2000, time_ms: 1500, status: "TLE" },
          { n: 5000, time_ms: null, status: "SKIPPED" },
        ],
        beforeFit: round.beforeFit,
        model: "gemini-2.5-pro-expensive",
      }),
    });
    const blueRes = await postBlueTeam(blueReq);
    expect(blueRes.status).toBe(200);
    const blueOut = (await blueRes.json()) as { modelUsed: string };
    expect(blueOut.modelUsed).toBe("gemini-3.5-flash");

    const [blueUrl, blueInit] = fetchSpy.mock.calls[1] ?? [];
    expect(String(blueUrl)).toContain("/models/gemini-3.5-flash:generateContent");
    const blueSentBody = JSON.parse(String(blueInit?.body)) as {
      generationConfig: {
        maxOutputTokens: number;
        thinkingConfig?: { thinkingBudget: number };
      };
    };
    expect(blueSentBody.generationConfig.maxOutputTokens).toBe(4096);
    expect(blueSentBody.generationConfig.thinkingConfig).toEqual({
      thinkingBudget: 512,
    });
  });

  it("ignores Gemini thought:true parts so thinking traces never pollute JSON extraction", async () => {
    expect(
      extractGeminiText({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: '{"fake": "thought trace"}' },
                { text: '{"real": true}' },
              ],
            },
          },
        ],
      })
    ).toBe('{"real": true}');

    expect(
      extractGeminiText({
        candidates: [
          {
            content: {
              parts: [{ thought: true, text: '{"only_thought": true}' }],
            },
          },
        ],
      })
    ).toBe("");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    thought: true,
                    text: '{"optimizedCode": "broken thought"}',
                  },
                  {
                    text: JSON.stringify({
                      optimizedCode:
                        "function countSubarraysWithSum(nums, target) { return 0; }",
                      dataStructureUsed: "Prefix Sum HashMap (Map)",
                      algorithmChange: "Nested loop -> Map",
                      expectedComplexity: "O(n)",
                      rationale: "Single pass.",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const preset = getPresetById("subarray_target_sum");
    const round = preset.replayRounds[0];
    const req = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gemini-key": "AIzaByokThoughtFilterTest",
      },
      body: JSON.stringify({
        language: "javascript",
        fnName: preset.fnName,
        originalCode: preset.slowCode,
        currentCode: preset.slowCode,
        round: 1,
        redAttack: round.redAttack,
        beforePoints: round.beforePoints,
        beforeFit: round.beforeFit,
      }),
    });
    const res = await postBlueTeam(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { dataStructureUsed: string };
    expect(data.dataStructureUsed).toBe("Prefix Sum HashMap (Map)");
  });

  it("handles malformed upstream JSON envelopes (null / parts: [null]) cleanly with 502", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("null", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [null] } }],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }
        )
      );

    const redReq = new NextRequest("http://localhost:3000/api/red-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-deepseek-key": "sk-byok-null-test",
      },
      body: JSON.stringify({
        language: "python",
        fnName: "solve",
        code: "def solve(x): return x",
        round: 1,
        scaleGrid: [10, 20],
      }),
    });
    const redRes = await postRedTeam(redReq);
    expect(redRes.status).toBe(502);
    expect((await redRes.json()) as { error: string }).toEqual({
      error: "DeepSeek API returned an invalid response envelope.",
    });

    const preset = getPresetById("subarray_target_sum");
    const round = preset.replayRounds[0];
    const blueReq = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gemini-key": "AIzaByokNullPartsTest",
      },
      body: JSON.stringify({
        language: "javascript",
        fnName: preset.fnName,
        originalCode: preset.slowCode,
        currentCode: preset.slowCode,
        round: 1,
        redAttack: round.redAttack,
        beforePoints: round.beforePoints,
        beforeFit: round.beforeFit,
      }),
    });
    const blueRes = await postBlueTeam(blueReq);
    expect(blueRes.status).toBe(502);
    expect((await blueRes.json()) as { error: string }).toEqual({
      error: "Gemini API returned an invalid response envelope.",
    });
  });

  it("POST /api/blue-team calls Gemini with responseMimeType JSON and x-goog-api-key header", async () => {
    const fakeKey = "AIzaSyTestGeminiSecret1234567890";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      optimizedCode:
                        "function countSubarraysWithSum(nums, target) { return 0; }",
                      dataStructureUsed: "Prefix Sum HashMap (Map)",
                      algorithmChange: "Nested loop -> Map",
                      expectedComplexity: "O(n)",
                      rationale: "Single pass prefix count.",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const preset = getPresetById("subarray_target_sum");
    const round = preset.replayRounds[0];

    const req = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gemini-key": fakeKey,
      },
      body: JSON.stringify({
        language: "javascript",
        fnName: preset.fnName,
        originalCode: preset.slowCode,
        currentCode: preset.slowCode,
        round: 1,
        redAttack: round.redAttack,
        beforePoints: round.beforePoints,
        beforeFit: round.beforeFit,
      }),
    });

    const res = await postBlueTeam(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.dataStructureUsed).toBe("Prefix Sum HashMap (Map)");
    expect(data.modelUsed).toBe("gemini-3.5-flash");
    expect(JSON.stringify(data)).not.toContain(fakeKey);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent"
    );
    expect(String(url)).not.toContain(fakeKey);
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      fakeKey
    );
    const sentBody = JSON.parse(String(init?.body)) as {
      generationConfig: { responseMimeType: string };
    };
    expect(sentBody.generationConfig.responseMimeType).toBe("application/json");
  });

  it("POST /api/blue-team returns 400 when API key is missing", async () => {
    const preset = getPresetById("subarray_target_sum");
    const round = preset.replayRounds[0];

    const req = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: "javascript",
        fnName: preset.fnName,
        originalCode: preset.slowCode,
        currentCode: preset.slowCode,
        round: 1,
        redAttack: round.redAttack,
        beforePoints: round.beforePoints,
        beforeFit: round.beforeFit,
      }),
    });

    const res = await postBlueTeam(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Gemini API key");
  });

  it("GET /api/health returns 200 ok JSON", async () => {
    const res = await getHealth();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "healthy" });
  });

  it("returns 403 (>20 times without burning shared buckets) when SHARED_DEMO_KEYS=disabled and no BYOK key", async () => {
    process.env.SHARED_DEMO_KEYS = "disabled";
    process.env.RATE_LIMIT_MAX_PER_HOUR = "5";

    for (let i = 0; i < 25; i++) {
      const req = new NextRequest("http://localhost:3000/api/red-team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: "python",
          fnName: "solve",
          code: "def solve(x): return x",
          round: 1,
          scaleGrid: [10, 20],
        }),
      });
      const res = await postRedTeam(req);
      expect(res.status).toBe(403);
    }

    const blueReq = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const blueRes = await postBlueTeam(blueReq);
    expect(blueRes.status).toBe(403);
  });

  it("falls back to fallbackScaleGrid when Red Team returns duplicate scaleGrid values like [100, 100]", () => {
    const parsed = parseRedTeamAttack(
      JSON.stringify({
        vulnerabilityType: "Quadratic scan",
        hypothesis: "Duplicate scales from model",
        predictedComplexity: "O(n^2)",
        generatorCode: "def generate_worst_case(n):\n    return list(range(n))",
        scaleGrid: [100, 100],
        attackSummary: "Duplicate scale grid.",
      }),
      {
        round: 1,
        modelUsed: "deepseek-chat",
        fallbackScaleGrid: [250, 500, 1000],
        language: "python",
      }
    );
    expect(parsed.scaleGrid).toEqual([250, 500, 1000]);
  });

  it("rejects invalid model characters with HTTP 400 on /api/red-team and /api/blue-team", async () => {
    const redReq = new NextRequest("http://localhost:3000/api/red-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-deepseek-key": "sk-byok-model-test-1234",
      },
      body: JSON.stringify({
        language: "python",
        fnName: "solve",
        code: "def solve(x): return x",
        round: 1,
        scaleGrid: [10, 20],
        model: "deepseek-chat?evil=1",
      }),
    });
    const redRes = await postRedTeam(redReq);
    expect(redRes.status).toBe(400);

    const preset = getPresetById("subarray_target_sum");
    const round = preset.replayRounds[0];
    const blueReq = new NextRequest("http://localhost:3000/api/blue-team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gemini-key": "AIzaByokModelTest1234",
      },
      body: JSON.stringify({
        language: "javascript",
        fnName: preset.fnName,
        originalCode: preset.slowCode,
        currentCode: preset.slowCode,
        round: 1,
        redAttack: round.redAttack,
        beforePoints: round.beforePoints,
        beforeFit: round.beforeFit,
        model: "gemini-3.5-flash invalid space",
      }),
    });
    const blueRes = await postBlueTeam(blueReq);
    expect(blueRes.status).toBe(400);
  });
});
