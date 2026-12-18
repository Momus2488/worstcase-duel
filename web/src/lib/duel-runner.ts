import { checkedRound, classifyRoundStatus } from "./verdict";
import { computeSpeedup, fitEmpiricalExponent } from "@/lib/complexity";
import {
  resetSandboxes,
  runBenchmarkInSandbox,
  runPairedBenchmarkInSandbox,
  verifyEquivalenceInSandbox,
} from "@/lib/sandbox-client";
import type {
  ApiKeyOverrides,
  BenchPoint,
  BlueTeamPatch,
  BlueTeamRequest,
  ComplexityFit,
  DuelRound,
  EquivalenceReport,
  RedTeamAttack,
  RedTeamRequest,
  SupportedLanguage,
} from "@/lib/types";

export { classifyRoundStatus };

export type DuelPhase =
  | "idle"
  | "red_attacking"
  | "benchmarking_before"
  | "blue_patching"
  | "verifying_equivalence"
  | "retrying_equivalence"
  | "benchmarking_after"
  | "round_complete"
  | "completed"
  | "aborted"
  | "error";

export interface DuelProgressEvent {
  round: number;
  maxRounds: number;
  phase: DuelPhase;
  message: string;
  redAttack?: RedTeamAttack;
  beforePoints?: BenchPoint[];
  beforeFit?: ComplexityFit;
  bluePatch?: BlueTeamPatch;
  equivalence?: EquivalenceReport;
}

export interface RunDuelParams {
  language: SupportedLanguage;
  fnName: string;
  originalCode: string;
  edgeCasesJson: string;
  randomGenCode: string;
  scaleGrid: number[];
  maxRounds?: number;
  timeoutMs?: number;
  apiOverrides?: ApiKeyOverrides;
  signal?: AbortSignal;
  onProgress?: (event: DuelProgressEvent) => void;
  onRoundComplete?: (round: DuelRound) => void;
}

export interface RunDuelResult {
  rounds: DuelRound[];
  finalCode: string;
  aborted: boolean;
}

export class DuelAbortedError extends Error {
  constructor() {
    super("Duel stopped by user and sandbox worker terminated.");
    this.name = "DuelAbortedError";
  }
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DuelAbortedError();
  }
}

async function postJson<TRequest, TResponse>(
  url: string,
  payload: TRequest,
  extraHeaders: Record<string, string>,
  signal?: AbortSignal
): Promise<TResponse> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
    signal,
  });

  let data: unknown = null;

  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const serverMessage =
      data && typeof data === "object" && "error" in data && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Request to ${url} failed with HTTP ${response.status}`;
    throw new Error(serverMessage);
  }

  return data as TResponse;
}

function summarizeRoundForNextAttack(round: DuelRound): string {
  const beforeAlpha = round.beforeFit.alpha !== null ? round.beforeFit.alpha.toFixed(2) : "n/a";
  const afterAlpha = round.afterFit.alpha !== null ? round.afterFit.alpha.toFixed(2) : "n/a";
  const speedupStr = round.speedup !== null ? `${round.speedup.toFixed(1)}x` : "n/a";

  return [
    `Round ${round.round} status=${round.status}.`,
    `Previous Red attack targeted ${round.redAttack.vulnerabilityType}: ${round.redAttack.attackSummary}.`,
    `Empirical exponent moved from alpha=${beforeAlpha} to alpha=${afterAlpha} (speedup=${speedupStr}).`,
    `Blue Team applied ${round.bluePatch.dataStructureUsed} (${round.bluePatch.algorithmChange}).`,
    `Find a different worst-case bottleneck or degenerate input pattern against the updated code.`,
  ].join(" ");
}

/**
 * Client-side adversarial Red-Blue duel orchestrator.
 * Runs 1-2 adversarial rounds with physical timing in isolated browser Workers
 * and a 3-layer differential equivalence oracle with 1 automatic repair retry.
 */
export async function runLiveDuel(params: RunDuelParams): Promise<RunDuelResult> {
  const {
    language,
    fnName,
    originalCode,
    edgeCasesJson,
    randomGenCode,
    scaleGrid,
    maxRounds = 2,
    timeoutMs = 1500,
    apiOverrides,
    signal,
    onProgress,
    onRoundComplete,
  } = params;

  const rounds: DuelRound[] = [];
  let currentCode = originalCode;
  let previousRoundSummary: string | undefined;

  const redHeaders: Record<string, string> = {};
  if (apiOverrides?.deepseekApiKey?.trim()) {
    redHeaders["x-deepseek-key"] = apiOverrides.deepseekApiKey.trim();
  }

  const blueHeaders: Record<string, string> = {};
  if (apiOverrides?.geminiApiKey?.trim()) {
    blueHeaders["x-gemini-key"] = apiOverrides.geminiApiKey.trim();
  }

  // Reset isolated browser workers before starting a fresh duel so module/RNG state cannot leak across duels
  resetSandboxes();

  try {
    for (let round = 1; round <= maxRounds; round += 1) {
      assertNotAborted(signal);
      const roundSeed = 1337 + round * 1009;

      // 1. Red Team synthesizes worst-case generator
      onProgress?.({
        round,
        maxRounds,
        phase: "red_attacking",
        message: `Round ${round}/${maxRounds}: Red Team analyzing ${fnName} for worst-case complexity traps...`,
      });

      const redRequest: RedTeamRequest = {
        language,
        fnName,
        code: currentCode,
        round,
        previousRoundSummary,
        scaleGrid,
        model: apiOverrides?.redModel?.trim() || undefined,
      };

      const redAttack = await postJson<RedTeamRequest, RedTeamAttack>(
        "/api/red-team",
        redRequest,
        redHeaders,
        signal
      );

      assertNotAborted(signal);

      // Keep the workload grid independent of model choices.
      const effectiveScaleGrid = [...new Set(scaleGrid)].sort((a, b) => a - b);
      redAttack.scaleGrid = effectiveScaleGrid;

      // 2. Benchmark the immutable reference so the round can be reproduced independently under Red Team's worst-case input
      onProgress?.({
        round,
        maxRounds,
        phase: "benchmarking_before",
        message: `Round ${round}/${maxRounds}: Executing Red Team attack (${redAttack.vulnerabilityType}) in isolated ${language === "python" ? "Pyodide WASM" : "JS"} worker...`,
        redAttack,
      });

      const beforePoints = await runBenchmarkInSandbox({
        language,
        code: originalCode,
        fnName,
        generatorCode: redAttack.generatorCode,
        scaleGrid: effectiveScaleGrid,
        timeoutMs,
        seed: roundSeed,
        freshWorker: true,
      });

      assertNotAborted(signal);

      const failure = beforePoints.find(p => p.status === "ERROR");
      if (failure) throw Error(failure.error || "Baseline failed. Check input format.");
      const beforeFit = fitEmpiricalExponent(beforePoints);

      // 3. Blue Team proposes algorithmic / data-structure patch
      onProgress?.({
        round,
        maxRounds,
        phase: "blue_patching",
        message: `Round ${round}/${maxRounds}: Blue Team synthesizing optimized data structure against empirical α=${beforeFit.alpha !== null ? beforeFit.alpha.toFixed(2) : "n/a"}...`,
        redAttack,
        beforePoints,
        beforeFit,
      });

      const blueRequest: BlueTeamRequest = {
        language,
        fnName,
        originalCode,
        currentCode,
        round,
        redAttack,
        beforePoints: beforePoints.map(({ n, time_ms, status }) => ({ n, time_ms, status })),
        beforeFit,
        model: apiOverrides?.blueModel?.trim() || undefined,
      };

      let bluePatch = await postJson<BlueTeamRequest, BlueTeamPatch>(
        "/api/blue-team",
        blueRequest,
        blueHeaders,
        signal
      );

      assertNotAborted(signal);

      // 4. 3-Layer Differential Equivalence Oracle
      onProgress?.({
        round,
        maxRounds,
        phase: "verifying_equivalence",
        message: `Round ${round}/${maxRounds}: Running 3-layer differential equivalence oracle (edge + random + scaled Red inputs)...`,
        redAttack,
        beforePoints,
        beforeFit,
        bluePatch,
      });

      let equivalence = await verifyEquivalenceInSandbox({
        language,
        originalCode,
        optimizedCode: bluePatch.optimizedCode,
        fnName,
        edgeCasesJson,
        randomGenCode,
        redGenCode: redAttack.generatorCode,
        timeoutMs,
      });

      assertNotAborted(signal);

      let retriedFromEquivalence = false;

      // 5. Automatic 1x repair retry on equivalence failure
      if (!equivalence.passed) {
        retriedFromEquivalence = true;
        onProgress?.({
          round,
          maxRounds,
          phase: "retrying_equivalence",
          message: `Round ${round}/${maxRounds}: Equivalence mismatch on ${equivalence.firstCounterexample?.layer ?? "test"} layer — sending counterexample to Blue Team for automatic repair...`,
          redAttack,
          beforePoints,
          beforeFit,
          bluePatch,
          equivalence,
        });

        const retryRequest: BlueTeamRequest = {
          ...blueRequest,
          currentCode: bluePatch.optimizedCode,
          failedEquivalence: equivalence.firstCounterexample,
        };

        bluePatch = await postJson<BlueTeamRequest, BlueTeamPatch>(
          "/api/blue-team",
          retryRequest,
          blueHeaders,
          signal
        );

        assertNotAborted(signal);

        onProgress?.({
          round,
          maxRounds,
          phase: "verifying_equivalence",
          message: `Round ${round}/${maxRounds}: Re-verifying repaired Blue Team patch across all 3 equivalence layers...`,
          redAttack,
          beforePoints,
          beforeFit,
          bluePatch,
        });

        equivalence = await verifyEquivalenceInSandbox({
          language,
          originalCode,
          optimizedCode: bluePatch.optimizedCode,
          fnName,
          edgeCasesJson,
          randomGenCode,
          redGenCode: redAttack.generatorCode,
          timeoutMs,
        });

        assertNotAborted(signal);
      }

      // 6. Benchmark Blue Team's verified patch under the exact same Red Team input
      let afterPoints: BenchPoint[] = [];
      let afterFit: ComplexityFit = fitEmpiricalExponent([]);
      let speedup: number | null = null;

      if (equivalence.passed) {
        onProgress?.({
          round,
          maxRounds,
          phase: "benchmarking_after",
          message: `Round ${round}/${maxRounds}: Equivalence PASSED (${equivalence.passedCases}/${equivalence.totalCases}) — benchmarking Blue Team patch (${bluePatch.dataStructureUsed})...`,
          redAttack,
          beforePoints,
          beforeFit,
          bluePatch,
          equivalence,
        });

        afterPoints = await runBenchmarkInSandbox({
          language,
          code: bluePatch.optimizedCode,
          fnName,
          generatorCode: redAttack.generatorCode,
          scaleGrid: effectiveScaleGrid,
          timeoutMs,
          seed: roundSeed,
          freshWorker: true,
        });

        assertNotAborted(signal);

        afterFit = fitEmpiricalExponent(afterPoints);
        speedup = computeSpeedup(beforePoints, afterPoints);
      }

      const status = classifyRoundStatus({
        equivalence,
        beforePoints,
        afterPoints,
        beforeFit,
        afterFit,
        speedup,
      });

      const duelRound: DuelRound = {
        round,
        redAttack,
        beforePoints,
        beforeFit,
        bluePatch,
        equivalence,
        afterPoints,
        afterFit,
        speedup,
        status,
        retriedFromEquivalence,
      };

      checkedRound(duelRound);
      rounds.push(duelRound);
      onRoundComplete?.(duelRound);

      onProgress?.({
        round,
        maxRounds,
        phase: "round_complete",
        message: `Round ${round}/${maxRounds} finished: ${status.replace("_", " ").toUpperCase()}.`,
        redAttack,
        beforePoints,
        beforeFit,
        bluePatch,
        equivalence,
      });

      if (status === "blue_won") {
        currentCode = bluePatch.optimizedCode;
      }

      previousRoundSummary = summarizeRoundForNextAttack(duelRound);

      // Stop early if equivalence failed even after retry or optimized patch threw a large-scale runtime error
      if (status === "equivalence_failed" || status === "error") {
        break;
      }
    }

    onProgress?.({
      round: rounds.length,
      maxRounds,
      phase: "completed",
      message: `Duel complete (${rounds.length} round${rounds.length === 1 ? "" : "s"}).`,
    });

    return {
      rounds,
      finalCode: currentCode,
      aborted: false,
    };
  } catch (err) {
    if (
      err instanceof DuelAbortedError ||
      (err instanceof DOMException && err.name === "AbortError") ||
      signal?.aborted
    ) {
      onProgress?.({
        round: rounds.length,
        maxRounds,
        phase: "aborted",
        message: "Duel stopped and isolated sandbox worker terminated.",
      });
      return {
        rounds,
        finalCode: currentCode,
        aborted: true,
      };
    }

    onProgress?.({
      round: rounds.length + 1,
      maxRounds,
      phase: "error",
      message: err instanceof Error ? err.message : "Unexpected duel error",
    });
    throw err;
  } finally {
    // Tear down workers at duel end to guarantee clean state isolation for subsequent runs
    if (!signal?.aborted) resetSandboxes();
  }
}

/**
 * Re-executes a single existing round (e.g. from Instant Replay) directly inside
 * the local browser Web Worker / Pyodide WASM sandbox with zero LLM API calls.
 */
export async function verifyRoundInPhysicalSandbox(params: {
  language: SupportedLanguage;
  fnName: string;
  originalCode: string;
  edgeCasesJson: string;
  randomGenCode: string;
  round: DuelRound;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<DuelRound> {
  const {
    language,
    fnName,
    originalCode,
    edgeCasesJson,
    randomGenCode,
    round,
    timeoutMs = 1500,
    signal,
  } = params;

  assertNotAborted(signal);

  const equivalence = await verifyEquivalenceInSandbox({
    language,
    originalCode,
    optimizedCode: round.bluePatch.optimizedCode,
    fnName,
    edgeCasesJson,
    randomGenCode,
    redGenCode: round.redAttack.generatorCode,
    timeoutMs,
  });
  assertNotAborted(signal);

  const roundSeed = 1337 + round.round * 1009;
  let beforePoints: BenchPoint[];
  let afterPoints: BenchPoint[];

  if (equivalence.passed) {
    const paired = await runPairedBenchmarkInSandbox({
      language,
      beforeCode: originalCode,
      afterCode: round.bluePatch.optimizedCode,
      fnName,
      generatorCode: round.redAttack.generatorCode,
      scaleGrid: round.redAttack.scaleGrid,
      timeoutMs,
      seed: roundSeed,
    });
    beforePoints = paired.beforePoints;
    afterPoints = paired.afterPoints;
  } else {
    beforePoints = await runBenchmarkInSandbox({
      language,
      code: originalCode,
      fnName,
      generatorCode: round.redAttack.generatorCode,
      scaleGrid: round.redAttack.scaleGrid,
      timeoutMs,
      seed: roundSeed,
      freshWorker: true,
    });
    afterPoints = [];
  }
  assertNotAborted(signal);

  const beforeFit = fitEmpiricalExponent(beforePoints);
  const afterFit = fitEmpiricalExponent(afterPoints);
  const speedup = equivalence.passed ? computeSpeedup(beforePoints, afterPoints) : null;
  const status = classifyRoundStatus({
    equivalence,
    beforePoints,
    afterPoints,
    beforeFit,
    afterFit,
    speedup,
  });

  return checkedRound({
    ...round,
    beforePoints,
    beforeFit,
    equivalence,
    afterPoints,
    afterFit,
    speedup,
    status,
  });
}
