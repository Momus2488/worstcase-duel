# WorstCaseDuel system architecture

WorstCaseDuel is an adversarial optimization workbench for algorithmic complexity. A Red Team model (DeepSeek) writes parameterized worst-case input generators to expose latency blowups in target code, a Blue Team model (Gemini) refactors the underlying data structure or algorithm, and an isolated execution checker decides each round by timing both versions across input sizes and comparing their outputs on selected inputs.

## System overview

The repository contains an interactive browser workbench (`web/`) and an offline Python ablation harness (`benchmarks/`). Both implementations follow the same regression formulas and the frozen schema in `contracts/benchmark-schema.json` (version `1.0.0`).

```mermaid
flowchart TD
    UI["Arena UI (Next.js 15 / React 19)"]
    RedAPI["POST /api/red-team (DeepSeek)"]
    BlueAPI["POST /api/blue-team (Gemini)"]
    Worker["Browser Sandbox Worker (JS / Pyodide WASM)"]
    Checker["Execution Checker (Log-Log Fit + 3-Layer Diff)"]
    Bench["Offline Harness (benchmarks/run_duel_bench.py)"]
    Contract["contracts/benchmark-schema.json (v1.0.0)"]
    BenchUI["/benchmark Telemetry Page"]

    UI -->|"target code + scale grid"| RedAPI
    RedAPI -->|"generate_worst_case(n)"| Worker
    Worker -->|"T(N) timings / TLE / SKIPPED"| Checker
    Checker -->|"beforePoints + alpha"| BlueAPI
    BlueAPI -->|"optimizedCode"| Worker
    Worker -->|"3-layer diff + afterPoints"| Checker
    Checker -->|"first mismatch summary (max 1 retry)"| BlueAPI
    Checker -->|"round verdict + raw points"| UI

    Bench -->|"writes summary.json"| Contract
    Contract -->|"consumed by"| BenchUI
```

In the web application, the Next.js server proxies stateless LLM API calls (`/api/red-team` and `/api/blue-team`). User code and generated code run inside browser Web Workers on the visitor's machine instead of on the Next.js server.

## Zero-instrumentation browser worker execution

Traditional complexity fuzzers rely on compiler passes or binary instrumentation to count instructions or branch edges. WorstCaseDuel runs unmodified Python and JavaScript source code directly and records wall-clock latency across increasing input scales `N`.

### Worker runtimes

The client controller (`web/src/lib/sandbox-client.ts`) manages two worker scripts behind a browser guard (`typeof window !== "undefined"`):

1. JavaScript sandbox (`web/src/workers/js-sandbox.worker.ts`): runs user and generated functions inside a dedicated browser Web Worker thread with network and worker globals shadowed.
2. Python sandbox (`web/src/workers/py-sandbox.worker.ts`): loads Pyodide (`v0.27.5`) from the jsDelivr CDN inside a dedicated Web Worker so CPython bytecode runs in WebAssembly off the browser main thread.

### Hard TLE cutoff, skipped points, and state cleanup

Adversarial inputs are meant to make slow code stall. Running them on the main UI thread would freeze the tab, and cooperative cancellation cannot stop a synchronous infinite loop.

Every scale point `N` in `scaleGrid` runs under an explicit wall-clock timer (default `timeoutMs = 1500` in the browser; `2.0s` in the offline harness using `python -I -c` subprocesses):

- If a scale point completes within the budget, the worker records `{ n, time_ms, status: "OK" }`.
- If the timer expires first, the host calls `worker.terminate()` to kill the stalled thread immediately.
- Only that timed-out scale point is recorded as `{ n, time_ms: null, status: "TLE" }`. All larger unmeasured scales in the grid are recorded as `{ n, time_ms: null, status: "SKIPPED" }` so unmeasured points are never confused with observed timeouts.
- The dead worker handle is cleared and respawned cleanly on the next run. Between live duels, `terminateAllSandboxes()` tears down workers so module-level state (such as Python `random` state) does not leak across duels.

Security boundary note: a timeout stops a stalled worker thread, but browser workers share the application origin and do not provide full OS permission isolation. Production execution of untrusted Python should run in a disposable environment with restricted permissions and no access to application credentials.

### Input mutation isolation and paired inputs

Algorithmic code often mutates inputs in place (sorting an array, popping elements from a list, or modifying a dictionary). If the original function mutates an argument before the candidate patch runs, output comparison produces false passes or false failures.

Before invoking either implementation on any test case, the sandbox copies the argument payload twice (`deepClone` in `web/src/lib/sandbox-logic.ts` for JS; `copy.deepcopy` in Python). For timing comparisons, paired runs reuse the same generated input per scale `N` (with independent deep copies for the original and candidate functions) so randomized generators do not test the two versions on different inputs.

## Three-layer differential equivalence check

Before timing a Blue Team patch across the full `scaleGrid`, the checker runs `verifyEquivalenceInSandbox` across three input layers:

| Layer | Source | Browser test count and scale | Offline Python test count and scale |
| :--- | :--- | :--- | :--- |
| `edge` | `edgeCasesJson` (array of argument arrays) | All preset edge cases | All preset `edge_cases` |
| `random` | `randomGenCode` (`generate_random(n)` / `generateRandom(n)`) | 8 small random inputs (`n` in `[6, 12, 20]`) | 10 small random inputs (`n` in `[5, 15, 30]`) |
| `red_scaled` | Red Team `generatorCode` (`generate_worst_case(n)` / `generateWorstCase(n)`) | 3 scaled-down inputs per generator (`n` in `[10, 20, 35]`) | 3 scaled-down inputs per generator (`n` in `[10, 25, 50]`) |

Because browser and offline layers use different sample counts and sizes, pass rates from browser sessions and offline runs are not directly interchangeable.

### Strict comparison rules and counterexample feedback

Outputs are compared in `web/src/lib/sandbox-logic.ts` (JS) and `web/src/workers/py-sandbox.worker.ts` (Python) with strict numeric semantics:

- Non-finite values (`NaN`, `Infinity`, `-Infinity`) are rejected immediately.
- In Python, `bool` and `int` values are compared strictly by exact type and integer equality without converting arbitrary-precision integers to floats.
- In JavaScript, safe integers (`Number.isInteger`) require exact equality (`a === b`).
- The `1e-6` absolute tolerance applies only to finite floating-point comparisons, preventing adjacent integers such as `1000000` and `1000001` from passing as equal.
- Plain objects and dictionaries compare by key set and recursive value equality regardless of key insertion order.

On the first mismatch or runtime exception, the checker halts and records `firstCounterexample` containing the failing layer, a truncated input summary, expected and actual output summaries, and any error message. The duel runner sends this summary back to `/api/blue-team` for at most one automatic repair retry. If the repaired patch still fails, the round ends with `status: "equivalence_failed"` and the patch is discarded.

## Log-log empirical complexity math

Single-point timings depend on CPU speed, browser JIT state, and WebAssembly warm-up. `web/src/lib/complexity.ts` (and `benchmarks/sandbox_runner.py`) estimates empirical scaling by fitting a power law $T(N) \approx c \cdot N^{\alpha}$ across measured sizes and always reporting the fitted slope together with the raw measurement points.

### Noise filtering and least-squares fit

1. Keep only points with `status === "OK"` and `time_ms !== null && time_ms > 0.05`. Filtering out sub-`0.05ms` timings drops timer-quantization noise near zero.
2. Skip the fit if fewer than two distinct input sizes `N` survive filtering, returning `alpha: null` and `r2: null` with no `NaN` or `Infinity` outputs. A flat timing curve across distinct sizes still has a well-defined slope near zero.
3. Transform valid points to $x_i = \ln(N_i)$ and $y_i = \ln(T_i)$ and fit ordinary least squares:

$$\hat{\alpha} = \frac{\sum_{i=1}^{k} (x_i - \bar{x})(y_i - \bar{y})}{\sum_{i=1}^{k} (x_i - \bar{x})^2}, \qquad b = \bar{y} - \hat{\alpha}\bar{x}$$

4. Compute $R^2 = 1 - \frac{\mathrm{SS}_{\mathrm{res}}}{\mathrm{SS}_{\mathrm{tot}}}$ (returning `1` or `null` safely when $\mathrm{SS}_{\mathrm{tot}} = 0$).

### Classification, speedup bounds, and verdict gating

- If all `OK` points fall below the `0.05ms` noise floor, `fitEmpiricalExponent` labels `estimatedClass` as `Below noise floor (<0.05ms)` instead of reporting `O(1) / O(log n)`.
- `computeSpeedup(beforePoints, afterPoints)` never uses `SKIPPED` points and never divides by a sub-`0.05ms` denominator. If the denominator at the largest common scale is below `0.05ms` (or no valid pair exists), it returns `null`. If `before` hit an actual `TLE` at a scale `n` where `after` is `OK` with `time_ms >= 0.05`, speedup is reported as a conservative lower bound using the timeout budget.
- Round verdicts (`web/src/lib/duel-runner.ts`) never mark a round `blue_won` if any point in `afterPoints` has `status === "ERROR"` or `"TLE"`, or if `afterPoints` failed to produce an `OK` measurement at the first scale where `beforePoints` hit an actual `TLE`. Failing or regressed patches are never carried forward as `currentCode` into the next round.

## Heterogeneous Red-Blue protocol and API guardrails

The workbench assigns input generation to DeepSeek and refactoring to Gemini, while keeping all timing and equivalence decisions outside both models.

### Round lifecycle

```mermaid
sequenceDiagram
    participant Runner as Duel Runner (Browser)
    participant Red as /api/red-team (DeepSeek)
    participant Checker as Worker Execution Checker
    participant Blue as /api/blue-team (Gemini)

    Runner->>Red: source code + fnName + scaleGrid (+ prior round summary)
    Red-->>Runner: vulnerability hypothesis + generate_worst_case(n)
    Runner->>Checker: time original code on Red generator across scaleGrid
    Checker-->>Runner: beforePoints + (alpha, R^2, TLE/SKIPPED)
    Runner->>Blue: original/current code + Red generator + measured curve
    Blue-->>Runner: optimizedCode + dataStructureUsed + rationale
    Runner->>Checker: 3-layer equivalence check (edge + random + red_scaled)
    alt Equivalence failed (first attempt)
        Checker-->>Runner: first mismatch summary
        Runner->>Blue: repair request with mismatch summary
        Blue-->>Runner: patched optimizedCode
        Runner->>Checker: re-run 3-layer equivalence check
    end
    Runner->>Checker: time verified patch on same Red inputs across scaleGrid
    Checker-->>Runner: afterPoints + (alpha, R^2) + speedup + verdict
```

Each live duel runs 1 to 2 rounds. In Round 2, the Red Team inspects the accepted patch from Round 1 and attempts to generate a new worst-case input shape against it.

### API boundaries and abuse controls

- Body size cap before parsing: both `POST /api/red-team` and `POST /api/blue-team` read the raw request stream with a hard `64 KB` limit and return HTTP `413` before calling `JSON.parse`, without trusting `Content-Length` alone.
- Request and response validation: request payloads are validated with Zod (`web/src/lib/prompts.ts`, `12,000`-character code cap). Upstream DeepSeek and Gemini outer JSON envelopes are validated with Zod before reading content fields (`extractGeminiText` ignores `part.thought === true` parts so reasoning traces never pollute JSON extraction), descriptive prose fields are safely clamped via `clampedText` so verbose explanations do not trigger 502 errors, and upstream failures return fixed `502` error messages instead of leaking raw provider bodies.
- Credential and shared-quota controls: `/api/red-team` reads `x-deepseek-key` or `DEEPSEEK_API_KEY`; `/api/blue-team` reads `x-gemini-key` or `GEMINI_API_KEY` and sends Gemini credentials via the `x-goog-api-key` header (never in query URLs). When using shared server keys (no BYOK header), both routes pin the server-configured default model (`deepseek-chat` and `gemini-3.5-flash`), enforce output-token caps (`2500` on Red, `4096` on Blue with `thinkingConfig: { thinkingBudget: 512 }` for thinking-capable Gemini models so JSON responses are not truncated by thinking tokens), and apply an in-memory per-IP sliding-window rate limiter (`web/src/lib/rate-limit.ts`, default `20` req/hr). Multi-instance deployments require replacing the in-memory limiter with a shared atomic counter behind a trusted proxy.

## Offline ablation contract

`benchmarks/run_duel_bench.py` runs three workflows on the 12-problem `WorstCaseBench-12` Python suite (6 categories, 2 tasks per category): `baseline_static`, `baseline_random_fuzz`, and `worstcase_duel`. In the final evaluation step, all three outputs are timed on the same generated worst-case inputs per task and exported to `benchmarks/results/summary.json` conforming to `contracts/benchmark-schema.json` (v1.0.0). When a benchmark run triggers zero baseline TLEs, `tle_resolution_rate` is `null` and renders as `N/A` on `/benchmark` instead of `0%` or `100%`.
