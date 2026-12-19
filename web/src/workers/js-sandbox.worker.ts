/// <reference lib="webworker" />

import {
  createSeededRandom,
  deepClone,
  inferJsArity,
  isValidIdentifier,
  normalizeGeneratorArgs,
  parseEdgeCasesJson,
  RANDOM_EQUIV_SCALES,
  RED_SCALED_EQUIV_SCALES,
  runJsDifferentialEquivalence,
  summarizeValue,
  type EquivalenceCaseInput,
  type SandboxWorkerRequest,
  type SandboxWorkerResponse,
} from "@/lib/sandbox-logic";

import { fingerprint } from "../lib/fingerprint";

const workerSelf = globalThis as unknown as DedicatedWorkerGlobalScope;

// Harden worker global scope against network/storage escapes via Function constructor
for (const key of [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "importScripts",
  "indexedDB",
  "caches",
  "BroadcastChannel",
] as const) {
  try {
    Object.defineProperty(globalThis, key, {
      value: undefined,
      writable: false,
      configurable: false,
    });
  } catch {
    // Ignore non-configurable host properties
  }
}

const SHADOWED_GLOBALS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "importScripts",
  "navigator",
  "indexedDB",
  "caches",
  "self",
  "globalThis",
  "window",
  "postMessage",
  "Worker",
  "SharedWorker",
  "BroadcastChannel",
] as const;

const SHADOWED_VALUES = SHADOWED_GLOBALS.map(() => undefined);

function createSeededMath(seed?: number): Math {
  if (typeof seed !== "number" || !Number.isFinite(seed)) {
    return Math;
  }
  const seededRandom = createSeededRandom(seed);
  return Object.create(Math, {
    random: {
      value: seededRandom,
      enumerable: false,
      configurable: false,
      writable: false,
    },
  }) as Math;
}

function stripExportKeywords(code: string): string {
  return code
    .replace(/^\s*export\s+default\s+/gm, "")
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, "");
}

function compileTargetFunction(
  code: string,
  fnName: string
): { fn: (...args: unknown[]) => unknown; arity: number } {
  if (!isValidIdentifier(fnName)) {
    throw new Error(`Invalid JavaScript function name: "${fnName}"`);
  }

  const sanitized = stripExportKeywords(code);
  const body = `"use strict";\n${sanitized}\n;return (typeof ${fnName} === "function" ? ${fnName} : undefined);`;
  const factory = new Function(...SHADOWED_GLOBALS, body) as (
    ...shadowed: undefined[]
  ) => unknown;
  const candidate = factory(...SHADOWED_VALUES);

  if (typeof candidate !== "function") {
    throw new Error(`Function "${fnName}" was not defined in the provided JavaScript code.`);
  }

  const fn = candidate as (...args: unknown[]) => unknown;
  const arity = inferJsArity(sanitized, fnName, fn.length);
  return { fn, arity };
}

function findDeclaredFunctionName(code: string): string | null {
  const fnMatch = code.match(/\bfunction\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
  if (fnMatch) return fnMatch[1];
  const varMatch = code.match(
    /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\(|[A-Za-z_$][A-Za-z0-9_$]*\s*=>|function\b)/
  );
  if (varMatch) return varMatch[1];
  return null;
}

function compileGeneratorFunction(code: string, seed?: number): (n: number) => unknown {
  const sanitized = stripExportKeywords(code).trim();
  if (!sanitized) {
    throw new Error("Generator code is empty.");
  }

  const preferredNames = [
    "generateWorstCase",
    "generate_worst_case",
    "generateRandom",
    "generate_random",
    "generate",
    "gen",
  ];
  const declaredName = findDeclaredFunctionName(sanitized);
  const candidateNames = declaredName
    ? Array.from(new Set([...preferredNames, declaredName]))
    : preferredNames;

  const lookupExpr = candidateNames
    .map((name) => `(typeof ${name} === "function" ? ${name} : null)`)
    .join(" || ");

  const mathObj = createSeededMath(seed);
  const params = [...SHADOWED_GLOBALS, "Math"];
  const args: unknown[] = [...SHADOWED_VALUES, mathObj];

  const body = `"use strict";\n${sanitized}\n;return (${lookupExpr});`;
  try {
    const factory = new Function(...params, body) as (...factoryArgs: unknown[]) => unknown;
    const candidate = factory(...args);
    if (typeof candidate === "function") {
      return candidate as (n: number) => unknown;
    }
  } catch (primaryErr) {
    // Fallback: allow standalone arrow/function expression like `(n) => ...`
    try {
      const exprFactory = new Function(
        ...params,
        `"use strict";\nreturn (${sanitized});`
      ) as (...factoryArgs: unknown[]) => unknown;
      const exprCandidate = exprFactory(...args);
      if (typeof exprCandidate === "function") {
        return exprCandidate as (n: number) => unknown;
      }
    } catch {
      // Rethrow the original syntax/runtime error for clearer diagnostics
    }
    throw primaryErr;
  }

  throw new Error(
    "Generator code must define a function (e.g. `function generateWorstCase(n)` or `function generateRandom(n)`)."
  );
}

async function handleBenchmark(
  msg: Extract<SandboxWorkerRequest, { type: "benchmark" }>
): Promise<SandboxWorkerResponse> {
  try {
    const { fn, arity } = compileTargetFunction(msg.code, msg.fnName);
    const genFn = compileGeneratorFunction(msg.generatorCode, msg.seed);

    const rawGenerated = genFn(msg.n);
    const baseArgs = normalizeGeneratorArgs(rawGenerated, arity);
    const inputSummary = summarizeValue(baseArgs.length === 1 ? baseArgs[0] : baseArgs);

    // Clone before timing so mutation never leaks across warm/repeat runs
    const firstArgs = deepClone(baseArgs);
    const t0 = performance.now();
    const output = fn(...firstArgs);
    const firstElapsed = Math.max(0, performance.now() - t0);

    let measuredMs = firstElapsed;
    // Smooth sub-millisecond timer quantization on fast functions without slowing down slow ones
    if (firstElapsed < 1.0 && msg.n <= 50000) {
      const extraRuns = 4;
      let totalMs = firstElapsed;
      for (let i = 0; i < extraRuns; i++) {
        const clonedArgs = deepClone(baseArgs);
        const start = performance.now();
        fn(...clonedArgs);
        totalMs += Math.max(0, performance.now() - start);
      }
      measuredMs = totalMs / (extraRuns + 1);
    }

    return {
      id: msg.id,
      type: "benchmark_result",
      ok: true,
      time_ms: Number(measuredMs.toFixed(4)),
      inputSummary,
      inputHash: await fingerprint(baseArgs),
      outputHash: await fingerprint([output, firstArgs]),
    };
  } catch (err) {
    return {
      id: msg.id,
      type: "benchmark_result",
      ok: false,
      time_ms: null,
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    };
  }
}

function handleEquivalence(
  msg: Extract<SandboxWorkerRequest, { type: "equivalence" }>
): SandboxWorkerResponse {
  try {
    const original = compileTargetFunction(msg.originalCode, msg.fnName);
    const optimized = compileTargetFunction(msg.optimizedCode, msg.fnName);
    const arity = original.arity;

    const edgeParsed = parseEdgeCasesJson(msg.edgeCasesJson);
    if (edgeParsed.error) {
      return {
        id: msg.id,
        type: "equivalence_result",
        report: {
          passed: false,
          totalCases: 0,
          passedCases: 0,
          firstCounterexample: {
            layer: "edge",
            inputSummary: summarizeValue(msg.edgeCasesJson),
            expectedSummary: "Valid JSON array of argument arrays",
            actualSummary: "Parse Error",
            error: edgeParsed.error,
          },
        },
      };
    }

    const cases: EquivalenceCaseInput[] = edgeParsed.cases.map((args) => ({
      layer: "edge",
      args,
    }));

    // Layer 2: 8 random small inputs (distinct sizes through 127)
    const randomGen = compileGeneratorFunction(msg.randomGenCode);
    for (const n of RANDOM_EQUIV_SCALES) {
      try {
        const raw = randomGen(n);
        cases.push({
          layer: "random",
          args: normalizeGeneratorArgs(raw, arity),
        });
      } catch (err) {
        const errMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        return {
          id: msg.id,
          type: "equivalence_result",
          report: {
            passed: false,
            totalCases:
              edgeParsed.cases.length +
              RANDOM_EQUIV_SCALES.length +
              RED_SCALED_EQUIV_SCALES.length,
            passedCases: 0,
            firstCounterexample: {
              layer: "random",
              inputSummary: `randomGen(n=${n})`,
              expectedSummary: "Valid generated input",
              actualSummary: "Generator Error",
              error: errMsg,
            },
          },
        };
      }
    }

    // Layer 3: 3 scaled-down red inputs (n in [10, 35, 131])
    const redGen = compileGeneratorFunction(msg.redGenCode);
    for (const n of RED_SCALED_EQUIV_SCALES) {
      try {
        const raw = redGen(n);
        cases.push({
          layer: "red_scaled",
          args: normalizeGeneratorArgs(raw, arity),
        });
      } catch (err) {
        const errMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        return {
          id: msg.id,
          type: "equivalence_result",
          report: {
            passed: false,
            totalCases:
              edgeParsed.cases.length +
              RANDOM_EQUIV_SCALES.length +
              RED_SCALED_EQUIV_SCALES.length,
            passedCases: 0,
            firstCounterexample: {
              layer: "red_scaled",
              inputSummary: `redGen(n=${n})`,
              expectedSummary: "Valid generated input",
              actualSummary: "Generator Error",
              error: errMsg,
            },
          },
        };
      }
    }

    const report = runJsDifferentialEquivalence(original.fn, optimized.fn, cases);
    return {
      id: msg.id,
      type: "equivalence_result",
      report,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return {
      id: msg.id,
      type: "equivalence_result",
      report: {
        passed: false,
        totalCases: 0,
        passedCases: 0,
        firstCounterexample: {
          layer: "edge",
          inputSummary: "Module compilation",
          expectedSummary: `Valid JS implementation of ${msg.fnName}`,
          actualSummary: "Compile Error",
          error: errMsg,
        },
      },
    };
  }
}

workerSelf.addEventListener("message", async (event: MessageEvent<SandboxWorkerRequest>) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object" || typeof msg.id !== "string") {
    return;
  }

  if (msg.type === "init") {
    const ready: SandboxWorkerResponse = { id: msg.id, type: "ready" };
    workerSelf.postMessage(ready);
    return;
  }

  if (msg.type === "benchmark") {
    workerSelf.postMessage(await handleBenchmark(msg));
    return;
  }

  if (msg.type === "equivalence") {
    workerSelf.postMessage(handleEquivalence(msg));
    return;
  }
});
