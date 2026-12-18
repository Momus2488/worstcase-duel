# WorstCaseDuel Design System (Generated via Google Stitch)

## Brand & Aesthetic
**Dark-First Precision Engineering** — a flat, instrument-grade scientific developer workbench for algorithmic complexity and Red-Blue adversarial testing. No drop shadows; visual hierarchy relies exclusively on tonal layers and crisp `1px` structural hairlines.

## Color Tokens
- **Canvas (`arena-bg`)**: `#0A0D12`
- **Elevated Panel (`arena-surface`)**: `#11161F`
- **Interactive Header / Row Hover (`arena-elevated`)**: `#161D29`
- **Structural Hairline Border (`arena-border`)**: `#1A222E` (focus/modal border `#2A3546`)
- **Blue Team / Primary / Optimized (`arena-blue`)**: `#38BDF8` (button text `#0A0D12`)
- **Red Team / Adversarial / Deletion (`arena-red`)**: `#F43F5E`
- **Physical Oracle / Verified / Addition (`arena-emerald`)**: `#10B981`
- **TLE Cutoff / Warning (`arena-amber`)**: `#F59E0B`
- **Text Hierarchy**: Primary `#F8FAFC`, Secondary `#94A3B8`, Muted `#64748B`

## Typography
- **UI Chrome**: `Inter` (`--font-inter`), restrained headings max `24px`
- **Code, Diffs & Telemetry**: `JetBrains Mono` (`--font-jetbrains`) with mandatory `tabular-nums` (`font-variant-numeric: tabular-nums`) on all ms timings, exponents, speedup multipliers, and table counts
- **Micro Labels**: Uppercase `10px`–`11px` monospace with `0.04em`–`0.05em` tracking

## Layout & Component Grammar
1. **Top Sticky Control Header**: Monogram + `WorstCaseDuel` wordmark, Python/JS segmented toggle, 6-preset trap selector, Instant Replay / Live Duel switch, API Keys & Model Settings modal button, `/benchmark` navigation link, high-contrast `#38BDF8` `Start Duel` CTA.
2. **Physical Verdict KPI Strip**: 4 equal telemetry cards directly under header:
   - Verified Speedup (`e.g. 142.8×`)
   - Empirical Complexity Reduction (`α: 2.04 → 1.01`, `R²`)
   - Differential Equivalence Oracle (`PASSED` / `FAILED` + test count)
   - Active Data Structure Swap (`e.g. list.pop(0) → collections.deque`)
3. **60/40 Asymmetric Split-Screen Workbench (Desktop >= 1280px)**:
   - **Left 60% (`Code & Diff Arena`)**: Tabs (`Side-by-Side Diff`, `Original Target`, `Blue Team Optimized`), line-numbered monospace code, `12%` emerald additions / `12%` crimson deletions, Copy Patch button, inline Red Team diagnostic callout.
   - **Right 40% (`Telemetry & Adversarial Log`)**:
     - Upper: Recharts dual-series runtime chart (`Input Scale N` vs `Execution Time ms`), `#F43F5E` Red worst-case curve + `#F59E0B` dashed TLE threshold line vs `#38BDF8` flat Blue optimized curve.
     - Lower: Round-by-Round Red-Blue Duel timeline cards with collapsible adversarial generator code, 3-layer equivalence readout, and Blue Team rationale.
4. **Compact Status Footer**: Single-line isolated Web Worker / Pyodide WASM sandbox readiness indicator + GitHub repository link.
