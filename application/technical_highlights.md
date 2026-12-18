# Technical highlights and reviewer Q&A

This document answers the sharpest systems and evaluation questions about WorstCaseDuel, including comparisons to prior work, live `WorstCaseBench-12` results, and remaining experimental controls.

Live benchmark snapshot: `benchmarks/results/summary.json` (`schema_version: "1.0.0"`, `is_dry_run: false`, `generated_at: 2026-12-19T02:54:01+08:00`, Red Team `deepseek-chat` vs Blue Team `gemini-3.5-flash`, 12 Python tasks across 6 categories).

- `baseline_static`: `11/12` (`91.7%`) pass, median speedup `116.60x`, mean $\hat{\alpha}$ `2.06 -> 1.16`, TLE resolution `100%` (`1/1`).
- `baseline_random_fuzz`: `9/12` (`75.0%`) pass, median speedup `82.07x`, mean $\hat{\alpha}$ `2.06 -> 1.23`, TLE resolution `100%` (`1/1`).
- `worstcase_duel`: `10/12` (`83.3%`) pass, Red hack success `11/12` (`91.7%`), median speedup `155.56x` (+33.4% vs Static, +89.6% vs Random Fuzz), mean $\hat{\alpha}$ `2.06 -> 1.25`, TLE resolution `100%` (`1/1`).
- Browser Live Duel E2E check (`queue_dedup_shift`, JS Web Worker): Round 1 reached `38.1x` speedup (`alpha: 1.88 -> 0.87`, `16/16` equivalence cases passed).

## 1. If I give Gemini the same number of calls without a red team, what do you still gain?

On the current 12-problem live run, `worstcase_duel` achieved a higher median speedup (`155.56x`) than single-shot `baseline_static` (`116.60x`) and `baseline_random_fuzz` (`82.07x`), with clear wins on tasks like `Autocomplete Counts` (`467.77x` vs `80.93x` / `73.65x`), `Sliding Window Duplicate Check` (`224.16x` vs `148.14x` / FAIL), `Point Adds and Inclusive Prefix Queries` (`102.65x` vs FAIL / `37.58x`), and `Streaming Tenth Largest` (`155.56x` vs `85.06x` / `125.20x`).

However, I still cannot claim an isolated gain from the Red Team alone. The current 3-way run compares complete workflows (`baseline_static` single call vs 2-round `worstcase_duel` with retry) without matching total API calls, token budget, or dollar cost. To separate the effect of adversarial input generation from extra sampling budget, future experiments must add:

- An equal-budget no-Red-Team control: give `gemini-3.5-flash` the same number of calls, token budget, and cost ceiling using only static or random-input feedback.
- Same-model controls (`deepseek-chat` vs `deepseek-chat`, and `gemini-3.5-flash` vs `gemini-3.5-flash`) alongside the heterogeneous pairing.
- Per-problem paired tables reporting exact API call counts, token cost, equivalence failures, parser/runtime errors, and speedups side by side.

## 2. Which part would I lose if I replaced your generator with SAFuzz or SlowFuzz?

SlowFuzz ([arXiv:1708.08437](https://arxiv.org/abs/1708.08437), CCS 2017) uses resource-usage feedback from instrumented execution to guide evolutionary search over input bytes. SAFuzz ([arXiv:2602.11209](https://arxiv.org/abs/2602.11209)) combines semantic guidance, problem-specific oracles, and adaptive resource allocation for algorithmic stress testing. CodeHacker and similar hack generators likewise target offensive stress-input discovery.

WorstCaseDuel's Red generator describes a parameterized family of inputs (`generate_worst_case(n)`) directly from source code, achieving `11/12` (`91.7%`) Red hack success (original `TLE` or $\hat{\alpha} \ge 1.5$) on `WorstCaseBench-12` (the only miss was `p08_unique`, where the 8-character domain bounded the original function's empirical exponent to `1.003`). I have not benchmarked its discovery rate or search cost against SAFuzz, SlowFuzz, or PerfFuzz on the same tasks, so I make no claim that it finds worse inputs faster or cheaper.

What WorstCaseDuel wires together on top of input generation is the closed repair loop: turning a parameterized generator into a multi-scale timing curve, handing the curve and generator to a refactoring agent, running a three-layer output check with a mismatch summary for one retry, and re-timing the verified patch on the same generated inputs. Swapping the generator module for SAFuzz or another stress-input producer would keep that repair-and-verification loop intact, provided the producer can scale inputs cleanly across multiple `N` values.

## 3. Your optimizer saw the generator. What happens on next month's traffic?

This is a real overfitting risk, and the live benchmark already shows an example of specialization. On `Autocomplete Counts` (`p07_trie`), the Red Team generated identical repeated words (`'aaaaaa'`), and the Blue Team replaced a standard trie (`80.93x` Static / `73.65x` Random) with duplicate-word aggregation plus a prefix frequency map (`467.77x`). That optimization is semantically equivalent on all inputs, yet its largest constant-factor advantage appears when duplicate words are common. Similarly, on `Half-width Sliding Maximum` (`p03_max`), `worstcase_duel` switched to block decomposition (`52.06x`), which ran slightly slower than the simpler monotonic deque (`67.44x` Static / `65.42x` Random).

WorstCaseDuel partially mitigates overfitting by running Round 2 attacks against the patched code and mixing preset edge cases and random inputs into the equivalence check, but that does not prove generalization to unseen production workloads. Proper generalization testing requires held-out generator families separated by input shape:

- Vary duplicate ratios, query interval lengths, prefix overlap depth, and update-to-query ratios on generators never shown to the Blue Team.
- Report three metrics separately: regression on ordinary/random traffic, worst-case tail latency on held-out adversarial shapes, and cross-distribution failure rates.

## 4. How stable is the slope when you drop the largest point or censor a timeout?

Single-run wall-clock timing with warm-up and noise filtering is not a confidence interval. The live `WorstCaseBench-12` data shows two concrete sensitivity effects directly:

- Sub-floor censoring: three fast `worstcase_duel` patches (`p07_trie`, `p08_unique`, `p09_top`) finished below `0.05ms` on 4 of 5 scales, leaving fewer than two valid points above the floor (`alpha: null`). Because those three fast linear patches were excluded from the average, `worstcase_duel`'s mean post-patch $\hat{\alpha}$ (`1.25`, averaged over 7 tasks including dense-DAG `p12_dag` at `2.08` and long-prefix hashing `p02_logs` at `1.94`) looks higher than `baseline_static` (`1.16`) even though its median speedup is higher (`155.56x` vs `116.60x`).
- Timeout censoring: on `p12_dag`, the unoptimized code hit a `2.0s` `TLE` at `n = 640` (`alpha = 3.08`). Because `max_n_ms` is `null` for the original function, all three methods record `speedup: null` (`N/A`) instead of fabricating a speedup from the timeout budget, while receiving credit under `tle_resolution_rate = 100%` (`1/1`, completing `n = 1280` in `4.77ms` to `5.16ms`).

Current code guards in `web/src/lib/complexity.ts` drop points `<= 0.05ms`, skip the fit when fewer than two distinct input sizes survive filtering (labeling sub-floor runs `Below noise floor (<0.05ms)` instead of `O(1) / O(log n)`), mark post-TLE unmeasured scales as `SKIPPED`, and display fitted slopes alongside raw points. For rigorous future offline reporting, I plan to run multiple independent trials with randomized method order and report leave-largest-point-out slope sensitivity ($\hat{\alpha}_{\text{all}}$ vs $\hat{\alpha}_{-\max N}$).

## 5. Can a faster patch pass small tests and fail only at large N?

Yes. The browser checker runs preset edge cases, 8 small random inputs (`n` in `[6, 12, 20]`), and 3 scaled-down Red inputs per generator (`n` in `[10, 20, 35]`). The offline harness runs preset edge cases, 10 random inputs (`n` in `[5, 15, 30]`), and 3 scaled-down Red inputs per generator (`n` in `[10, 25, 50]`).

A concrete negative control illustrates the blind spot: suppose a Blue patch uses a fast path for `n <= 100` (falling back to the original logic) and switches to a buggy block-decomposition or recursion-heavy path only when `n > 100`. That patch passes 100% of the small equivalence checks, yet fails silently or throws `RecursionError` at `n = 2000`.

Two safeguards already apply, plus two planned extensions:

- Implemented: `web/src/lib/duel-runner.ts` rejects any patch that throws `ERROR` or hits `TLE` on large-scale timing runs (never counting it as `blue_won` and never carrying it into Round 2), and `sandbox-logic.ts` / `py-sandbox.worker.ts` enforce strict integer/boolean equality and reject `NaN`/`Infinity`.
- Planned for large `N`: add sampled large-scale output spot-checks (when original execution finishes within budget at a medium-large `N`) and cheap output invariants (output length, monotonicity, or checksum conservation), and publish per-category failure counts (equivalence failures, parser errors, runtime errors, TLEs, missing measurements) alongside medians so medians never hide failures.

## 6. How does WorstCaseDuel differ from PIE and FasterPy?

PIE (Performance-Improving Edits) and FasterPy study LLM code optimization mostly against fixed public test suites or historical competitive-programming submission pairs. Fixed suites often skew toward average-case or uniform inputs, where constant-factor edits can look fast while a worst-case path remains quadratic.

WorstCaseDuel pairs optimization with an explicit worst-case generator and reuses the same generated worst-case inputs across `baseline_static`, `baseline_random_fuzz`, and `worstcase_duel` during offline evaluation. As noted in Question 1, equal-budget and same-model controls are still needed before attributing the `155.56x` vs `116.60x` median speedup gap purely to adversarial generation.

## 7. What caused the live benchmark failures, and how are failures tracked?

In the live 12-problem run, every failure across all three methods came from upstream `JSONDecodeError` in the offline harness, not from semantic equivalence failures on parsed code:

- `worstcase_duel`: `10/12` (`83.3%`) passed; `p05_zero` and `p10_rooms` failed due to `JSONDecodeError` on both Blue rounds, while `10/10` parsed patches passed three-layer equivalence.
- `baseline_static`: `11/12` (`91.7%`) passed; `p06_bit` failed due to `JSONDecodeError`.
- `baseline_random_fuzz`: `9/12` (`75.0%`) passed; `p01_sliding_dup`, `p05_zero`, and `p10_rooms` failed due to `JSONDecodeError`.

A related failure surfaced during live browser E2E testing on `POST /api/blue-team`: `gemini-3.5-flash` spent over `1600` thinking tokens inside a `2500` shared output-token limit and truncated JSON mid-object. Fixing that in the web API (`SHARED_BLUE_MAX_OUTPUT_TOKENS = 4096`, `thinkingConfig: { thinkingBudget: 512 }`, filtering `part.thought === true`, and clamping descriptive text fields) resolved web truncation; porting the same thinking-budget and response-parsing hardening to the offline Python harness is an immediate engineering follow-up.

For reporting: `benchmarks/results/summary.json` records per-problem and aggregate pass flags, fitted slopes, speedups, and nullable `tle_resolution_rate`, while `benchmarks/results/summary.md` carries the per-task diagnostics (`JSONDecodeError` breakdown). Both files must be published together so readers see exact failure causes alongside aggregate metrics.

Security note on execution: a timeout stops a stalled browser worker thread (`worker.terminate()`), and offline runs use isolated `python -I` subprocesses. Worker timeouts do not provide full OS permission isolation, so untrusted Python in production should run in a disposable environment with restricted permissions and no access to application credentials.
