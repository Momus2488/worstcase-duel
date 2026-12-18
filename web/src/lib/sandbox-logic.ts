import type { EquivalenceReport } from "@/lib/types";

export const RANDOM_EQUIV_SCALES = [6, 7, 9, 12, 13, 17, 20, 127] as const;
export const RED_SCALED_EQUIV_SCALES = [10, 35, 131] as const;
export const DEFAULT_FLOAT_TOLERANCE = 1e-6;

export type SandboxWorkerRequest =
  | {
      id: string;
      type: "init";
    }
  | {
      id: string;
      type: "benchmark";
      code: string;
      fnName: string;
      generatorCode: string;
      n: number;
      seed?: number;
    }
  | {
      id: string;
      type: "equivalence";
      originalCode: string;
      optimizedCode: string;
      fnName: string;
      edgeCasesJson: string;
      randomGenCode: string;
      redGenCode: string;
    };

export type SandboxWorkerResponse =
  | {
      id: string;
      type: "ready";
    }
  | {
      id: string;
      type: "benchmark_result";
      ok: boolean;
      time_ms: number | null;
      inputSummary?: string;
      inputHash?: string;
      outputHash?: string;
      error?: string;
    }
  | {
      id: string;
      type: "equivalence_result";
      report: EquivalenceReport;
    }
  | {
      id: string;
      type: "error";
      error: string;
    };

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function isValidIdentifier(name: string): boolean {
  return IDENTIFIER_RE.test(name);
}

/**
 * Deterministic Mulberry32 PRNG for reproducible same-input snapshots across
 * paired before/after benchmark runs (including across worker restarts).
 */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure JS deep-clone preserving arrays, plain objects, Map, Set, Date, RegExp,
 * TypedArrays, and circular references without JSON serialization loss.
 */
export function deepClone<T>(value: T, seen: WeakMap<object, unknown> = new WeakMap()): T {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (seen.has(value as object)) {
    return seen.get(value as object) as T;
  }

  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }

  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags) as unknown as T;
  }

  if (ArrayBuffer.isView(value)) {
    const view = value as unknown as {
      constructor: new (buffer: ArrayBuffer, byteOffset?: number, length?: number) => unknown;
      buffer: ArrayBuffer;
      byteOffset: number;
      byteLength: number;
      length?: number;
    };
    const copiedBuffer = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
    if (value instanceof DataView) {
      return new DataView(copiedBuffer) as unknown as T;
    }
    return new view.constructor(copiedBuffer) as unknown as T;
  }

  if (Array.isArray(value)) {
    const clone: unknown[] = new Array(value.length);
    seen.set(value, clone);
    for (let i = 0; i < value.length; i++) {
      clone[i] = deepClone(value[i], seen);
    }
    return clone as unknown as T;
  }

  if (value instanceof Map) {
    const clone = new Map<unknown, unknown>();
    seen.set(value, clone);
    for (const [k, v] of value.entries()) {
      clone.set(deepClone(k, seen), deepClone(v, seen));
    }
    return clone as unknown as T;
  }

  if (value instanceof Set) {
    const clone = new Set<unknown>();
    seen.set(value, clone);
    for (const item of value.values()) {
      clone.add(deepClone(item, seen));
    }
    return clone as unknown as T;
  }

  const proto = Object.getPrototypeOf(value);
  const clone = proto === null ? Object.create(null) : {};
  seen.set(value as object, clone);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    Object.defineProperty(clone, key, {
      value: deepClone((value as Record<string, unknown>)[key], seen),
      enumerable: true, writable: true, configurable: true,
    });
  }
  return clone as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Strict differential structural equality:
 *  - Rejects NaN, Infinity, and -Infinity (even against identical values/references).
 *  - Compares integers strictly (a === b) with ZERO tolerance loosening.
 *  - Applies absolute tolerance (default 1e-6) ONLY to finite non-integer floats.
 *  - Handles nested arrays, plain objects, Maps (including structural object keys), Sets, TypedArrays, and cycles.
 */
export function deepEqual(
  a: unknown,
  b: unknown,
  floatTolerance: number = DEFAULT_FLOAT_TOLERANCE,
  visited: WeakMap<object, WeakSet<object>> = new WeakMap()
): boolean {
  if (typeof a === "number" || typeof b === "number") {
    if (typeof a !== "number" || typeof b !== "number") {
      return false;
    }
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      return false;
    }
    if (Number.isInteger(a) || Number.isInteger(b)) {
      return Number.isSafeInteger(a) && Number.isSafeInteger(b) && a === b;
    }
    return Math.abs(a - b) <= floatTolerance;
  }

  if (a === b && (a === null || typeof a !== "object")) {
    return true;
  }

  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }

  // Cycle guard
  let bSet = visited.get(a);
  if (bSet?.has(b)) {
    return true;
  }
  if (!bSet) {
    bSet = new WeakSet();
    visited.set(a, bSet);
  }
  bSet.add(b);
  try {
    return compareContainers(a, b, floatTolerance, visited);
  } finally {
    bSet.delete(b);
  }
}

function compareContainers(a: object, b: object, floatTolerance: number, visited: WeakMap<object, WeakSet<object>>): boolean {

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }

  if (a instanceof RegExp && b instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      return false;
    }
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i], floatTolerance, visited)) {
        return false;
      }
    }
    return true;
  }

  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    if (a.constructor !== b.constructor || a.byteLength !== b.byteLength) {
      return false;
    }
    const arrA = a as unknown as ArrayLike<number>;
    const arrB = b as unknown as ArrayLike<number>;
    if (typeof arrA.length === "number" && typeof arrB.length === "number") {
      if (arrA.length !== arrB.length) return false;
      for (let i = 0; i < arrA.length; i++) {
        if (!deepEqual(arrA[i], arrB[i], floatTolerance, visited)) {
          return false;
        }
      }
      return true;
    }
    const bytesA = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const bytesB = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 0; i < bytesA.length; i++) {
      if (bytesA[i] !== bytesB[i]) return false;
    }
    return true;
  }

  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    const bEntries = Array.from(b.entries());
    const used = new Array<boolean>(bEntries.length).fill(false);
    for (const [kA, vA] of a.entries()) {
      let matched = false;
      for (let i = 0; i < bEntries.length; i++) {
        if (
          !used[i] &&
          deepEqual(kA, bEntries[i][0], floatTolerance, visited) &&
          deepEqual(vA, bEntries[i][1], floatTolerance, visited)
        ) {
          used[i] = true;
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
    return true;
  }

  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    const bValues = Array.from(b.values());
    const used = new Array<boolean>(bValues.length).fill(false);
    for (const itemA of a.values()) {
      let matched = false;
      for (let i = 0; i < bValues.length; i++) {
        if (!used[i] && deepEqual(itemA, bValues[i], floatTolerance, visited)) {
          used[i] = true;
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
    return true;
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) {
      return false;
    }
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) {
        return false;
      }
      if (!deepEqual(a[key], b[key], floatTolerance, visited)) {
        return false;
      }
    }
    return true;
  }

  return false;
}

/**
 * Safely produces a bounded, human-readable string summary of any JS value.
 * Never throws on circular references, BigInt, undefined, NaN, or huge arrays.
 */
export function summarizeValue(value: unknown, maxLen: number = 140): string {
  const seen = new WeakSet<object>();

  function format(val: unknown, depth: number): string {
    if (val === undefined) return "undefined";
    if (val === null) return "null";
    if (typeof val === "boolean") return val ? "true" : "false";
    if (typeof val === "number") {
      if (Number.isNaN(val)) return "NaN";
      if (val === Infinity) return "Infinity";
      if (val === -Infinity) return "-Infinity";
      return String(val);
    }
    if (typeof val === "bigint") return `${val.toString()}n`;
    if (typeof val === "string") {
      const clipped = val.length > 60 ? `${val.slice(0, 57)}...` : val;
      return JSON.stringify(clipped);
    }
    if (typeof val === "symbol") return val.toString();
    if (typeof val === "function") return `[Function ${val.name || "anonymous"}]`;

    if (typeof val === "object") {
      if (seen.has(val)) return "[Circular]";
      if (depth > 3) return Array.isArray(val) ? `[Array(${val.length})]` : "{...}";
      seen.add(val);

      try {
        if (val instanceof Date) return `Date(${val.toISOString()})`;
        if (val instanceof RegExp) return val.toString();
        if (Array.isArray(val)) {
          const previewCount = Math.min(val.length, 8);
          const parts: string[] = [];
          for (let i = 0; i < previewCount; i++) {
            parts.push(format(val[i], depth + 1));
          }
          if (val.length > previewCount) {
            parts.push(`... (${val.length} items)`);
          }
          return `[${parts.join(", ")}]`;
        }
        if (val instanceof Map) {
          const entries: string[] = [];
          let count = 0;
          for (const [k, v] of val.entries()) {
            if (count >= 6) {
              entries.push(`... (${val.size} entries)`);
              break;
            }
            entries.push(`${format(k, depth + 1)} => ${format(v, depth + 1)}`);
            count++;
          }
          return `Map(${entries.join(", ")})`;
        }
        if (val instanceof Set) {
          const items: string[] = [];
          let count = 0;
          for (const item of val.values()) {
            if (count >= 6) {
              items.push(`... (${val.size} items)`);
              break;
            }
            items.push(format(item, depth + 1));
            count++;
          }
          return `Set(${items.join(", ")})`;
        }
        const keys = Object.keys(val as Record<string, unknown>);
        const previewKeys = keys.slice(0, 6);
        const parts = previewKeys.map(
          (k) => `${k}: ${format((val as Record<string, unknown>)[k], depth + 1)}`
        );
        if (keys.length > previewKeys.length) {
          parts.push(`... (${keys.length} keys)`);
        }
        return `{${parts.join(", ")}}`;
      } finally {
        seen.delete(val);
      }
    }

    return String(val);
  }

  let out: string;
  try {
    out = format(value, 0);
  } catch {
    out = "[Unprintable Value]";
  }

  if (out.length > maxLen) {
    return `${out.slice(0, Math.max(0, maxLen - 3))}...`;
  }
  return out;
}

/**
 * Parses `edgeCasesJson` (expected JSON array of argument arrays, e.g. `[[[]], [[1]], [[5,5]]]`).
 * Gracefully wraps non-array entries into single-element argument tuples.
 */
export function parseEdgeCasesJson(edgeCasesJson: string): {
  cases: unknown[][];
  error?: string;
} {
  const trimmed = edgeCasesJson.trim();
  if (!trimmed) {
    return { cases: [] };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      return {
        cases: [],
        error: "edgeCasesJson must be a JSON array of argument arrays.",
      };
    }
    const normalized = parsed.map((entry) => (Array.isArray(entry) ? entry : [entry]));
    return { cases: normalized };
  } catch (err) {
    return {
      cases: [],
      error: `Invalid edgeCasesJson: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Extracts formal parameter count from JS source for a named function,
 * accounting for default values that reduce `fn.length`.
 */
export function inferJsArity(code: string, fnName: string, runtimeLength: number): number {
  const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`function\\s+${escaped}\\s*\\(([^)]*)\\)`),
    new RegExp(`(?:const|let|var)\\s+${escaped}\\s*=\\s*(?:async\\s*)?\\(([^)]*)\\)\\s*=>`),
    new RegExp(
      `(?:const|let|var)\\s+${escaped}\\s*=\\s*(?:async\\s*)?function\\s*(?:${escaped}\\s*)?\\(([^)]*)\\)`
    ),
  ];

  for (const pattern of patterns) {
    const match = code.match(pattern);
    if (match) {
      const rawParams = match[1].trim();
      if (!rawParams) return Math.max(runtimeLength, 0);
      let depth = 0;
      let count = 1;
      for (let i = 0; i < rawParams.length; i++) {
        const ch = rawParams[i];
        if (ch === "(" || ch === "[" || ch === "{") depth++;
        else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
        else if (ch === "," && depth === 0) count++;
      }
      return Math.max(runtimeLength, count);
    }
  }

  return runtimeLength;
}

/**
 * Normalizes a generator's return value into an argument list suitable for `fn(...args)`.
 * Supports both:
 *  - Single-argument functions where generator returns `value` directly (including arrays!)
 *  - Multi-argument functions where generator returns `[arg1, arg2, ...]`
 */
export function normalizeGeneratorArgs(generated: unknown, expectedArity: number): unknown[] {
  if (expectedArity <= 0) {
    return [];
  }
  if (expectedArity === 1) {
    return [generated];
  }
  if (Array.isArray(generated) && generated.length === expectedArity) {
    return generated;
  }
  if (Array.isArray(generated) && generated.length > 0 && generated.length <= expectedArity) {
    return generated;
  }
  return [generated];
}

export interface EquivalenceCaseInput {
  layer: "edge" | "random" | "red_scaled";
  args: unknown[];
}

/**
 * Executes differential equivalence verification between two JS functions.
 * CRITICAL: Deep-clones every input BEFORE passing to originalFn and optimizedFn
 * so in-place mutation by either function can NEVER corrupt comparison or summaries.
 */
export function runJsDifferentialEquivalence(
  originalFn: (...args: unknown[]) => unknown,
  optimizedFn: (...args: unknown[]) => unknown,
  cases: EquivalenceCaseInput[],
  floatTolerance: number = DEFAULT_FLOAT_TOLERANCE
): EquivalenceReport {
  const totalCases = cases.length;
  let passedCases = 0;

  for (const testCase of cases) {
    const inputSnapshot = summarizeValue(
      testCase.args.length === 1 ? testCase.args[0] : testCase.args
    );
    const argsForOriginal = deepClone(testCase.args);
    const argsForOptimized = deepClone(testCase.args);

    let expected: unknown;
    let origError: string | undefined;
    try {
      expected = originalFn(...argsForOriginal);
    } catch (err) {
      origError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }

    let actual: unknown;
    let optError: string | undefined;
    try {
      actual = optimizedFn(...argsForOptimized);
    } catch (err) {
      optError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }

    if (origError !== undefined || optError !== undefined) {
      return {
        passed: false,
        totalCases,
        passedCases,
        firstCounterexample: {
          layer: testCase.layer,
          inputSummary: inputSnapshot,
          expectedSummary: origError ? `Error(${origError})` : summarizeValue(expected),
          actualSummary: optError ? `Error(${optError})` : summarizeValue(actual),
          error: optError ?? origError,
        },
      };
    }

    const sameOutput = deepEqual(expected, actual, floatTolerance);
    if (!sameOutput || !deepEqual(argsForOriginal, argsForOptimized, floatTolerance)) {
      return {
        passed: false,
        totalCases,
        passedCases,
        firstCounterexample: {
          layer: testCase.layer,
          inputSummary: inputSnapshot,
          expectedSummary: summarizeValue(expected),
          actualSummary: summarizeValue(actual),
          ...(sameOutput ? { error: "Post-call arguments differ." } : {}),
        },
      };
    }

    passedCases++;
  }

  return {
    passed: true,
    totalCases,
    passedCases,
  };
}
