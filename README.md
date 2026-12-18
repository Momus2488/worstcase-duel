# WorstCaseDuel

- **Live Demo**: https://worstcase-duel.onrender.com
- **Live 12-Problem Benchmark Telemetry**: https://worstcase-duel.onrender.com/benchmark
- **GitHub Repository**: https://github.com/Momus2488/worstcase-duel

WorstCaseDuel is an adversarial algorithmic complexity and data-structure optimization workbench. A Red Team model (DeepSeek) analyzes target code and writes a parameterized worst-case input generator. A Blue Team model (Gemini) refactors the code using better data structures or algorithms. Neither model grades the result: an isolated execution checker times both functions across input sizes, compares their outputs on selected inputs, and reports the fitted slope alongside the raw measurement points.

## Why this exists

A list membership check inside a loop, `list.pop(0)` on a growing queue, or re-sorting on every stream insert can pass every small unit test and still take quadratic time on distinct or adversarial inputs.

Asking a single LLM to inspect and rewrite its own code without execution feedback leaves two common failure modes: the model makes surface-level syntax edits that keep the asymptotic bottleneck intact, or it silently changes edge-case behavior while claiming a speedup. WorstCaseDuel puts timing curves and differential output checks in the loop before accepting any patch.

## What it does

- Zero-instrumentation browser execution: runs Python (via Pyodide `v0.27.5` WASM in a Web Worker) and JavaScript (in a dedicated Web Worker) directly in the browser with a hard `1500ms` per-scale `worker.terminate()` cutoff, explicit `TLE` vs `SKIPPED` status tracking, deterministic paired-input seeding, and worker cleanup between duels.
- Three-layer differential output check: copies arguments twice before execution so in-place mutations cannot leak across implementations, rejects `NaN`/`Infinity`, enforces exact integer and boolean equality (applying `1e-6` tolerance only to finite floats), and tests preset edge cases, small random inputs, and 3 scaled-down Red inputs per generator. On failure, a summary of the first mismatch triggers up to one automatic Blue Team repair attempt.
- Empirical complexity fitting: filters sub-`0.05ms` noise, fits $\ln T = \hat{\alpha}\ln N + b$ when at least two distinct input sizes survive filtering, labels sub-floor runs as `Below noise floor (<0.05ms)`, and never declares a patch successful if large-scale execution hits `ERROR` or `TLE`.
- Instant Replay and Live Duel modes: includes 6 curated Python and JavaScript browser replay presets (`sliding_window_dup`, `range_sum_updates`, `prefix_log_search`, `stream_top_k`, `queue_dedup_shift`, `subarray_target_sum`) that work with zero API keys, plus a Live Duel mode for custom code using server keys or Bring-Your-Own-Key (BYOK) headers. In live browser E2E verification on `queue_dedup_shift` (`deepseek-chat` vs `gemini-3.5-flash` in the JS Web Worker), Round 1 achieved a `38.1x` measured speedup (`alpha: 1.88 -> 0.87`, `16/16` equivalence cases passed).
- Offline ablation harness and `/benchmark` dashboard: `benchmarks/` implements `WorstCaseBench-12` (12 Python tasks across 6 categories, distinct from the 6 browser replay presets) and writes schema-validated JSON (`contracts/benchmark-schema.json`, v1.0.0) rendered on `/benchmark`.

See [docs/architecture.md](docs/architecture.md) for diagrams, worker lifecycle details, regression formulas, and API guardrails.

## Live benchmark results (`WorstCaseBench-12`)

Source artifact: `benchmarks/results/summary.json` (`schema_version: "1.0.0"`, `is_dry_run: false`, `generated_at: 2026-12-19T02:54:01+08:00`, Red Team `deepseek-chat` vs Blue Team `gemini-3.5-flash`).

All three workflows were evaluated on the same generated worst-case inputs per task across 12 Python tasks (6 categories: `hash_set`, `window`, `prefix`, `strings`, `heap`, `graph_dp`). Failed runs are excluded from median speedups.

| Method | Pass rate | Red hack success | Median speedup | Mean $\hat{\alpha}$ (before -> after) | TLE resolution |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `baseline_static` | 11/12 (91.7%) | N/A | 116.60x | 2.06 -> 1.16 | 100% (1/1) |
| `baseline_random_fuzz` | 9/12 (75.0%) | N/A | 82.07x | 2.06 -> 1.23 | 100% (1/1) |
| `worstcase_duel` | 10/12 (83.3%) | 11/12 (91.7%) | 155.56x | 2.06 -> 1.25 | 100% (1/1) |

### Per-problem speedup breakdown

| Problem | Category | `baseline_static` | `baseline_random_fuzz` | `worstcase_duel` |
| :--- | :--- | :---: | :---: | :---: |
| Sliding Window Duplicate Check (`p01_sliding_dup`) | `hash_set` | 148.14x | FAIL | 224.16x |
| Stable Log Deduplication (`p02_logs`) | `hash_set` | 215.05x | 215.05x | 214.34x |
| Half-width Sliding Maximum (`p03_max`) | `window` | 67.44x | 65.42x | 52.06x |
| Next Strictly Greater Value (`p04_next`) | `window` | 315.19x | 299.12x | 304.45x |
| Count Zero-sum Subarrays (`p05_zero`) | `prefix` | 541.90x | FAIL | FAIL |
| Point Adds and Inclusive Prefix Queries (`p06_bit`) | `prefix` | FAIL | 37.58x | 102.65x |
| Autocomplete Counts (`p07_trie`) | `strings` | 80.93x | 73.65x | 467.77x |
| Longest Unique Substring (`p08_unique`) | `strings` | 4.71x | 5.57x | 8.94x |
| Streaming Tenth Largest (`p09_top`) | `heap` | 85.06x | 125.20x | 155.56x |
| Peak Concurrent Half-open Meetings (`p10_rooms`) | `heap` | 289.77x | FAIL | FAIL |
| Online Undirected Connectivity (`p11_graph`) | `graph_dp` | 65.91x | 90.48x | 92.34x |
| Longest Path in a Forward DAG (`p12_dag`) | `graph_dp` | N/A (TLE fixed) | N/A (TLE fixed) | N/A (TLE fixed) |

### Key findings and honest diagnostics

- Median speedup on passing tasks: `worstcase_duel` reached `155.56x` (+33.4% over `baseline_static` at `116.60x`, +89.6% over `baseline_random_fuzz` at `82.07x`). Standout task gains came from `Autocomplete Counts` (`467.77x` via duplicate-word aggregation plus prefix frequency map vs `80.93x` Static / `73.65x` Random), `Sliding Window Duplicate Check` (`224.16x` vs `148.14x` / FAIL), `Streaming Tenth Largest` (`155.56x` vs `85.06x` / `125.20x`), and `Point Adds and Inclusive Prefix Queries` (`102.65x` via coordinate-compressed Fenwick Tree vs FAIL / `37.58x`).
- Why `worstcase_duel` failed on 2/12 tasks (`p05_zero`, `p10_rooms`): diagnostic logs (`benchmarks/results/summary.md`) show upstream `JSONDecodeError` in the offline harness on both Blue rounds (the same parser error also caused `baseline_static` to fail `p06_bit` and `baseline_random_fuzz` to fail `p01_sliding_dup`, `p05_zero`, and `p10_rooms`). Every `worstcase_duel` patch that parsed successfully (10/10) passed all three equivalence layers.
- Why `p12_dag` reports `N/A` speedup and `100%` TLE resolution: the unoptimized code hit a `2.0s` TLE at `n = 640` (`alpha = 3.08`), leaving no largest-scale baseline timing. All three methods resolved the TLE with 1D topological DP (`4.77ms` to `5.16ms` at `n = 1280`), yielding `100%` (`1/1`) TLE resolution.
- Why `worstcase_duel` mean post-patch $\hat{\alpha}$ (`1.25`) is slightly higher than `baseline_static` (`1.16`): three very fast Duel patches (`p07_trie`, `p08_unique`, `p09_top`) ran below the `0.05ms` filter at most scales so their $\hat{\alpha}$ values are `null` and excluded from the mean, leaving 7 tasks including the dense-DAG `p12_dag` (`O(V + E) = O(n^2)` on complete DAGs, `alpha = 2.08`) and long-prefix hashing `p02_logs` (`alpha = 1.94`).
- Experimental scope caveat: this run compares complete workflows (`baseline_static` single call vs 2-round `worstcase_duel` with retry) without equal-budget or same-model controls. See `application/technical_highlights.md` for planned controls.

## Quick start

### 1. Run the web workbench

Requirements: Node.js 20+ and `pnpm`.

```bash
cd web
pnpm install
```

Copy `.env.local.example` from the repository root to `web/.env.local` if you want to run Live Duel mode with server-side keys (Instant Replay and BYOK in the browser settings modal work without this file):

```bash
# DeepSeek (Red Team)
DEEPSEEK_API_KEY=sk-your-deepseek-key-here
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_RED_MODEL=deepseek-chat

# Google Gemini (Blue Team)
GEMINI_API_KEY=AIza-your-gemini-key-here
GEMINI_BLUE_MODEL=gemini-3.5-flash

# Optional per-IP rate limit for single-instance hosted demos
RATE_LIMIT_MAX_PER_HOUR=20
```

Start the dev server and run verification commands:

```bash
pnpm dev        # http://localhost:3000 (Arena) and /benchmark
pnpm typecheck  # TypeScript check
pnpm test       # Vitest unit tests
pnpm build      # Production build
```

### 2. Run the offline ablation suite

Requirements: Python 3.11+ with `httpx`, `pytest`, and `python-dotenv` (see `benchmarks/requirements.txt`).

```bash
# Dry-run pipeline verification using built-in fixture solutions (no external API calls)
python benchmarks/run_duel_bench.py --dry-run

# Live ablation run (reads DEEPSEEK_API_KEY and GEMINI_API_KEY from .env.local or env)
python benchmarks/run_duel_bench.py --live --rounds 2
```

## Repository structure

```text
worstcase-duel/
├── web/                  # Next.js 15 Arena UI, API routes, JS/Pyodide Web Workers
├── benchmarks/           # WorstCaseBench-12 Python suite, subprocess runner, ablation CLI
├── contracts/            # Frozen JSON schema (benchmark-schema.json v1.0.0)
├── docs/                 # Technical architecture documentation
├── application/          # Project summaries, personal statement, reviewer Q&A
├── DESIGN.md             # Dark-first UI design tokens and layout spec
└── .env.local.example    # Environment variable template
```

## Limitations and security notes

- Wall-clock variance: absolute timings vary across machines, browser tabs, and Pyodide WASM warm-up. Fitted slopes ($\hat{\alpha}$) are always presented alongside raw timing points and valid point counts.
- Differential testing is not formal proof: checking edge cases, small random inputs, and 3 scaled-down Red inputs per generator catches common regressions on pure deterministic functions, but cannot rule out bugs that appear only at large `N` or in stateful/I/O-bound code.
- Isolation boundaries: a timeout stops a stalled browser worker thread, and the offline harness uses `python -I` subprocesses with `2.0s` timeouts. Browser workers do not provide full OS permission isolation; untrusted Python in production should run in a disposable environment with restricted permissions and no access to application credentials.
- API guardrails: Next.js API routes never execute user code, cap raw request bodies at `64 KB` before JSON parsing (`413`), pin default models (`deepseek-chat` / `gemini-3.5-flash`) and output token limits (`2500` Red / `4096` Blue with `thinkingBudget: 512`) on shared server keys, validate upstream JSON envelopes with Zod (filtering `thought: true` parts and clamping descriptive text fields), and never log or return API keys.
