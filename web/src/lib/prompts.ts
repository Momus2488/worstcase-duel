import { z } from "zod";
import type {
  BlueTeamPatch,
  BlueTeamRequest,
  RedTeamAttack,
  RedTeamRequest,
  SupportedLanguage,
} from "./types";

export const MAX_CODE_LENGTH = 12_000;
export const MAX_REQUEST_BODY_BYTES = 64 * 1024; // 64 KB hard cap
export const SHARED_MAX_OUTPUT_TOKENS = 2500;
export const SHARED_BLUE_MAX_OUTPUT_TOKENS = 4096;
export const GEMINI_THINKING_BUDGET = 512;

function clampedText(maxLen: number) {
  return z
    .string()
    .transform((s) => s.trim())
    .refine((s) => s.length >= 1, { message: "String must contain at least 1 character(s)" })
    .transform((s) => (s.length > maxLen ? s.slice(0, maxLen) : s));
}

export const SupportedLanguageSchema = z.enum(["python", "javascript"]);

export const BenchPointSchema = z.object({
  n: z.number().int().positive(),
  time_ms: z.number().nonnegative().nullable(),
  status: z.enum(["OK", "TLE", "ERROR", "SKIPPED"]),
  error: z.string().max(1000).optional(),
});

export const ComplexityFitSchema = z.object({
  alpha: z.number().nullable(),
  r2: z.number().nullable(),
  estimatedClass: z.string().max(120),
  validPoints: z.number().int().nonnegative(),
  tleTriggered: z.boolean(),
  maxOkN: z.number().int().nonnegative().nullable(),
  maxOkMs: z.number().nonnegative().nullable(),
});

export const RedTeamAttackSchema = z.object({
  round: z.number().int().min(1).max(10),
  vulnerabilityType: clampedText(200),
  hypothesis: clampedText(2000),
  predictedComplexity: clampedText(120),
  generatorCode: z.string().min(1).max(MAX_CODE_LENGTH),
  scaleGrid: z.array(z.number().int().positive().max(2_000_000)).min(2).max(12),
  attackSummary: clampedText(1000),
  modelUsed: clampedText(120),
});

export const FailedEquivalenceSchema = z.object({
  layer: z.enum(["edge", "random", "red_scaled"]),
  inputSummary: z.string().max(2000),
  expectedSummary: z.string().max(2000),
  actualSummary: z.string().max(2000),
  error: z.string().max(2000).optional(),
});

export const RedTeamRequestSchema: z.ZodType<RedTeamRequest> = z.object({
  language: SupportedLanguageSchema,
  fnName: z
    .string()
    .trim()
    .min(1, "fnName is required")
    .max(120)
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "fnName must be a valid identifier"),
  code: z
    .string()
    .min(1, "code is required")
    .max(MAX_CODE_LENGTH, `code exceeds maximum length of ${MAX_CODE_LENGTH} characters`),
  round: z.number().int().min(1).max(10),
  previousRoundSummary: z.string().max(4000).optional(),
  scaleGrid: z
    .array(z.number().int().positive().max(500_000))
    .min(2)
    .max(10),
  model: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9._:/-]+$/, "model contains invalid characters")
    .optional(),
});

export const BlueTeamRequestSchema: z.ZodType<BlueTeamRequest> = z.object({
  language: SupportedLanguageSchema,
  fnName: z
    .string()
    .trim()
    .min(1, "fnName is required")
    .max(120)
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "fnName must be a valid identifier"),
  originalCode: z
    .string()
    .min(1, "originalCode is required")
    .max(
      MAX_CODE_LENGTH,
      `originalCode exceeds maximum length of ${MAX_CODE_LENGTH} characters`
    ),
  currentCode: z
    .string()
    .min(1, "currentCode is required")
    .max(
      MAX_CODE_LENGTH,
      `currentCode exceeds maximum length of ${MAX_CODE_LENGTH} characters`
    ),
  round: z.number().int().min(1).max(10),
  redAttack: RedTeamAttackSchema,
  beforePoints: z.array(BenchPointSchema).max(20),
  beforeFit: ComplexityFitSchema,
  failedEquivalence: FailedEquivalenceSchema.optional(),
  model: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9._:/-]+$/, "model contains invalid characters")
    .optional(),
});

const RedTeamModelOutputSchema = z.object({
  vulnerabilityType: clampedText(200),
  hypothesis: clampedText(2000),
  predictedComplexity: clampedText(120),
  generatorCode: z.string().trim().min(1).max(MAX_CODE_LENGTH),
  scaleGrid: z
    .array(z.number().int().positive().max(500_000))
    .min(2)
    .max(10)
    .optional(),
  attackSummary: clampedText(1000),
});

const BlueTeamModelOutputSchema = z.object({
  optimizedCode: z.string().trim().min(1).max(MAX_CODE_LENGTH),
  dataStructureUsed: clampedText(200),
  algorithmChange: clampedText(500),
  expectedComplexity: clampedText(120),
  rationale: clampedText(3000),
});

export const DeepSeekEnvelopeSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z
          .object({
            content: z.string().nullable().optional(),
          })
          .nullable()
          .optional(),
      })
    )
    .min(1),
});

export const GeminiEnvelopeSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(
                z.object({
                  text: z.string().optional(),
                  thought: z.boolean().optional(),
                })
              )
              .min(1),
          })
          .nullable()
          .optional(),
        finishReason: z.string().optional(),
      })
    )
    .min(1),
});

export type ValidatedGeminiEnvelope = z.infer<typeof GeminiEnvelopeSchema>;

/**
 * 提取 Gemini 非思考（thought !== true）文本片段，避免思维链污染 JSON 解析。
 */
export function extractGeminiText(data: ValidatedGeminiEnvelope): string {
  const parts = data.candidates[0]?.content?.parts;
  if (!parts || parts.length === 0) {
    return "";
  }
  return parts
    .filter((part) => typeof part.text === "string" && part.thought !== true)
    .map((part) => part.text ?? "")
    .join("\n")
    .trim();
}

export type ReadJsonBodyResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string };

/**
 * 分块流式读取请求体并强制执行字节上限（默认 64KB），
 * 不依赖可伪造的 Content-Length 头，超限时在 JSON.parse 之前立刻中止并返回 413。
 */
export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number = MAX_REQUEST_BODY_BYTES
): Promise<ReadJsonBodyResult> {
  const declaredLen = request.headers.get("content-length");
  if (declaredLen !== null) {
    const parsedLen = Number.parseInt(declaredLen, 10);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Request body exceeds 64KB limit",
      };
    }
  }

  let rawText: string;

  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return {
              ok: false,
              status: 413,
              error: "Request body exceeds 64KB limit",
            };
          }
          chunks.push(value);
        }
      }
    } catch {
      return {
        ok: false,
        status: 400,
        error: "Failed to read request body.",
      };
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder("utf-8").decode(merged);
  } else {
    try {
      const buf = new Uint8Array(await request.arrayBuffer());
      if (buf.byteLength > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: "Request body exceeds 64KB limit",
        };
      }
      rawText = new TextDecoder("utf-8").decode(buf);
    } catch {
      return {
        ok: false,
        status: 400,
        error: "Failed to read request body.",
      };
    }
  }

  if (rawText.trim().length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Invalid JSON request body.",
    };
  }

  try {
    const data: unknown = JSON.parse(rawText);
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Invalid JSON request body.",
    };
  }
}

/**
 * 去除模型输出中的 <think> 推理过程标签与外层代码围栏，
 * 再使用括号平衡状态机提取第一个可成功 JSON.parse 的对象。
 */
export function extractJsonObject(raw: string): Record<string, unknown> {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error("Model returned an empty response; expected a JSON object.");
  }

  // 1. 移除推理模型常见的 <think>...</think> 块
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // 2. 先收集候选文本：优先检查 ```json ... ``` 或 ``` ... ``` 代码块，再回退到全文
  const candidates: string[] = [];

  const fenceRegex = /```(?:json|JSON)?\s*\r?\n([\s\S]*?)```/g;
  let fenceMatch: RegExpExecArray | null = fenceRegex.exec(withoutThink);
  while (fenceMatch !== null) {
    if (fenceMatch[1]?.trim()) {
      candidates.push(fenceMatch[1].trim());
    }
    fenceMatch = fenceRegex.exec(withoutThink);
  }

  candidates.push(withoutThink);

  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (isPlainRecord(parsed)) {
          return parsed;
        }
      } catch {
        // 继续尝试平衡大括号切片提取
      }
    }

    const extracted = scanBalancedJsonObjects(trimmed);
    if (extracted !== null) {
      return extracted;
    }
  }

  throw new Error(
    "Failed to extract a valid JSON object from model response."
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 扫描字符串中所有顶层平衡的 `{ ... }` 片段，正确跳过字符串字面量与转义符，
 * 返回第一个可成功 JSON.parse 的普通对象。
 */
function scanBalancedJsonObjects(text: string): Record<string, unknown> | null {
  let start = 0;

  while (start < text.length) {
    const openIdx = text.indexOf("{", start);
    if (openIdx === -1) {
      return null;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = openIdx; i < text.length; i++) {
      const ch = text[i];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          const slice = text.slice(openIdx, i + 1);
          try {
            const parsed: unknown = JSON.parse(slice);
            if (isPlainRecord(parsed)) {
              return parsed;
            }
          } catch {
            // 该平衡片段不是合法 JSON（如自然语言中的 `{n}`），继续向后找
          }
          break;
        }
      }
    }

    start = openIdx + 1;
  }

  return null;
}

/**
 * 清洗模型偶尔包在 generatorCode / optimizedCode 外部的 markdown 围栏。
 */
export function stripCodeFences(code: string): string {
  const trimmed = code.trim();
  const match = trimmed.match(/^```[A-Za-z0-9_-]*\s*\r?\n([\s\S]*?)\r?\n```$/);
  return match ? match[1].trim() : trimmed;
}

function validateGeneratorSignature(
  code: string,
  language: SupportedLanguage
): void {
  if (language === "python") {
    if (!/\bdef\s+generate_worst_case\s*\(/.test(code)) {
      throw new Error(
        "Red Team generatorCode must define `def generate_worst_case(n):` for Python."
      );
    }
  } else {
    const hasJsFn =
      /\bfunction\s+generateWorstCase\s*\(/.test(code) ||
      /\b(?:const|let|var)\s+generateWorstCase\s*=/.test(code);
    if (!hasJsFn) {
      throw new Error(
        "Red Team generatorCode must define `function generateWorstCase(n)` for JavaScript."
      );
    }
  }
}

function validateTargetFunctionPreserved(
  code: string,
  fnName: string,
  language: SupportedLanguage
): void {
  const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (language === "python") {
    const pyRegex = new RegExp(`\\bdef\\s+${escaped}\\s*\\(`);
    if (!pyRegex.test(code)) {
      throw new Error(
        `Blue Team optimizedCode must preserve Python function \`def ${fnName}(...):\`.`
      );
    }
  } else {
    const jsRegex = new RegExp(
      `(?:\\bfunction\\s+${escaped}\\s*\\(|\\b(?:const|let|var)\\s+${escaped}\\s*=)`
    );
    if (!jsRegex.test(code)) {
      throw new Error(
        `Blue Team optimizedCode must preserve JavaScript function \`${fnName}\`.`
      );
    }
  }
}

export function parseRedTeamAttack(
  rawText: string,
  ctx: {
    round: number;
    modelUsed: string;
    fallbackScaleGrid: number[];
    language: SupportedLanguage;
  }
): RedTeamAttack {
  const rawObj = extractJsonObject(rawText);
  const parsed = RedTeamModelOutputSchema.parse(rawObj);
  const cleanedCode = stripCodeFences(parsed.generatorCode);
  validateGeneratorSignature(cleanedCode, ctx.language);

  const dedupedGrid = parsed.scaleGrid
    ? [...new Set(parsed.scaleGrid)].sort((a, b) => a - b)
    : [];
  const normalizedScaleGrid =
    dedupedGrid.length >= 2
      ? dedupedGrid
      : [...new Set(ctx.fallbackScaleGrid)].sort((a, b) => a - b);

  return {
    round: ctx.round,
    vulnerabilityType: parsed.vulnerabilityType,
    hypothesis: parsed.hypothesis,
    predictedComplexity: parsed.predictedComplexity,
    generatorCode: cleanedCode,
    scaleGrid: normalizedScaleGrid,
    attackSummary: parsed.attackSummary,
    modelUsed: ctx.modelUsed,
  };
}

export function parseBlueTeamPatch(
  rawText: string,
  ctx: {
    round: number;
    modelUsed: string;
    fnName: string;
    language: SupportedLanguage;
  }
): BlueTeamPatch {
  const rawObj = extractJsonObject(rawText);
  const parsed = BlueTeamModelOutputSchema.parse(rawObj);
  const cleanedCode = stripCodeFences(parsed.optimizedCode);
  validateTargetFunctionPreserved(cleanedCode, ctx.fnName, ctx.language);

  return {
    round: ctx.round,
    optimizedCode: cleanedCode,
    dataStructureUsed: parsed.dataStructureUsed,
    algorithmChange: parsed.algorithmChange,
    expectedComplexity: parsed.expectedComplexity,
    rationale: parsed.rationale,
    modelUsed: ctx.modelUsed,
  };
}

export function buildRedTeamPrompts(req: RedTeamRequest): {
  systemPrompt: string;
  userPrompt: string;
} {
  const isPython = req.language === "python";
  const genSig = isPython
    ? "def generate_worst_case(n):"
    : "function generateWorstCase(n)";
  const returnContract = isPython
    ? "If the target function takes 1 parameter, return that single argument directly. If it takes k > 1 parameters, return a Python tuple of length k: `(arg1, arg2, ...)`."
    : "If the target function takes 1 parameter, return that single argument directly. If it takes k > 1 parameters, return a JavaScript array of length k: `[arg1, arg2, ...]`.";
  const runtimeRules = isPython
    ? "Use ONLY Python 3 standard library (no numpy, no filesystem/network/subprocess). The generator must work cleanly for any positive integer n >= 1 (including small n like 10 for equivalence tests)."
    : "Use ONLY pure ES2022 JavaScript (no require/import/fetch/DOM/Node APIs). The generator must work cleanly for any positive integer n >= 1 (including small n like 10 for equivalence tests).";

  const systemPrompt = [
    "You are the RED TEAM Adversarial Performance Hacker in WorstCaseDuel.",
    "Your goal is to analyze target source code, expose hidden super-linear complexity traps (such as O(n^2) list membership checks, repeated slicing, Array.shift(), quadratic string/prefix scans, sorting inside loops, or hash/tree degenerations), and synthesize a deterministic worst-case input generator that maximizes execution time as a function of scale `n`.",
    "",
    "Strict requirements:",
    `1. Write valid, self-contained runnable ${req.language} code defining \`${genSig}\`.`,
    `2. ${returnContract}`,
    `3. ${runtimeRules}`,
    "4. Keep total input bytes and generation work linear in n. Bound string widths and graph degree. Avoid random globals and I/O.",
    "5. Output ONLY a single valid JSON object with NO markdown fences and NO extra prose outside the JSON.",
    "",
    "Required JSON schema:",
    "{",
    '  "vulnerabilityType": "Short name of the complexity trap (e.g. Quadratic List Scan in Sliding Window)",',
    '  "hypothesis": "Concrete algorithmic explanation of why the crafted input triggers worst-case time complexity",',
    '  "predictedComplexity": "Big-O worst-case complexity string (e.g. O(n^2), O(n * q), O(n^2 log n))",',
    `  "generatorCode": "Runnable ${req.language} code defining ${genSig}",`,
    '  "scaleGrid": [100, 300, 1000, 3000],',
    '  "attackSummary": "Concise 1-2 sentence summary of the adversarial input structure"',
    "}",
  ].join("\n");

  const roundContext = req.previousRoundSummary
    ? [
        `This is Round ${req.round}. Previous round summary:`,
        req.previousRoundSummary,
        "Inspect the updated code carefully for any remaining edge-case degeneration, second-order bottleneck, or worst-case key/query distribution.",
      ].join("\n")
    : `This is Round ${req.round} (initial attack).`;

  const userPrompt = [
    `Language: ${req.language}`,
    `Target function name: ${req.fnName}`,
    `Suggested scaleGrid: ${JSON.stringify(req.scaleGrid)}`,
    roundContext,
    "",
    "Target code:",
    "```" + req.language,
    req.code,
    "```",
    "",
    "Return ONLY the raw JSON object matching the required schema.",
  ].join("\n");

  return { systemPrompt, userPrompt };
}

export function buildBlueTeamPrompts(req: BlueTeamRequest): {
  systemPrompt: string;
  userPrompt: string;
} {
  const isPython = req.language === "python";
  const runtimeRules = isPython
    ? "Use ONLY Python 3 standard library (e.g., collections, heapq, bisect, math). Do NOT use third-party libraries."
    : "Use ONLY pure ES2022 JavaScript (Map, Set, TypedArrays, custom classes). Do NOT use external packages or imports.";

  const systemPrompt = [
    "You are the BLUE TEAM Algorithmic Optimizer in WorstCaseDuel.",
    "You receive a slow function, a Red Team adversarial worst-case input generator, and physical wall-clock benchmark telemetry proving the algorithmic slowdown.",
    "Your goal is to rewrite the function using the optimal data structure and algorithm so that it defeats the worst-case attack while remaining 100% semantically equivalent to the original function on ALL valid inputs (edge cases, random inputs, and adversarial inputs).",
    "",
    "Strict requirements:",
    `1. Preserve post-call argument mutations and the EXACT function name \`${req.fnName}\`, parameter arity/order, return value structure, and edge-case semantics (empty inputs, duplicates, negative numbers, ties, bounds).`,
    "2. Do NOT mutate input arguments in place in ways that diverge from the original function.",
    `3. ${runtimeRules}`,
    "4. Name the concrete data structure / algorithmic swap explicitly (e.g., 'Fenwick Tree (Binary Indexed Tree)', 'Prefix Trie', 'Min-Heap (heapq)', 'HashSet + Two Pointers', 'Head-Index Ring Queue + Set', 'Prefix Sum HashMap').",
    "5. Output ONLY a single valid JSON object with NO markdown fences and NO extra prose outside the JSON.",
    "",
    "Required JSON schema:",
    "{",
    `  "optimizedCode": "Complete runnable ${req.language} code defining ${req.fnName} and any helper classes/functions",`,
    '  "dataStructureUsed": "Concrete data structure / algorithm swap name",',
    '  "algorithmChange": "Concise before -> after algorithmic transition",',
    '  "expectedComplexity": "Target worst-case Big-O complexity (e.g. O(n), O((n + q) log n))",',
    '  "rationale": "Clear engineering explanation of how the new structure eliminates the Red Team bottleneck and preserves equivalence"',
    "}",
  ].join("\n");

  const pointsText = JSON.stringify(req.beforePoints);
  const fitText = JSON.stringify(req.beforeFit);

  const repairSection = req.failedEquivalence
    ? [
        "",
        "CRITICAL EQUIVALENCE FAILURE FROM PREVIOUS PATCH ATTEMPT — YOU MUST FIX THIS BUG:",
        `- Failing oracle layer: ${req.failedEquivalence.layer}`,
        `- Input: ${req.failedEquivalence.inputSummary}`,
        `- Expected (original): ${req.failedEquivalence.expectedSummary}`,
        `- Actual (your previous patch): ${req.failedEquivalence.actualSummary}`,
        req.failedEquivalence.error
          ? `- Runtime error: ${req.failedEquivalence.error}`
          : "",
        "Compare your logic carefully against the original reference implementation below and eliminate this discrepancy while keeping optimal asymptotic complexity.",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const userPrompt = [
    `Language: ${req.language}`,
    `Target function name: ${req.fnName}`,
    `Round: ${req.round}`,
    "",
    "Original reference implementation (ground truth semantics):",
    "```" + req.language,
    req.originalCode,
    "```",
    "",
    "Current code under optimization (timings always refer to the original reference):",
    "```" + req.language,
    req.currentCode,
    "```",
    "",
    "Red Team attack telemetry:",
    `- Vulnerability: ${req.redAttack.vulnerabilityType}`,
    `- Hypothesis: ${req.redAttack.hypothesis}`,
    `- Predicted complexity: ${req.redAttack.predictedComplexity}`,
    `- Empirical fit before patch: ${fitText}`,
    `- Measured points (ms): ${pointsText}`,
    "- Red Team worst-case generator:",
    "```" + req.language,
    req.redAttack.generatorCode,
    "```",
    repairSection,
    "",
    "Return ONLY the raw JSON object matching the required schema.",
  ].join("\n");

  return { systemPrompt, userPrompt };
}
