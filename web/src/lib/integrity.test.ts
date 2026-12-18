import { describe, expect, it, vi, afterEach } from "vitest";
import { classifyRoundStatus } from "./duel-runner";
import { computeSpeedup, fitEmpiricalExponent } from "./complexity";
import { fingerprint } from "./fingerprint";
import { deepEqual, runJsDifferentialEquivalence } from "./sandbox-logic";
import { checkRequestRateLimit, sharedKeysEnabled, sharedRateLimiter } from "./rate-limit";
import { PRESET_PROBLEMS } from "./presets";
import { runBenchmarkInSandbox, terminateAllSandboxes } from "./sandbox-client";
import type { BenchPoint } from "./types";

const reference: BenchPoint[] = [50, 100, 200].map(n => ({
  n, time_ms: n, status: "OK", inputHash: "input", outputHash: "output"
}));
function verdict(change: Partial<BenchPoint>) {
  const after = reference.map(p => ({...p, time_ms: 1}));
  Object.assign(after[2], change);
  return classifyRoundStatus({
    equivalence: { passed: true, passedCases: 1, totalCases: 1 },
    beforePoints: reference, afterPoints: after,
    beforeFit: fitEmpiricalExponent(reference), afterFit: fitEmpiricalExponent(after),
    speedup: 999,
  });
}

describe("Integrity of measured results", () => {
  it("detects wrong answers only visible at the largest size", () => {
    expect(verdict({ outputHash: "wrong" })).toBe("equivalence_failed");
    expect(verdict({ inputHash: "changed" })).toBe("error");
    expect(verdict({ time_ms: 205 })).toBe("no_improvement");
    expect(verdict({})).toBe("blue_won");
  });
  it("recognizes resolved TLE at scale 0 and below-noise-floor after points without relaxing hashes", () => {
    const tleAtScale0: BenchPoint[] = [
      { n: 100, time_ms: null, status: "TLE" },
      { n: 200, time_ms: null, status: "SKIPPED" },
      { n: 400, time_ms: null, status: "SKIPPED" },
    ];
    const okAfter: BenchPoint[] = [100, 200, 400].map(n => ({
      n, time_ms: 0.4, status: "OK", inputHash: "in", outputHash: "out",
    }));
    expect(classifyRoundStatus({
      equivalence: { passed: true, passedCases: 16, totalCases: 16 },
      beforePoints: tleAtScale0, afterPoints: okAfter,
      beforeFit: fitEmpiricalExponent(tleAtScale0), afterFit: fitEmpiricalExponent(okAfter),
      speedup: null,
    })).toBe("blue_won");

    const beforeSubNoiseTle: BenchPoint[] = [
      { n: 100, time_ms: 0.04, status: "OK", inputHash: "in", outputHash: "out" },
      { n: 200, time_ms: null, status: "TLE" },
      { n: 400, time_ms: null, status: "SKIPPED" },
    ];
    const afterSubNoise: BenchPoint[] = [
      { n: 100, time_ms: 0.02, status: "OK", inputHash: "in", outputHash: "out" },
      { n: 200, time_ms: 0.03, status: "OK", inputHash: "in", outputHash: "out" },
      { n: 400, time_ms: 0.04, status: "OK", inputHash: "in", outputHash: "out" },
    ];
    expect(classifyRoundStatus({
      equivalence: { passed: true, passedCases: 16, totalCases: 16 },
      beforePoints: beforeSubNoiseTle, afterPoints: afterSubNoise,
      beforeFit: fitEmpiricalExponent(beforeSubNoiseTle), afterFit: fitEmpiricalExponent(afterSubNoise),
      speedup: null,
    })).toBe("blue_won");

    // Still fails equivalence if completed pair outputHash disagrees before TLE
    const mismatchedAfter = afterSubNoise.map((p, i) => (i === 0 ? { ...p, outputHash: "diff" } : p));
    expect(classifyRoundStatus({
      equivalence: { passed: true, passedCases: 16, totalCases: 16 },
      beforePoints: beforeSubNoiseTle, afterPoints: mismatchedAfter,
      beforeFit: fitEmpiricalExponent(beforeSubNoiseTle), afterFit: fitEmpiricalExponent(mismatchedAfter),
      speedup: null,
    })).toBe("equivalence_failed");
  });
  it("uses structural order and distinguishes typed keys", async () => {
    expect(await fingerprint(new Set([1, 2]))).toBe(await fingerprint(new Set([2, 1])));
    expect(await fingerprint({a: [1], b: 2})).toBe(await fingerprint({b: 2, a: [1]}));
    expect(await fingerprint(new Map([[1, 2]]))).not.toBe(await fingerprint(new Map([["1", 2]])));
    await expect(fingerprint([NaN])).rejects.toThrow();
    expect(deepEqual(2 ** 53, 2 ** 53)).toBe(false);
    const obj = { n: NaN };
    expect(deepEqual(obj, obj)).toBe(false);
  });
  it("does not accept empty thrown strings", () => {
    const eq = runJsDifferentialEquivalence(() => { throw ""; }, () => undefined, [{layer:"edge", args:[]}]);
    expect(eq.passed).toBe(false);
  });
  it("recomputes saved ratios from completed scales", () => {
    for (const p of PRESET_PROBLEMS) for (const r of p.replayRounds)
      expect(computeSpeedup(r.beforePoints, r.afterPoints)).toBeCloseTo(r.speedup!, 2);
  });
  it("requires explicit production opt-in for public spending", () => {
    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("SHARED_DEMO_KEYS", undefined);
      expect(sharedKeysEnabled()).toBe(false);
      vi.stubEnv("SHARED_DEMO_KEYS", "enabled");
      expect(sharedKeysEnabled()).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });
  it("shares one quota across scopes and ignores untrusted IP metadata", () => {
    sharedRateLimiter.reset();
    vi.stubEnv("RATE_LIMIT_MAX_PER_HOUR", "1");
    try {
      expect(checkRequestRateLimit(new Headers(), {scope:"red", hasCustomKey:false}).allowed).toBe(true);
      expect(checkRequestRateLimit(new Headers({"x-forwarded-for":"192.0.2.1"}), {scope:"blue",hasCustomKey:false}).allowed).toBe(false);
    } finally { vi.unstubAllEnvs(); sharedRateLimiter.reset(); }
  });
});

describe("Worker lifecycle", () => {
  afterEach(() => { terminateAllSandboxes(); vi.unstubAllGlobals(); vi.useRealTimers(); });
  const params = {language:"javascript" as const, fnName:"run", code:"", generatorCode:"", scaleGrid:[1,2], timeoutMs:10};
  function mockWorker(initializes: boolean) {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    let instances = 0;
    vi.stubGlobal("Worker", class extends EventTarget {
      index = ++instances;
      terminate() {}
      postMessage({id,type}: {id:string;type:string}) {
        if (!initializes || (this.index === 1 && type !== "init")) return;
        const data = type === "init" ? {id,type:"ready"} :
          {id,type:"benchmark_result",ok:true,time_ms:1,inputHash:"a",outputHash:"b"};
        this.dispatchEvent(new MessageEvent("message",{data}));
      }
    });
  }
  it("separates init failures from algorithm timeouts", async () => {
    mockWorker(false);
    const fail = expect(runBenchmarkInSandbox(params)).rejects.toThrow(/could not start/);
    await vi.advanceTimersByTimeAsync(5100);
    await fail;
  });
  it("terminates once, skips larger sizes, and rebuilds", async () => {
    mockWorker(true);
    const first = runBenchmarkInSandbox(params);
    await vi.advanceTimersByTimeAsync(11);
    expect((await first).map(p => p.status)).toEqual(["TLE","SKIPPED"]);
    expect((await runBenchmarkInSandbox(params)).map(p => p.status)).toEqual(["OK","OK"]);
  });
  it("invalidates pending work on stop", async () => {
    mockWorker(true);
    const first = runBenchmarkInSandbox(params);
    terminateAllSandboxes();
    await expect(first).rejects.toThrow(/Cancelled|terminated/i);
  });
});
