import { describe, expect, it } from "vitest";
import { classifyRoundStatus } from "./duel-runner";
import type { BenchPoint, ComplexityFit, EquivalenceReport } from "./types";

const PASS_EQ: EquivalenceReport = {
  passed: true,
  totalCases: 16,
  passedCases: 16,
};

const FAIL_EQ: EquivalenceReport = {
  passed: false,
  totalCases: 16,
  passedCases: 15,
  firstCounterexample: {
    layer: "random",
    inputSummary: "[1, 2, 3]",
    expectedSummary: "3",
    actualSummary: "2",
  },
};

function makeFit(overrides: Partial<ComplexityFit> = {}): ComplexityFit {
  return {
    alpha: 2.0,
    r2: 0.99,
    estimatedClass: "O(n^2)",
    validPoints: 3,
    tleTriggered: false,
    maxOkN: 2000,
    maxOkMs: 400,
    ...overrides,
  };
}

describe("classifyRoundStatus (P0 #02 & SKIPPED safety)", () => {
  it("never classifies large-scale ERROR as blue_won even when baseline hit TLE", () => {
    const beforePoints: BenchPoint[] = [
      { n: 500, time_ms: 45, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: 190, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 2000, time_ms: null, status: "TLE" },
      { n: 4000, time_ms: null, status: "SKIPPED" },
    ];
    const afterPoints: BenchPoint[] = [
      { n: 500, time_ms: 1.2, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: 2.4, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 2000, time_ms: null, status: "ERROR", error: "RangeError: Maximum call stack exceeded" },
      { n: 4000, time_ms: null, status: "ERROR", error: "RangeError: Maximum call stack exceeded" },
    ];

    const status = classifyRoundStatus({
      equivalence: PASS_EQ,
      beforePoints,
      afterPoints,
      beforeFit: makeFit({ tleTriggered: true, maxOkN: 1000, maxOkMs: 190 }),
      afterFit: makeFit({ alpha: 1.0, estimatedClass: "O(n)", tleTriggered: false, maxOkN: 1000, maxOkMs: 2.4 }),
      speedup: null,
    });

    expect(status).toBe("error");
  });

  it("requires an OK measurement at the first actual TLE scale to count TLE resolution", () => {
    const beforePoints: BenchPoint[] = [
      { n: 500, time_ms: 80, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: null, status: "TLE" },
      { n: 2000, time_ms: null, status: "SKIPPED" },
    ];
    // Optimized only ran n=500 and missed n=1000
    const afterMissingTleScale: BenchPoint[] = [{ n: 500, time_ms: 70, status: "OK", inputHash: "sample", outputHash: "result" }];

    expect(
      classifyRoundStatus({
        equivalence: PASS_EQ,
        beforePoints,
        afterPoints: afterMissingTleScale,
        beforeFit: makeFit({ tleTriggered: true, maxOkN: 500, maxOkMs: 80 }),
        afterFit: makeFit({ alpha: null, tleTriggered: false, maxOkN: 500, maxOkMs: 70 }),
        speedup: 1.14,
      })
    ).toBe("no_improvement");

    // Optimized completed n=1000 cleanly as OK
    const afterResolvedTle: BenchPoint[] = [
      { n: 500, time_ms: 1.1, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: 2.3, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 2000, time_ms: 4.8, status: "OK", inputHash: "sample", outputHash: "result" },
    ];

    expect(
      classifyRoundStatus({
        equivalence: PASS_EQ,
        beforePoints,
        afterPoints: afterResolvedTle,
        beforeFit: makeFit({ tleTriggered: true, maxOkN: 500, maxOkMs: 80 }),
        afterFit: makeFit({ alpha: 1.04, estimatedClass: "O(n)", tleTriggered: false, maxOkN: 2000, maxOkMs: 4.8 }),
        speedup: 652.1,
      })
    ).toBe("blue_won");
  });

  it("rejects patches that still hit TLE or SKIPPED at larger scales", () => {
    const beforePoints: BenchPoint[] = [
      { n: 500, time_ms: 50, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: 210, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 2000, time_ms: 850, status: "OK", inputHash: "sample", outputHash: "result" },
    ];
    const afterPoints: BenchPoint[] = [
      { n: 500, time_ms: 12, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: null, status: "TLE" },
      { n: 2000, time_ms: null, status: "SKIPPED" },
    ];

    expect(
      classifyRoundStatus({
        equivalence: PASS_EQ,
        beforePoints,
        afterPoints,
        beforeFit: makeFit({ tleTriggered: false }),
        afterFit: makeFit({ alpha: null, tleTriggered: true }),
        speedup: 4.1,
      })
    ).toBe("no_improvement");
  });

  it("returns equivalence_failed when oracle fails regardless of timing", () => {
    const pts: BenchPoint[] = [{ n: 1000, time_ms: 10, status: "OK", inputHash: "sample", outputHash: "result" }];
    expect(
      classifyRoundStatus({
        equivalence: FAIL_EQ,
        beforePoints: pts,
        afterPoints: pts,
        beforeFit: makeFit(),
        afterFit: makeFit({ alpha: 1.0 }),
        speedup: 50,
      })
    ).toBe("equivalence_failed");
  });

  it("rejects regressions where speedup < 1.0 even if alpha dropped slightly", () => {
    const beforePoints: BenchPoint[] = [
      { n: 500, time_ms: 5, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: 18, status: "OK", inputHash: "sample", outputHash: "result" },
    ];
    const afterPoints: BenchPoint[] = [
      { n: 500, time_ms: 15, status: "OK", inputHash: "sample", outputHash: "result" },
      { n: 1000, time_ms: 30, status: "OK", inputHash: "sample", outputHash: "result" },
    ];

    expect(
      classifyRoundStatus({
        equivalence: PASS_EQ,
        beforePoints,
        afterPoints,
        beforeFit: makeFit({ alpha: 1.85 }),
        afterFit: makeFit({ alpha: 1.0 }),
        speedup: 0.6,
      })
    ).toBe("no_improvement");
  });
});
