# Technical highlights and reviewer Q&A

This document answers the sharpest systems and evaluation questions about WorstCaseDuel, including comparisons to prior work, live `WorstCaseBench-12` results, and remaining experimental controls.

Historical pilot (single trial, unequal model budgets, evaluation generators visible to Duel): `benchmarks/results/summary.json` (`schema_version: "1.0.0"`, `is_dry_run: false`, `generated_at: 2026-12-19T02:54:01.881033+08:00`, Red Team `deepseek-chat` vs Blue Team `gemini-3.5-flash`, 12 Python tasks across 6 categories).

- `baseline_static`: `11/12` (`91.7%`) pass, median speedup `116.60x`, mean $\hat{\alpha}$ `2.06 -> 1.16`, TLE resolution `100%` (`1/1`).
- `baseline_random_fuzz`: `9/12` (`75.0%`) pass, median speedup `82.07x`, mean $\hat{\alpha}$ `2.06 -> 1.23`, TLE resolution `100%` (`1/1`).
- `worstcase_duel`: `10/12` (`83.3%`) pass, Red hack success `11/12` (`91.7%`), median speedup `155.56x`, mean $\hat{\alpha}$ `2.06 -> 1.25`, TLE resolution `100%` (`1/1`).
The historical medians use 10, 8 and 9 timings respectively. On the seven tasks with all three timings, the same methods reached 80.93×, 90.48× and 155.56×. Duel beat Static on four of seven. Post-patch mean slopes have denominators of 11, 8 and 7. The original mean uses all twelve tasks.

## 1. Can you isolate the benefit of the Red model?

The original run cannot isolate that effect. Duel had multiple attempts and saw its evaluation generators. The current CLI offers `--match-calls` to allocate extra calls to the two controls. It records attempts, provider token counts when available and the method order. This option has been tested with fixtures. Matching calls does not match cost. A stronger experiment would reserve unseen timing families and randomize order across repeated trials.

## 2. Which part would I lose if I replaced your generator with SAFuzz or SlowFuzz?

SlowFuzz ([arXiv:1708.08437](https://arxiv.org/abs/1708.08437), CCS 2017) uses resource-usage feedback from instrumented execution to guide evolutionary search over input bytes. SAFuzz ([arXiv:2602.11209](https://arxiv.org/abs/2602.11209)) combines semantic guidance, problem-specific oracles, and adaptive resource allocation for algorithmic stress testing. CodeHacker and similar hack generators likewise target offensive stress-input discovery.

WorstCaseDuel's Red generator describes a parameterized family of inputs (`generate_worst_case(n)`) directly from source code, achieving `11/12` (`91.7%`) Red hack success (original `TLE` or $\hat{\alpha} \ge 1.5$) on `WorstCaseBench-12` (the only miss was `p08_unique`, where the 8-character domain bounded the original function's empirical exponent to `1.003`). I have not benchmarked its discovery rate or search cost against SAFuzz, SlowFuzz, or PerfFuzz on the same tasks, so I make no claim that it finds worse inputs faster or cheaper.

What WorstCaseDuel wires together on top of input generation is the closed repair loop: turning a parameterized generator into a multi-scale timing curve, handing the curve and generator to a refactoring agent, running a three-layer output check with a mismatch summary for one retry, and re-timing the verified patch on the same generated inputs. Swapping the generator module for SAFuzz or another stress-input producer would keep that repair-and-verification loop intact, provided the producer can scale inputs cleanly across multiple `N` values.

## 3. Which result worries you most?

The autocomplete workload used identical words. The patch first aggregates duplicates, then counts prefixes. It achieved 467.77× on this workload. The archived generator and patch are in `benchmarks/results/presets_export.json`. An input with many distinct long words may favor a trie. I would vary word length and repetition independently before choosing a production implementation.

## 4. What can distort the slope?

For `p02_logs`, the second generator built N strings with an N-character prefix. Work linear in total characters could look quadratic in records. The new harness limits individual log strings to 64 characters and DAGs to eight edges per vertex on average. These changes affect future runs only.

In the pilot, Duel tasks p07, p08 and p09 each had four of five timings below the 0.05 ms floor. Their slopes are missing. The p01 and p04 Duel slopes each use just two points. A perfect fit through two points offers little evidence about asymptotic behavior.

## 5. What if the patch fails only at large N?

For the browser, random sizes are 6, 7, 9, 12, 13, 17, 20 and 127. Adversarial checks use 10, 35 and 131. Both implementations receive independent copies. Every completed timing pair also needs matching fingerprints of inputs, outputs and post-call arguments. Full-size fingerprints are exact and can reject harmless floating-point differences. A reference timeout leaves the output at that scale unknown.

The offline checker adds two private sizes, 127 and 257, to final correctness checks. The generator family can overlap with an attack. Neither finite testing nor matching hashes proves general equivalence.

## 6. What failed in the live run?

The archived diagnostics show JSON decoding errors for Static on p06, Random on p01, p05 and p10, and Duel on both rounds of p05 and p10. They do not identify the cause of truncation or establish that every generated candidate was valid. The only original timeout was p12 at N=640. All three replacements completed N=1280.

## 7. Can I run arbitrary untrusted code?

Use a disposable, restricted environment. Worker termination limits elapsed time. It cannot guarantee a memory ceiling or protect against all behaviors of code sharing a runtime with its checker. The offline runner uses isolated subprocesses and a Linux address-space limit. The application server forwards model requests and does not run submitted algorithms.
