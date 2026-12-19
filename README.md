# WorstCaseDuel

Zero-instrumentation Red-Blue adversarial arena for algorithmic complexity and data-structure optimization.

- [Animated Demo](https://worstcase-duel.onrender.com/demo) — no keys or model calls required.
- [Interactive Arena](https://worstcase-duel.onrender.com) — browser-side JS/Pyodide physical oracle.
- [12-Task Benchmark Snapshot](https://worstcase-duel.onrender.com/benchmark) — WorstCaseBench-12 live pilot results.
- [GitHub Repository](https://github.com/Momus2488/worstcase-duel)

Choose **Replay** on the demo page to follow five stages from attack to verdict. The timing lines come from a saved preset. The bars compare tasks timed by all three methods, and the rings show pass rates across the full pilot. For a local preview, open `http://localhost:3000/demo` after starting the web app.

In the arena, try **Instant Replay** without keys. Choose **Run Physical Oracle Locally** to replace the saved example with timings on your device. The free host can take a minute to wake up. The [results table](benchmarks/results/summary.md) is available directly on GitHub.

A model can turn a list into a deque and leave the slowest line untouched. In the first example, removing the first item gets cheaper, but checking membership still scans the window. The second patch uses a set. Run both rounds to see what changed.

## How the checker works

- DeepSeek proposes a workload. Gemini sees the original code and timing curve and proposes a patch. The browser owns the size grid and runs JavaScript or Python (Pyodide 0.27.5) in Workers.
- The checker compares return values and post-call arguments on separate copies. It tries edge cases, eight distinct random sizes and three adversarial sizes. One repair attempt can use the first mismatch.
- Completed benchmark pairs must match exact structured fingerprints of inputs, outputs and post-call arguments. The browser uses a 1,500 ms task timeout. The reported ratio uses the largest completed pair above 0.05 ms on both sides. Timeout budgets never enter this ratio.
- Use **Live Duel → Test inputs** to edit the scale grid, argument arrays and generator for a custom synchronous function. Live requests send source and diagnostic summaries to external model providers. Remove private data before running them.

See [architecture and limits](docs/architecture.md).

## Historical live run · WorstCaseBench-12

This single-trial pilot used unequal model budgets. The optimizer saw the evaluation generators. This snapshot predates the full-scale comparison and workload bounds. It has not been rerun under the new protocol.

Source artifact: `benchmarks/results/summary.json` (`schema_version: "1.0.0"`, `is_dry_run: false`, `generated_at: 2026-12-19T02:54:01.881033+08:00`, Red Team `deepseek-chat` vs Blue Team `gemini-3.5-flash`).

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

### What the numbers support

The median columns use **10 Static, 8 Random and 9 Duel** timings. Among the seven tasks timed by all three methods, the respective medians were **80.93×, 90.48× and 155.56×**. Duel beat Static on four of those seven. Static passed one more task overall. The workflow budgets differed, and Duel saw the generators used for evaluation.

- [Diagnostics](benchmarks/results/summary.md) record six failed method/task combinations with JSON decoding errors. Both Duel misses occurred on both rounds. This does not establish why parsing failed.
- The only original timeout occurred on the DAG at N=640. All three candidates reached N=1280. No ratio is available for that task.
- Post-patch mean slopes use 11, 8 and 7 tasks. The second log workload grew as N² in characters. Its slope mixes string length with record count. Red success counts an original timeout or slope of at least 1.5, without requiring improvement over random generation.

## Quick start

### 1. Run the web workbench

Requirements: Node.js 22+ and `pnpm`.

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

# Shared hourly request limit for a single process
RATE_LIMIT_MAX_PER_HOUR=20
```

Start the dev server and run verification commands:

```bash
pnpm dev        # http://localhost:3000 (Arena), /demo, and /benchmark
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

# Optional extra paid baseline calls, with token counts recorded when supplied
python benchmarks/run_duel_bench.py --live --rounds 2 --match-calls
```

## Repository structure

```text
worstcase-duel/
├── web/                  # Next.js 15 Arena UI, API routes, JS/Pyodide Web Workers
├── benchmarks/           # WorstCaseBench-12 Python suite, subprocess runner, ablation CLI
├── contracts/            # Frozen JSON schema (benchmark-schema.json v1.0.0)
├── docs/                 # Technical architecture documentation
├── DESIGN.md             # Dark-first UI design tokens and layout spec
├── render.yaml           # Render blueprint (BYOK-only shared-key guardrails)
└── .env.local.example    # Environment variable template
```

## Reproducibility and security

Each CLI run writes a fresh directory under `benchmarks/runs/`. Inspect `comparison.json` for the common cohort, raw curves, method order, attempts and token usage. The order seed is configurable. Call matching still leaves token and monetary budgets unequal. Existing snapshots remain unchanged.

The Render blueprint disables shared keys. BYOK credentials live in page memory and transit the application server over HTTPS. For a private instance, configure server credentials, a provider spending cap and a trusted ingress before setting `SHARED_DEMO_KEYS=enabled`. Production defaults to BYOK. In-memory quotas reset on restart.

Use a disposable host with restricted permissions and no sensitive files for live offline experiments. The subprocess timeout, import checks and browser Worker restrictions do not provide OS isolation. Timings vary by device. A completed test suite provides evidence only for the cases checked.
