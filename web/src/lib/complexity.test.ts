import { describe, expect, it } from "vitest";
import { computeSpeedup, fitEmpiricalExponent } from "@/lib/complexity";
import {
  createSeededRandom,
  deepClone,
  deepEqual,
  inferJsArity,
  normalizeGeneratorArgs,
  parseEdgeCasesJson,
  runJsDifferentialEquivalence,
  summarizeValue,
} from "@/lib/sandbox-logic";
import {
  resetSandboxes,
  runBenchmarkInSandbox,
  runPairedBenchmarkInSandbox,
  terminateAllSandboxes,
  verifyEquivalenceInSandbox,
} from "@/lib/sandbox-client";
import type { BenchPoint } from "@/lib/types";

describe("fitEmpiricalExponent", () => {
  it("fits O(n) linear scaling accurately", () => {
    const points: BenchPoint[] = [
      { n: 1000, time_ms: 1.2, status: "OK" },
      { n: 2000, time_ms: 2.4, status: "OK" },
      { n: 4000, time_ms: 4.8, status: "OK" },
      { n: 8000, time_ms: 9.6, status: "OK" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBeCloseTo(1.0, 2);
    expect(fit.r2).toBeCloseTo(1.0, 3);
    expect(fit.estimatedClass).toBe("O(n)");
    expect(fit.validPoints).toBe(4);
    expect(fit.tleTriggered).toBe(false);
    expect(fit.maxOkN).toBe(8000);
    expect(fit.maxOkMs).toBe(9.6);
  });

  it("fits O(n^2) quadratic scaling even when largest N hits TLE and later scales are SKIPPED", () => {
    const points: BenchPoint[] = [
      { n: 500, time_ms: 2.5, status: "OK" },
      { n: 1000, time_ms: 10.0, status: "OK" },
      { n: 2000, time_ms: 40.0, status: "OK" },
      { n: 4000, time_ms: 160.0, status: "OK" },
      { n: 8000, time_ms: null, status: "TLE" },
      { n: 16000, time_ms: null, status: "SKIPPED" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBeCloseTo(2.0, 2);
    expect(fit.r2).toBeCloseTo(1.0, 3);
    expect(fit.estimatedClass).toBe("O(n^2)");
    expect(fit.validPoints).toBe(4);
    expect(fit.tleTriggered).toBe(true);
    expect(fit.maxOkN).toBe(4000);
    expect(fit.maxOkMs).toBe(160);
  });

  it("fits O(n^3+) cubic scaling accurately", () => {
    const points: BenchPoint[] = [
      { n: 50, time_ms: 1.25, status: "OK" },
      { n: 100, time_ms: 10.0, status: "OK" },
      { n: 200, time_ms: 80.0, status: "OK" },
      { n: 400, time_ms: 640.0, status: "OK" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBeCloseTo(3.0, 2);
    expect(fit.estimatedClass).toBe("O(n^3+)");
  });

  it("fits O(1) constant runtime cleanly when measurements are above noise floor", () => {
    const points: BenchPoint[] = [
      { n: 100, time_ms: 0.5, status: "OK" },
      { n: 1000, time_ms: 0.5, status: "OK" },
      { n: 10000, time_ms: 0.5, status: "OK" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBe(0);
    expect(fit.r2).toBe(1);
    expect(fit.estimatedClass).toBe("O(1) / O(log n)");
  });

  it("classifies sub-0.05ms noise-floor curves honestly instead of O(1) / O(log n)", () => {
    const points: BenchPoint[] = [
      { n: 100, time_ms: 0, status: "OK" },
      { n: 500, time_ms: 0.04, status: "OK" },
      { n: 1000, time_ms: 0.05, status: "OK" },
      { n: 2000, time_ms: 0.02, status: "OK" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBeNull();
    expect(fit.r2).toBeNull();
    expect(fit.validPoints).toBe(0);
    expect(fit.estimatedClass).toBe("Below noise floor (<0.05ms)");
    expect(fit.maxOkN).toBe(2000);
  });

  it("handles single valid point with safe null fallback", () => {
    const points: BenchPoint[] = [
      { n: 100, time_ms: 0.01, status: "OK" },
      { n: 1000, time_ms: 1.5, status: "OK" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBeNull();
    expect(fit.r2).toBeNull();
    expect(fit.validPoints).toBe(1);
    expect(fit.estimatedClass).toBe("Insufficient Data");
  });

  it("handles all-TLE curves safely", () => {
    const points: BenchPoint[] = [
      { n: 1000, time_ms: null, status: "TLE" },
      { n: 5000, time_ms: null, status: "SKIPPED" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBeNull();
    expect(fit.r2).toBeNull();
    expect(fit.tleTriggered).toBe(true);
    expect(fit.estimatedClass).toBe("TLE");
    expect(fit.maxOkN).toBeNull();
  });

  it("does not treat SKIPPED-only points as TLE", () => {
    const points: BenchPoint[] = [{ n: 5000, time_ms: null, status: "SKIPPED" }];
    const fit = fitEmpiricalExponent(points);
    expect(fit.tleTriggered).toBe(false);
    expect(fit.alpha).toBeNull();
  });

  it("handles duplicate N values (zero X variance) without NaN", () => {
    const points: BenchPoint[] = [
      { n: 1000, time_ms: 5.0, status: "OK" },
      { n: 1000, time_ms: 5.5, status: "OK" },
    ];
    const fit = fitEmpiricalExponent(points);
    expect(fit.alpha).toBeNull();
    expect(fit.r2).toBeNull();
    expect(fit.validPoints).toBe(2);
  });

  it("handles empty input gracefully", () => {
    const fit = fitEmpiricalExponent([]);
    expect(fit.alpha).toBeNull();
    expect(fit.r2).toBeNull();
    expect(fit.validPoints).toBe(0);
    expect(fit.tleTriggered).toBe(false);
    expect(fit.maxOkN).toBeNull();
  });
});

describe("computeSpeedup", () => {
  it("computes speedup at the largest common OK N", () => {
    const before: BenchPoint[] = [
      { n: 1000, time_ms: 20, status: "OK" },
      { n: 5000, time_ms: 500, status: "OK" },
    ];
    const after: BenchPoint[] = [
      { n: 1000, time_ms: 2, status: "OK" },
      { n: 5000, time_ms: 10, status: "OK" },
    ];
    expect(computeSpeedup(before, after)).toBe(50);
  });

  it("uses timeout lower bound ONLY at actual TLE scale and ignores SKIPPED scales", () => {
    const before: BenchPoint[] = [
      { n: 1000, time_ms: 100, status: "OK" },
      { n: 5000, time_ms: null, status: "TLE" },
      { n: 10000, time_ms: null, status: "SKIPPED" },
    ];
    const after: BenchPoint[] = [
      { n: 1000, time_ms: 1, status: "OK" },
      { n: 5000, time_ms: 15, status: "OK" },
      { n: 10000, time_ms: 30, status: "OK" },
    ];
    // Must ignore N=10000 (SKIPPED) and evaluate at actual TLE N=5000: 1500 / 15 = 100x
    expect(computeSpeedup(before, after)).toBe(100);
  });

  it("returns null when all common after points are below the 0.05ms noise floor", () => {
    const before: BenchPoint[] = [{ n: 1000, time_ms: 1.0, status: "OK" }];
    const after: BenchPoint[] = [{ n: 1000, time_ms: 0, status: "OK" }];
    expect(computeSpeedup(before, after)).toBeNull();

    const afterSubNoise: BenchPoint[] = [{ n: 1000, time_ms: 0.02, status: "OK" }];
    expect(computeSpeedup(before, afterSubNoise)).toBeNull();
  });

  it("returns null when before only has SKIPPED or ERROR at common scales", () => {
    const before: BenchPoint[] = [
      { n: 1000, time_ms: null, status: "ERROR" },
      { n: 2000, time_ms: null, status: "SKIPPED" },
    ];
    const after: BenchPoint[] = [
      { n: 1000, time_ms: 5, status: "OK" },
      { n: 2000, time_ms: 10, status: "OK" },
    ];
    expect(computeSpeedup(before, after)).toBeNull();
  });
});

describe("sandbox-logic deepEqual, deepClone, summarizeValue & args", () => {
  it("enforces strict integer equality (never loosens large integers by magnitude)", () => {
    expect(deepEqual(1000000, 1000001)).toBe(false);
    expect(deepEqual([1000000], [1000001])).toBe(false);
    expect(deepEqual({ count: 1000000 }, { count: 1000001 })).toBe(false);
    expect(deepEqual(9007199254740990, 9007199254740991)).toBe(false);
    expect(deepEqual(1000000, 1000000)).toBe(true);
    expect(deepEqual(0, -0)).toBe(true);
    expect(deepEqual(BigInt("10000000000000000000000"), BigInt("10000000000000000000001"))).toBe(
      false
    );
    expect(deepEqual(BigInt("10000000000000000000000"), BigInt("10000000000000000000000"))).toBe(
      true
    );
  });

  it("rejects NaN and +/-Infinity even when compared against themselves", () => {
    expect(deepEqual(NaN, NaN)).toBe(false);
    expect(deepEqual([NaN], [NaN])).toBe(false);
    expect(deepEqual({ x: NaN }, { x: NaN })).toBe(false);
    expect(deepEqual(Infinity, Infinity)).toBe(false);
    expect(deepEqual(-Infinity, -Infinity)).toBe(false);
    expect(deepEqual([Infinity], [Infinity])).toBe(false);
    expect(deepEqual(Infinity, -Infinity)).toBe(false);
  });

  it("applies strict 1e-6 absolute tolerance ONLY to finite floats", () => {
    expect(deepEqual(0.1 + 0.2, 0.3)).toBe(true);
    expect(deepEqual(1.0, 1.0 + 5e-7)).toBe(true);
    expect(deepEqual(1.0, 1.0 + 5e-5)).toBe(false);
    // Must NOT scale tolerance with magnitude: 1e-4 diff at 1e6 must fail
    expect(deepEqual(1000000.0, 1000000.0001)).toBe(false);
    expect(deepEqual(1000000.0, 1000000.0000005)).toBe(true);
  });

  it("compares nested arrays, objects, Maps (with object keys), Sets, and TypedArrays", () => {
    expect(
      deepEqual(
        {
          a: [1, 2.0000001],
          b: new Set([1, 2]),
          c: new Map([[{ key: "x" }, 3]]),
        },
        {
          a: [1, 2.0],
          b: new Set([2, 1]),
          c: new Map([[{ key: "x" }, 3.0000001]]),
        }
      )
    ).toBe(true);
    expect(deepEqual(new Float64Array([1.0, 2.0]), new Float64Array([1.0, 2.0 + 1e-7]))).toBe(
      true
    );
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });

  it("produces deterministic seeded random streams for paired benchmarking", () => {
    const rngA = createSeededRandom(42);
    const rngB = createSeededRandom(42);
    const rngC = createSeededRandom(43);

    const seqA = Array.from({ length: 8 }, () => rngA());
    const seqB = Array.from({ length: 8 }, () => rngB());
    const seqC = Array.from({ length: 8 }, () => rngC());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it("deep-clones nested structures and circular graphs without aliasing", () => {
    const original: { arr: number[]; map: Map<string, number[]>; self?: unknown } = {
      arr: [1, 2, 3],
      map: new Map([["k", [10, 20]]]),
    };
    original.self = original;

    const cloned = deepClone(original);
    expect(cloned).not.toBe(original);
    expect(cloned.arr).not.toBe(original.arr);
    expect(cloned.self).toBe(cloned);

    cloned.arr.push(999);
    cloned.map.get("k")!.push(30);

    expect(original.arr).toEqual([1, 2, 3]);
    expect(original.map.get("k")).toEqual([10, 20]);
    expect(deepEqual(original, original)).toBe(true);
  });

  it("safely summarizes circular objects, BigInt, and huge arrays", () => {
    const cyclic: Record<string, unknown> = { x: BigInt(42) };
    cyclic.self = cyclic;
    expect(summarizeValue(cyclic)).toContain("[Circular]");
    expect(summarizeValue(cyclic)).toContain("42n");

    const huge = Array.from({ length: 500 }, (_, i) => i);
    const summary = summarizeValue(huge, 80);
    expect(summary.length).toBeLessThanOrEqual(80);
    expect(summary).toContain("500 items");
  });

  it("parses edgeCasesJson and normalizes single-arg vs multi-arg generators", () => {
    const parsed = parseEdgeCasesJson("[[[]], [[1, 2]], [[5, 5, 5]]]");
    expect(parsed.error).toBeUndefined();
    expect(parsed.cases).toEqual([[[]], [[1, 2]], [[5, 5, 5]]]);

    // Single-arg function receiving an array MUST NOT unpack the array into spread args
    expect(normalizeGeneratorArgs([1, 2, 3], 1)).toEqual([[1, 2, 3]]);
    // Multi-arg function receiving [nums, target] MUST unpack into spread args
    expect(normalizeGeneratorArgs([[1, 2, 3], 5], 2)).toEqual([[1, 2, 3], 5]);
    expect(inferJsArity("function foo(nums, k = 3) { return nums; }", "foo", 1)).toBe(2);
  });

  it("protects equivalence checking against in-place input mutation", () => {
    const mutatingOriginal = (raw: unknown) => {
      const arr = raw as number[];
      arr.sort((a, b) => a - b);
      const sum = arr.reduce((acc, v) => acc + v, 0);
      arr.push(999999);
      return sum;
    };

    const pureOptimized = (raw: unknown) => {
      const arr = raw as number[];
      let sum = 0;
      for (const x of arr) sum += x;
      return sum;
    };

    const report = runJsDifferentialEquivalence(mutatingOriginal, pureOptimized, [
      { layer: "edge", args: [[3, 1, 2]] },
      { layer: "random", args: [[10, -4, 7, 2]] },
    ]);

    expect(report.passed).toBe(true);
    expect(report.passedCases).toBe(2);
    expect(report.totalCases).toBe(2);
  });

  it("preserves unmutated inputSummary in counterexample when optimized diverges", () => {
    const mutatingOriginal = (raw: unknown) => {
      const arr = raw as number[];
      arr.reverse();
      return arr[0];
    };
    const buggyOptimized = (raw: unknown) => {
      const arr = raw as number[];
      return arr[0];
    };

    const report = runJsDifferentialEquivalence(mutatingOriginal, buggyOptimized, [
      { layer: "edge", args: [[1, 2, 3]] },
    ]);

    expect(report.passed).toBe(false);
    expect(report.firstCounterexample?.layer).toBe("edge");
    expect(report.firstCounterexample?.inputSummary).toBe("[1, 2, 3]");
    expect(report.firstCounterexample?.expectedSummary).toBe("3");
    expect(report.firstCounterexample?.actualSummary).toBe("1");
  });
});

describe("sandbox-client SSR safety guard", () => {
  it("gracefully degrades in Node/SSR environment without throwing Worker ReferenceError", async () => {
    terminateAllSandboxes();
    resetSandboxes();

    const bench = await runBenchmarkInSandbox({
      language: "javascript",
      code: "function f(a) { return a.length; }",
      fnName: "f",
      generatorCode: "function generateWorstCase(n) { return new Array(n).fill(1); }",
      scaleGrid: [10, 20],
    });
    expect(bench).toHaveLength(2);
    expect(bench[0].status).toBe("ERROR");

    const paired = await runPairedBenchmarkInSandbox({
      language: "javascript",
      beforeCode: "function f(a) { return a.length; }",
      afterCode: "function f(a) { return a.length; }",
      fnName: "f",
      generatorCode: "function generateWorstCase(n) { return new Array(n).fill(1); }",
      scaleGrid: [10, 20],
      seed: 42,
    });
    expect(paired.beforePoints).toHaveLength(2);
    expect(paired.afterPoints).toHaveLength(2);

    const equiv = await verifyEquivalenceInSandbox({
      language: "python",
      originalCode: "def f(a): return len(a)",
      optimizedCode: "def f(a): return len(a)",
      fnName: "f",
      edgeCasesJson: "[[[]]]",
      randomGenCode: "def generate_random(n): return list(range(n))",
      redGenCode: "def generate_worst_case(n): return list(range(n))",
    });
    expect(equiv.passed).toBe(false);
    expect(equiv.firstCounterexample?.error).toContain("Web Worker");
  });
});
