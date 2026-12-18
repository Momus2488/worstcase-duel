import type { BenchPoint, ComplexityFit } from "@/lib/types";

export const MIN_VALID_MS = 0.05;
const DEFAULT_TIMEOUT_MS = 1500;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function classifyComplexity(
  alpha: number | null,
  tleTriggered: boolean,
  okCount: number,
  maxOkMs: number | null
): string {
  if (alpha === null) {
    if (tleTriggered) {
      return "TLE";
    }
    if (okCount > 0 && maxOkMs !== null && maxOkMs <= MIN_VALID_MS) {
      return "Below noise floor (<0.05ms)";
    }
    if (okCount === 0) {
      return "Error";
    }
    return "Insufficient Data";
  }

  if (alpha < 0.35) {
    return tleTriggered ? "TLE" : "O(1) / O(log n)";
  }
  if (alpha < 1.15) {
    return tleTriggered ? "TLE" : "O(n)";
  }
  if (alpha < 1.45) {
    return tleTriggered ? "TLE" : "O(n log n)";
  }
  if (alpha < 2.45) {
    return "O(n^2)";
  }
  return "O(n^3+)";
}

/**
 * Fits an empirical complexity exponent `alpha` via least-squares log-log regression:
 *   log(T) = alpha * log(N) + c
 * Only OK points with finite N > 0 and time_ms > 0.05ms are included in the regression.
 * SKIPPED points are ignored. Never returns NaN or Infinity.
 */
export function fitEmpiricalExponent(points: BenchPoint[]): ComplexityFit {
  const tleTriggered = points.some((p) => p.status === "TLE");

  const okPoints = points.filter(
    (p): p is BenchPoint & { time_ms: number } =>
      p.status === "OK" &&
      typeof p.time_ms === "number" &&
      Number.isFinite(p.time_ms) &&
      p.time_ms >= 0 &&
      typeof p.n === "number" &&
      Number.isFinite(p.n) &&
      p.n > 0
  );

  let maxOkN: number | null = null;
  let maxOkMs: number | null = null;
  for (const p of okPoints) {
    if (maxOkN === null || p.n > maxOkN) {
      maxOkN = p.n;
      maxOkMs = roundTo(p.time_ms, 3);
    }
  }

  const regressionPoints = okPoints.filter((p) => p.time_ms > MIN_VALID_MS);
  const validPoints = regressionPoints.length;

  if (validPoints < 2) {
    return {
      alpha: null,
      r2: null,
      estimatedClass: classifyComplexity(null, tleTriggered, okPoints.length, maxOkMs),
      validPoints,
      tleTriggered,
      maxOkN,
      maxOkMs,
    };
  }

  const xs = regressionPoints.map((p) => Math.log(p.n));
  const ys = regressionPoints.map((p) => Math.log(p.time_ms));

  const meanX = xs.reduce((acc, v) => acc + v, 0) / validPoints;
  const meanY = ys.reduce((acc, v) => acc + v, 0) / validPoints;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < validPoints; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  // All valid points share the same N -> cannot fit a slope
  if (!Number.isFinite(sxx) || sxx <= 1e-12) {
    return {
      alpha: null,
      r2: null,
      estimatedClass: classifyComplexity(null, tleTriggered, okPoints.length, maxOkMs),
      validPoints,
      tleTriggered,
      maxOkN,
      maxOkMs,
    };
  }

  const rawAlpha = sxy / sxx;
  if (!Number.isFinite(rawAlpha)) {
    return {
      alpha: null,
      r2: null,
      estimatedClass: classifyComplexity(null, tleTriggered, okPoints.length, maxOkMs),
      validPoints,
      tleTriggered,
      maxOkN,
      maxOkMs,
    };
  }

  const intercept = meanY - rawAlpha * meanX;
  let rawR2: number;
  if (syy <= 1e-12) {
    // Perfectly flat constant runtime across different N -> exact constant fit
    rawR2 = 1;
  } else {
    let ssRes = 0;
    for (let i = 0; i < validPoints; i++) {
      const predicted = intercept + rawAlpha * xs[i];
      const residual = ys[i] - predicted;
      ssRes += residual * residual;
    }
    rawR2 = 1 - ssRes / syy;
    if (!Number.isFinite(rawR2)) {
      rawR2 = 0;
    }
    rawR2 = Math.max(0, Math.min(1, rawR2));
  }

  const alpha = roundTo(rawAlpha, 3);
  const r2 = roundTo(rawR2, 4);

  return {
    alpha,
    r2,
    estimatedClass: classifyComplexity(alpha, tleTriggered, okPoints.length, maxOkMs),
    validPoints,
    tleTriggered,
    maxOkN,
    maxOkMs,
  };
}

/**
 * Computes conservative physical speedup between before and after benchmark curves.
 * Compares the largest common N where `after` is OK and above the 0.05ms noise floor:
 *  - NEVER uses `SKIPPED` or `ERROR` points to fabricate speedup.
 *  - NEVER divides by a sub-noise (<0.05ms) denominator.
 *  - If `before` hit an actual `TLE` at that exact N and `after` is OK with `time_ms >= 0.05`,
 *    computes a conservative lower-bound speedup using `timeoutMs` (default 1500ms).
 *  - Otherwise falls back to the largest common N where both are OK (with `after.time_ms >= 0.05`).
 */
export function computeSpeedup(
  beforePoints: BenchPoint[],
  afterPoints: BenchPoint[],
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): number | null {
  const safeTimeout =
    Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;

  const beforeByN = new Map<number, BenchPoint>();
  for (const point of beforePoints) {
    if (typeof point.n === "number" && Number.isFinite(point.n) && point.n > 0) {
      beforeByN.set(point.n, point);
    }
  }

  const comparableAfter = afterPoints
    .filter(
      (p): p is BenchPoint & { time_ms: number } =>
        p.status === "OK" &&
        typeof p.time_ms === "number" &&
        Number.isFinite(p.time_ms) &&
        p.time_ms >= MIN_VALID_MS &&
        beforeByN.has(p.n)
    )
    .sort((a, b) => b.n - a.n);

  for (const after of comparableAfter) {
    const before = beforeByN.get(after.n);
    if (!before) continue;

    // Never fabricate speedup from unmeasured SKIPPED or ERROR points
    if (before.status === "SKIPPED" || before.status === "ERROR") {
      continue;
    }

    if (before.status === "TLE") {
      const beforeLowerBound = Math.max(
        typeof before.time_ms === "number" && Number.isFinite(before.time_ms)
          ? before.time_ms
          : 0,
        safeTimeout
      );
      const ratio = beforeLowerBound / after.time_ms;
      if (Number.isFinite(ratio) && ratio > 0) {
        return roundTo(ratio, 2);
      }
      continue;
    }

    if (
      before.status === "OK" &&
      typeof before.time_ms === "number" &&
      Number.isFinite(before.time_ms) &&
      before.time_ms >= 0
    ) {
      const ratio = before.time_ms / after.time_ms;
      if (Number.isFinite(ratio) && ratio >= 0) {
        return roundTo(ratio, 2);
      }
    }
  }

  return null;
}
