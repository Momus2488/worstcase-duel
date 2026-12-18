import type {
  BenchPoint,
  EquivalenceReport,
  SupportedLanguage,
} from "@/lib/types";
import type {
  SandboxWorkerRequest,
  SandboxWorkerResponse,
} from "@/lib/sandbox-logic";

const DEFAULT_TIMEOUT_MS = 1500;
const JS_INIT_TIMEOUT_MS = 5000;
const PY_INIT_TIMEOUT_MS = 45000;

type WorkerTaskErrorKind = "TLE" | "TERMINATED" | "RUNTIME";

class SandboxWorkerError extends Error {
  readonly kind: WorkerTaskErrorKind;

  constructor(kind: WorkerTaskErrorKind, message: string) {
    super(message);
    this.name = "SandboxWorkerError";
    this.kind = kind;
  }
}

interface PendingTask {
  id: string;
  timer: ReturnType<typeof setTimeout>;
  resolve: (response: SandboxWorkerResponse) => void;
  reject: (error: SandboxWorkerError) => void;
}

let requestCounter = 0;

function nextRequestId(prefix: string): string {
  requestCounter += 1;
  return `${prefix}-${Date.now()}-${requestCounter}`;
}

function isBrowserWorkerSupported(): boolean {
  return typeof window !== "undefined" && typeof Worker !== "undefined";
}

function derivePointSeed(baseSeed: number | undefined, n: number): number | undefined {
  if (typeof baseSeed !== "number" || !Number.isFinite(baseSeed)) {
    return undefined;
  }
  return ((Math.trunc(baseSeed) * 1000003) ^ Math.imul(n, 7919)) >>> 0;
}

function createWorkerForLanguage(language: SupportedLanguage): Worker {
  if (!isBrowserWorkerSupported()) {
    throw new SandboxWorkerError(
      "RUNTIME",
      "Browser Web Worker API is unavailable in this environment."
    );
  }

  if (language === "javascript") {
    return new Worker(
      new URL("../workers/js-sandbox.worker.ts", import.meta.url),
      { type: "module" }
    );
  }

  return new Worker(
    new URL("../workers/py-sandbox.worker.ts", import.meta.url),
    { type: "module" }
  );
}

class SandboxWorkerHandle {
  private readonly language: SupportedLanguage;
  private worker: Worker | null = null;
  private isReady = false;
  private pending: PendingTask | null = null;
  private generation = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(language: SupportedLanguage) {
    this.language = language;
  }

  private spawnWorker(): Worker {
    const worker = createWorkerForLanguage(this.language);

    worker.addEventListener("message", (event: MessageEvent<SandboxWorkerResponse>) => {
      if (worker !== this.worker) return;
      const response = event.data;
      if (!response || typeof response.id !== "string") return;
      if (!this.pending || this.pending.id !== response.id) return;

      const task = this.pending;
      this.pending = null;
      clearTimeout(task.timer);

      if (response.type === "error") {
        task.reject(new SandboxWorkerError("RUNTIME", response.error));
      } else {
        task.resolve(response);
      }
    });

    worker.addEventListener("error", (event: ErrorEvent) => {
      if (worker !== this.worker) return;
      const message = event.message || "Sandbox worker crashed unexpectedly.";
      this.destroyWorker("RUNTIME", message);
    });

    this.worker = worker;
    this.isReady = false;
    return worker;
  }

  private destroyWorker(kind: WorkerTaskErrorKind, reason: string): void {
    const activeWorker = this.worker;
    this.worker = null;
    this.isReady = false;

    if (activeWorker) {
      try {
        activeWorker.terminate();
      } catch {
        // Ignore termination cleanup errors
      }
    }

    if (this.pending) {
      const task = this.pending;
      this.pending = null;
      clearTimeout(task.timer);
      task.reject(new SandboxWorkerError(kind, reason));
    }
  }

  private sendRaw(
    request: SandboxWorkerRequest,
    timeoutMs: number
  ): Promise<SandboxWorkerResponse> {
    const worker = this.worker ?? this.spawnWorker();

    return new Promise<SandboxWorkerResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        // Hard kill worker on TLE; next run automatically respawns a clean worker
        this.destroyWorker(
          "TLE",
          `Execution exceeded hard timeout (${timeoutMs}ms). Worker terminated.`
        );
      }, timeoutMs);

      this.pending = {
        id: request.id,
        timer,
        resolve,
        reject,
      };

      try {
        worker.postMessage(request);
      } catch (err) {
        this.destroyWorker(
          "RUNTIME",
          err instanceof Error ? err.message : String(err)
        );
      }
    });
  }

  private async ensureReady(): Promise<void> {
    if (this.worker && this.isReady) {
      return;
    }

    if (!this.worker) {
      this.spawnWorker();
    }

    const initTimeout =
      this.language === "python" ? PY_INIT_TIMEOUT_MS : JS_INIT_TIMEOUT_MS;
    const response = await this.sendRaw(
      { id: nextRequestId(`${this.language}-init`), type: "init" },
      initTimeout
    ).catch(err => {
      if (err instanceof SandboxWorkerError && err.kind === "TERMINATED") throw err;
      this.destroyWorker("RUNTIME", "Initialization failed");
      throw new Error(this.language === "python"
        ? "Pyodide could not load. Check CDN access, use JavaScript or try Instant Replay."
        : "JavaScript Worker could not start. Try Instant Replay.");
    });

    if (response.type !== "ready") {
      throw new SandboxWorkerError(
        "RUNTIME",
        `Unexpected init response from ${this.language} worker.`
      );
    }
    this.isReady = true;
  }

  /**
   * Serializes worker access so only one task runs per worker at a time.
   * Ensures init time (e.g. Pyodide CDN load) is NOT counted against per-point TLE timeout.
   */
  runExclusive(
    buildRequest: (id: string) => SandboxWorkerRequest,
    timeoutMs: number
  ): Promise<SandboxWorkerResponse> {
    const generation = this.generation;
    const check = () => {
      if (generation !== this.generation) throw new SandboxWorkerError("TERMINATED", "Cancelled");
    };
    const execute = async (): Promise<SandboxWorkerResponse> => {
      check();
      await this.ensureReady();
      check();
      const id = nextRequestId(this.language);
      return this.sendRaw(buildRequest(id), timeoutMs);
    };

    const resultPromise = this.queue.then(execute, execute);
    // Keep queue chain settled regardless of task failure
    this.queue = resultPromise.then(
      () => undefined,
      () => undefined
    );
    return resultPromise;
  }

  terminate(): void {
    this.generation++;
    this.destroyWorker("TERMINATED", "Sandbox worker terminated by user.");
  }
}

const handles: Record<SupportedLanguage, SandboxWorkerHandle> = {
  javascript: new SandboxWorkerHandle("javascript"),
  python: new SandboxWorkerHandle("python"),
};

export function terminateAllSandboxes(): void {
  handles.javascript.terminate();
  handles.python.terminate();
}

/**
 * Resets all language sandboxes by terminating active workers so subsequent
 * duels start with fresh worker/interpreter state and zero leaked module state.
 */
export function resetSandboxes(): void {
  terminateAllSandboxes();
}

interface InternalBenchmarkResult {
  points: BenchPoint[];
  inputSummaries: Record<number, string>;
}

async function runBenchmarkInternal(params: {
  language: SupportedLanguage;
  code: string;
  fnName: string;
  generatorCode: string;
  scaleGrid: number[];
  timeoutMs?: number;
  seed?: number;
  freshWorker?: boolean;
}): Promise<InternalBenchmarkResult> {
  const timeoutMs =
    typeof params.timeoutMs === "number" &&
    Number.isFinite(params.timeoutMs) &&
    params.timeoutMs > 0
      ? params.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  if (!isBrowserWorkerSupported()) {
    return {
      points: params.scaleGrid.map((n) => ({
        n,
        time_ms: null,
        status: "ERROR",
        error: "Browser Web Worker sandbox is only available in the client runtime.",
      })),
      inputSummaries: {},
    };
  }

  const handle = handles[params.language];
  if (params.freshWorker) {
    handle.terminate();
  }

  const results: BenchPoint[] = [];
  const inputSummaries: Record<number, string> = {};
  let firstTleN: number | null = null;

  for (const rawN of [...new Set(params.scaleGrid)].sort((a, b) => a - b)) {
    const n = Math.max(1, Math.floor(rawN));

    // Mark larger unmeasured scales as SKIPPED (never fabricate TLE for skipped points)
    if (firstTleN !== null && n >= firstTleN) {
      results.push({
        n,
        time_ms: null,
        status: "SKIPPED",
        error: `Skipped after TLE at N=${firstTleN}`,
      });
      continue;
    }

    const pointSeed = derivePointSeed(params.seed, n);

    try {
      const response = await handle.runExclusive(
        (id) => ({
          id,
          type: "benchmark",
          code: params.code,
          fnName: params.fnName,
          generatorCode: params.generatorCode,
          n,
          seed: pointSeed,
        }),
        timeoutMs
      );

      if (response.type !== "benchmark_result") {
        results.push({
          n,
          time_ms: null,
          status: "ERROR",
          error: "Unexpected worker response during benchmark.",
        });
        continue;
      }

      if (response.inputSummary) {
        inputSummaries[n] = response.inputSummary;
      }

      if (
        response.ok &&
        typeof response.time_ms === "number" &&
        Number.isFinite(response.time_ms) && response.time_ms >= 0 && response.inputHash && response.outputHash
      ) {
        results.push({
          n,
          time_ms: response.time_ms,
          inputHash: response.inputHash,
          outputHash: response.outputHash,
          status: "OK",
        });
      } else {
        results.push({
          n,
          time_ms: null,
          status: "ERROR",
          error: response.error ?? "Benchmark execution failed.",
        });
      }
    } catch (err) {
      if (err instanceof SandboxWorkerError) {
        if (err.kind === "TLE") {
          firstTleN = firstTleN === null ? n : Math.min(firstTleN, n);
          results.push({
            n,
            time_ms: null,
            status: "TLE",
            error: `Exceeded ${timeoutMs}ms timeout`,
          });
          continue;
        }
        if (err.kind === "TERMINATED") throw err;
        results.push({
          n,
          time_ms: null,
          status: "ERROR",
          error: err.message,
        });
      } else {
        throw err;
      }
    }
  }

  return { points: results, inputSummaries };
}

export async function runBenchmarkInSandbox(params: {
  language: SupportedLanguage;
  code: string;
  fnName: string;
  generatorCode: string;
  scaleGrid: number[];
  timeoutMs?: number;
  seed?: number;
  freshWorker?: boolean;
}): Promise<BenchPoint[]> {
  const { points } = await runBenchmarkInternal(params);
  return points;
}

/**
 * Benchmarks `beforeCode` and `afterCode` against identical deterministic seeded
 * inputs at every scale N (surviving TLE worker restarts with the same per-N seed),
 * isolating worker state between before and after runs.
 */
export async function runPairedBenchmarkInSandbox(params: {
  language: SupportedLanguage;
  beforeCode: string;
  afterCode: string;
  fnName: string;
  generatorCode: string;
  scaleGrid: number[];
  timeoutMs?: number;
  seed?: number;
}): Promise<{
  beforePoints: BenchPoint[];
  afterPoints: BenchPoint[];
  inputSummaries: Record<number, string>;
}> {
  const sharedSeed =
    typeof params.seed === "number" && Number.isFinite(params.seed)
      ? Math.trunc(params.seed)
      : (Date.now() & 0x7fffffff) || 1337;

  const before = await runBenchmarkInternal({
    language: params.language,
    code: params.beforeCode,
    fnName: params.fnName,
    generatorCode: params.generatorCode,
    scaleGrid: params.scaleGrid,
    timeoutMs: params.timeoutMs,
    seed: sharedSeed,
    freshWorker: true,
  });

  const after = await runBenchmarkInternal({
    language: params.language,
    code: params.afterCode,
    fnName: params.fnName,
    generatorCode: params.generatorCode,
    scaleGrid: params.scaleGrid,
    timeoutMs: params.timeoutMs,
    seed: sharedSeed,
    freshWorker: true,
  });

  return {
    beforePoints: before.points,
    afterPoints: after.points,
    inputSummaries: { ...before.inputSummaries, ...after.inputSummaries },
  };
}

export async function verifyEquivalenceInSandbox(params: {
  language: SupportedLanguage;
  originalCode: string;
  optimizedCode: string;
  fnName: string;
  edgeCasesJson: string;
  randomGenCode: string;
  redGenCode: string;
  timeoutMs?: number;
}): Promise<EquivalenceReport> {
  const baseTimeout =
    typeof params.timeoutMs === "number" &&
    Number.isFinite(params.timeoutMs) &&
    params.timeoutMs > 0
      ? params.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  // Allow headroom across all 3 oracle layers while still enforcing hard worker termination
  const equivTimeoutMs = Math.max(baseTimeout * 4, 6000);

  if (!isBrowserWorkerSupported()) {
    return {
      passed: false,
      totalCases: 0,
      passedCases: 0,
      firstCounterexample: {
        layer: "edge",
        inputSummary: "Browser environment check",
        expectedSummary: "Dedicated Web Worker runtime",
        actualSummary: "Unavailable (SSR/Node)",
        error: "Browser Web Worker sandbox is only available in the client runtime.",
      },
    };
  }

  const handle = handles[params.language];
  handle.terminate();

  try {
    const response = await handle.runExclusive(
      (id) => ({
        id,
        type: "equivalence",
        originalCode: params.originalCode,
        optimizedCode: params.optimizedCode,
        fnName: params.fnName,
        edgeCasesJson: params.edgeCasesJson,
        randomGenCode: params.randomGenCode,
        redGenCode: params.redGenCode,
      }),
      equivTimeoutMs
    );

    if (response.type !== "equivalence_result") {
      return {
        passed: false,
        totalCases: 0,
        passedCases: 0,
        firstCounterexample: {
          layer: "edge",
          inputSummary: "Worker IPC",
          expectedSummary: "EquivalenceReport",
          actualSummary: response.type,
          error: "Unexpected worker response during equivalence verification.",
        },
      };
    }

    return response.report;
  } catch (err) {
    if (!(err instanceof SandboxWorkerError) || err.kind === "TERMINATED") throw err;
    const errorMsg = err instanceof Error ? err.message : String(err);
    const isTle = err instanceof SandboxWorkerError && err.kind === "TLE";
    return {
      passed: false,
      totalCases: 0,
      passedCases: 0,
      firstCounterexample: {
        layer: "red_scaled",
        inputSummary: isTle ? "Equivalence suite timeout" : "Sandbox execution",
        expectedSummary: "Completed within timeout",
        actualSummary: isTle ? "TLE (Worker Terminated)" : "Runtime Error",
        error: errorMsg,
      },
    };
  }
}
