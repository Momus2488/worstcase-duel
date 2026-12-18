# WorstCaseDuel project summaries

- [Animated Demo](https://worstcase-duel.onrender.com/demo) — no keys or model calls required.
- [Interactive Arena](https://worstcase-duel.onrender.com)
- **Benchmark Dashboard**: https://worstcase-duel.onrender.com/benchmark
- **GitHub Repository**: https://github.com/Momus2488/worstcase-duel
- **Live Evaluation Source**: `benchmarks/results/summary.json` (`is_dry_run: false`, `2026-12-19T02:54:01.881033+08:00`, `deepseek-chat` Red Team vs `gemini-3.5-flash` Blue Team on `WorstCaseBench-12`).

## 100-word summary

WorstCaseDuel tests whether an AI rewrite actually fixes slow code. One model designs stressful inputs. Another proposes a faster implementation. Browser workers check results and measure both versions at increasing sizes. In a 12-task Python pilot, Duel passed 10 tasks and static prompting passed 11. Among seven tasks with timings for all three workflows, median speedups were 155.56× for Duel, 80.93× for static prompting and 90.48× for random profiling. This single trial used unequal budgets. Duel saw the evaluation generators. The current checker also compares outputs on completed large inputs.

## 250-word summary

Replacing a list with a deque makes removing the first element cheaper. It does nothing for the membership scan inside the same loop. I built WorstCaseDuel so I could see that difference in a timing curve.

DeepSeek writes a workload generator for a Python or JavaScript function. Gemini receives the generator and measurements, then proposes a rewrite. The browser runs both implementations in Web Workers. Visitors can replay six examples without credentials or measure the examples on their own machines.

In a single-trial pilot with unequal model budgets on 12 Python problems, the adversarial workflow passed 10 tasks, static prompting passed 11 and random profiling passed nine. On the seven tasks where every method had a comparable timing, Duel beat static prompting on four. Median speedups on those seven were 155.56× for Duel, 80.93× for static prompting and 90.48× for random profiling.

Two limitations shaped my next changes. The optimizer saw the generators used for timing, and the original checker could miss answers that changed only at larger sizes. The new harness adds separate correctness cases and compares outputs and argument changes wherever the original completes. An optional control matches model call counts. I have yet to measure these changes in another live study.

## 500-word summary

A fast answer is easy to produce if the checker never looks at it. In my first benchmark design, the checker compared answers on small inputs and timed much larger ones. A patch could pass every example and return the wrong result as soon as the input grew past a threshold.

WorstCaseDuel explores how to evaluate AI-generated performance improvements. A Red model reads a function and proposes a family of inputs. A Blue model sees the workload and timing curve and tries to change the algorithm. In the browser, JavaScript runs in a Web Worker and Python runs through Pyodide. I can inspect the proposed patch, repeat a saved example without keys or supply my own function and test generator.

I ran a separate single-trial Python pilot on 12 tasks across six categories. Model budgets differed, and Duel saw the evaluation generators. Static prompting passed 11 tasks, random profiling passed nine and Duel passed 10. The logs record JSON decoding failures for both Duel misses. One original program timed out, so its three successful replacements have no measured speedup. The remaining speedup medians came from different subsets. I recomputed them on the seven tasks where all three workflows had timings. Duel reached 155.56×, static prompting reached 80.93× and random profiling reached 90.48×. Duel beat static prompting on four of those seven tasks.

The largest Duel ratio came from autocomplete. The workload repeated the same word many times. Counting duplicate words before indexing their prefixes helped on that input. I would need unseen workloads with varying duplicate rates to estimate how much of that gain transfers.

I also found a measurement problem in the log benchmark. Each of N strings contained a prefix of length N. Doubling the record count roughly quadrupled the number of characters. A slope near two could describe linear work per character.

The current harness bounds string widths and graph density, stores raw timing curves and supports a control with matching call counts. The checker compares structured results and post-call arguments at every completed paired size. It leaves timeouts out of speedup calculations. These changes came after the pilot. A fresh study would need repeated trials, held-out timing workloads and cost controls before I could attribute a difference to the Red model.
