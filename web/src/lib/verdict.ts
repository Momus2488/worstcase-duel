import { computeSpeedup } from "./complexity";
import type { BenchPoint, ComplexityFit, DuelRound, EquivalenceReport } from "./types";

export function classifyRoundStatus(params: {
  equivalence: EquivalenceReport;
  beforePoints: BenchPoint[];
  afterPoints: BenchPoint[];
  beforeFit: ComplexityFit;
  afterFit: ComplexityFit;
  speedup: number | null;
}): DuelRound["status"] {
  const { equivalence, beforePoints, afterPoints, beforeFit, afterFit } = params;

  if (!equivalence.passed) {
    return "equivalence_failed";
  }

  if (!beforePoints.length || !afterPoints.length || beforePoints.some(p => p.status === "ERROR") ||
      afterPoints.some(p => p.status === "ERROR")) return "error";
  if (afterPoints.some(p => p.status !== "OK")) return "no_improvement";
  if (beforePoints.length !== afterPoints.length) return "no_improvement";
  let pairs = 0;
  let timedOut = false;
  for (const [i, b] of beforePoints.entries()) {
    const a = afterPoints[i];
    if (a.n !== b.n || !Number.isSafeInteger(b.n) || b.n <= (beforePoints[i-1]?.n ?? 0) ||
        a.time_ms === null || !Number.isFinite(a.time_ms) || a.time_ms < 0) return "error";
    if (timedOut) {
      if (b.status !== "SKIPPED") return "error";
      continue;
    }
    if (b.status === "TLE") { timedOut = true; continue; }
    if (b.status !== "OK" || b.time_ms === null || !Number.isFinite(b.time_ms) || b.time_ms < 0)
      return "error";
    if (!b.inputHash || !b.outputHash || !a.inputHash || !a.outputHash || b.inputHash !== a.inputHash) return "error";
    if (b.outputHash !== a.outputHash) return "equivalence_failed";
    pairs++;
  }
  if ((!pairs && !timedOut) || !equivalence.totalCases || equivalence.passedCases !== equivalence.totalCases)
    return "no_improvement";
  const ratio = computeSpeedup(beforePoints, afterPoints);
  if (ratio !== null && ratio < 1) return "no_improvement";
  if (timedOut) return "blue_won";
  if (ratio === null) return "no_improvement";
  const reliableSlope = [beforeFit, afterFit].every(f => f.validPoints >= 3 && (f.r2 ?? 0) >= 0.9);
  const slopeWin = reliableSlope && beforeFit.alpha !== null && afterFit.alpha !== null &&
    beforeFit.alpha - afterFit.alpha >= 0.3;
  return ratio >= 1.25 || slopeWin ? "blue_won" : "no_improvement";
}

export function checkedRound(round: DuelRound): DuelRound {
  const next: DuelRound = { ...round };
  const { beforePoints, afterPoints, status } = next;
  const mismatch = beforePoints.find((p,i) => p.status === "OK" &&
    afterPoints[i]?.status === "OK" && p.outputHash !== afterPoints[i].outputHash);
  if (status === "equivalence_failed" && mismatch && next.equivalence.passed) {
    next.equivalence = {
      ...next.equivalence, passed: false, totalCases: next.equivalence.totalCases + 1,
      firstCounterexample: {
        layer: "red_scaled", inputSummary: "N=" + mismatch.n,
        expectedSummary: "Original result and arguments",
        actualSummary: "Different full-scale result or side effects",
      }
    };
  }
  if (status === "error" || !next.equivalence.passed || afterPoints.some(p => p.status !== "OK"))
    next.speedup = null;
  next.measured = status !== "error" && next.equivalence.passed && afterPoints.every(p => p.status === "OK");
  return next;
}
