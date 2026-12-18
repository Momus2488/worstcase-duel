"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Database,
  Layers,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { WorstCaseMonogram } from "@/components/ArenaHeader";
import rawBenchmarkData from "@/data/benchmark-results.json";
import type { BenchmarkMethodAggregate, BenchmarkSummary } from "@/lib/types";

const benchmarkData = rawBenchmarkData as unknown as BenchmarkSummary;

function formatPct(rate: number | null | undefined, nullLabel = "—"): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return nullLabel;
  return `${(rate * 100).toFixed(1)}%`;
}

function toChartPct(rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return null;
  return Number((rate * 100).toFixed(1));
}

function formatSpeedup(val: number | null | undefined): string {
  if (val === null || val === undefined) return "—";
  return `${val.toFixed(2)}×`;
}

function formatAlpha(val: number | null | undefined): string {
  if (val === null || val === undefined) return "—";
  return val.toFixed(2);
}

function formatMs(val: number | null | undefined, tle?: boolean): string {
  if (tle) return "TLE";
  if (val === null || val === undefined) return "—";
  if (val >= 100) return `${val.toFixed(0)}ms`;
  return `${val.toFixed(1)}ms`;
}

interface MethodCardConfig {
  key: "baseline_static" | "baseline_random_fuzz" | "worstcase_duel";
  title: string;
  subtitle: string;
  accentText: string;
  accentBorder: string;
  data: BenchmarkMethodAggregate;
}

const common = benchmarkData.problems.filter(p =>
  Object.values(p.methods).every(m => m.speedup != null));
function pairedMedian(key: MethodCardConfig["key"]) {
  const values = common.map(p => p.methods[key].speedup!).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  if (!values.length) return null;
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

export default function BenchmarkPage() {
  const [chartMetric, setChartMetric] = useState<"rates" | "complexity">("rates");

  const methodCards = useMemo<MethodCardConfig[]>(
    () => [
      {
        key: "baseline_static",
        title: "Baseline Static",
        subtitle: "Single-shot Blue Team prompt with zero dynamic profiling",
        accentText: "text-slate-300",
        accentBorder: "border-arena-border",
        data: benchmarkData.aggregate.methods.baseline_static,
      },
      {
        key: "baseline_random_fuzz",
        title: "Random Fuzz",
        subtitle: "Random profiling before shared adversarial evaluation",
        accentText: "text-arena-amber",
        accentBorder: "border-arena-amber/30",
        data: benchmarkData.aggregate.methods.baseline_random_fuzz,
      },
      {
        key: "worstcase_duel",
        title: "WorstCaseDuel",
        subtitle: "Red-Blue adversarial synthesis + physical & equivalence oracles",
        accentText: "text-arena-blue",
        accentBorder: "border-arena-blue/50",
        data: benchmarkData.aggregate.methods.worstcase_duel,
      },
    ],
    []
  );

  const ratesChartData = useMemo(() => {
    const rows: Array<{
      metric: string;
      "Baseline Static": number | null;
      "Random Fuzz": number | null;
      WorstCaseDuel: number | null;
    }> = [
      {
        metric: "Equivalence Pass (%)",
        "Baseline Static": toChartPct(
          benchmarkData.aggregate.methods.baseline_static.equivalence_pass_rate
        ),
        "Random Fuzz": toChartPct(
          benchmarkData.aggregate.methods.baseline_random_fuzz.equivalence_pass_rate
        ),
        WorstCaseDuel: toChartPct(
          benchmarkData.aggregate.methods.worstcase_duel.equivalence_pass_rate
        ),
      },
      {
        metric: "TLE Resolution (%)",
        "Baseline Static": toChartPct(
          benchmarkData.aggregate.methods.baseline_static.tle_resolution_rate
        ),
        "Random Fuzz": toChartPct(
          benchmarkData.aggregate.methods.baseline_random_fuzz.tle_resolution_rate
        ),
        WorstCaseDuel: toChartPct(
          benchmarkData.aggregate.methods.worstcase_duel.tle_resolution_rate
        ),
      },
    ];
    return rows;
  }, []);

  const allTleRatesNull =
    benchmarkData.aggregate.methods.baseline_static.tle_resolution_rate === null &&
    benchmarkData.aggregate.methods.baseline_random_fuzz.tle_resolution_rate === null &&
    benchmarkData.aggregate.methods.worstcase_duel.tle_resolution_rate === null;

  const complexityChartData = useMemo(
    () => [
      {
        metric: "Median Speedup (×)",
        "Baseline Static": benchmarkData.aggregate.methods.baseline_static.median_speedup,
        "Random Fuzz": benchmarkData.aggregate.methods.baseline_random_fuzz.median_speedup,
        WorstCaseDuel: benchmarkData.aggregate.methods.worstcase_duel.median_speedup,
      },
      {
        metric: "Mean α After",
        "Baseline Static": benchmarkData.aggregate.methods.baseline_static.mean_alpha_after,
        "Random Fuzz": benchmarkData.aggregate.methods.baseline_random_fuzz.mean_alpha_after,
        WorstCaseDuel: benchmarkData.aggregate.methods.worstcase_duel.mean_alpha_after,
      },
    ],
    []
  );

  return (
    <div className="flex min-h-screen flex-col bg-arena-bg text-slate-100">
      {/* Top Sticky Benchmark Header */}
      <header className="sticky top-0 z-40 border-b border-arena-border bg-arena-bg/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <WorstCaseMonogram />
              <span className="text-sm font-semibold tracking-tight text-slate-50">
                WorstCaseDuel
              </span>
            </Link>
            <span className="text-slate-700">/</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-arena-blue">
              <BarChart3 className="h-3.5 w-3.5" />
              Ablation Benchmark Telemetry
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden font-mono text-[11px] tabular-nums text-slate-500 sm:inline">
              schema v{benchmarkData.schema_version} · {benchmarkData.aggregate.total_problems}{" "}
              {benchmarkData.aggregate.total_problems === 1 ? "problem" : "problems"}
            </span>
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded border border-arena-border bg-arena-surface px-3 font-mono text-[11px] text-slate-200 transition-colors hover:border-arena-borderStrong hover:bg-arena-elevated"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-arena-blue" />
              Back to Arena
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-5 px-4 py-5">
        {/* Title & Experiment Config */}
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-arena-border pb-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-50">
              3-Way Adversarial Ablation Benchmark
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Empirical comparison of <span className="text-slate-200">Baseline Static</span> vs{" "}
              <span className="text-arena-amber">Random Fuzz</span> vs{" "}
              <span className="text-arena-blue">WorstCaseDuel</span> on real worst-case algorithmic
              traps. Single-run wall-clock measurements with unequal model budgets. Medians omit failed and unmeasured tasks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
            <span className="rounded border border-arena-border bg-arena-surface px-2.5 py-1 text-slate-400">
              Red: <span className="text-arena-red">{benchmarkData.models.red_team}</span>
            </span>
            <span className="rounded border border-arena-border bg-arena-surface px-2.5 py-1 text-slate-400">
              Blue: <span className="text-arena-blue">{benchmarkData.models.blue_team}</span>
            </span>
            <span className="rounded border border-arena-border bg-arena-surface px-2.5 py-1 text-slate-500">
              Generated: {benchmarkData.generated_at}
            </span>
          </div>
        </div>

        {!benchmarkData.is_dry_run && (
          <p className="text-xs text-slate-400">
            Historical run. Parser failures account for six missing method results. One original timed out.
            The second log workload grew quadratically in characters. New checks apply to future runs only.
          </p>
        )}
        {/* Dry-Run Notice Banner */}
        {benchmarkData.is_dry_run && (
          <div
            role="status"
            className="flex flex-wrap items-start gap-3 rounded-md border border-arena-amber/50 bg-arena-amber/[0.08] px-4 py-3"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-arena-amber" />
            <div className="space-y-1 text-xs">
              <div className="font-mono font-semibold uppercase tracking-[0.04em] text-arena-amber">
                Dry-Run Telemetry Mode (`is_dry_run: true`) — Awaiting Live Codex Ablation Data
              </div>
              <p className="leading-relaxed text-slate-300">
                <code className="font-mono text-slate-100">web/src/data/benchmark-results.json</code>{" "}
                currently contains the schema-valid dry-run placeholder. Zero fabricated numbers are
                displayed. Once the live Python ablation runner writes real measurements from
                <code className="mx-1 font-mono text-slate-100">benchmarks/results/summary.json</code>,
                this telemetry dashboard populates automatically.
              </p>
            </div>
          </div>
        )}

        {/* 3-Way Ablation Comparison Cards */}
        <section
          aria-label="Aggregate Ablation Metrics"
          className="grid grid-cols-1 gap-4 lg:grid-cols-3"
        >
          {methodCards.map((card) => (
            <div
              key={card.key}
              className={`rounded-md border ${card.accentBorder} bg-arena-surface p-4`}
            >
              <div className="flex items-start justify-between gap-2 border-b border-arena-border pb-3">
                <div>
                  <h2 className={`font-mono text-sm font-semibold ${card.accentText}`}>
                    {card.title}
                  </h2>
                  <p className="mt-0.5 text-[11px] text-slate-400">{card.subtitle}</p>
                </div>
                {card.key === "worstcase_duel" && (
                  <span className="rounded border border-arena-blue/40 bg-arena-blue/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-arena-blue">
                    Proposed
                  </span>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 font-mono tabular-nums">
                <div className="rounded border border-arena-border bg-arena-bg p-2.5">
                  <div className="text-[10px] uppercase tracking-[0.04em] text-slate-500">
                    Equiv Pass Rate
                  </div>
                  <div className="mt-1 text-lg font-semibold text-arena-emerald">
                    {formatPct(card.data.equivalence_pass_rate)}
                  </div>
                </div>

                <div className="rounded border border-arena-border bg-arena-bg p-2.5">
                  <div className="text-[10px] uppercase tracking-[0.04em] text-slate-500">
                    TLE Resolution · n={benchmarkData.problems.filter(p => p.original.tle_triggered).length}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-arena-blue">
                    {formatPct(card.data.tle_resolution_rate, "N/A")}
                  </div>
                </div>

                <div className="rounded border border-arena-border bg-arena-bg p-2.5">
                  <div className="text-[10px] uppercase tracking-[0.04em] text-slate-500">
                    Median Speedup · n={benchmarkData.problems.filter(p => p.methods[card.key].speedup != null).length}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-slate-100">
                    {formatSpeedup(card.data.median_speedup)}
                    <div className="text-xs font-normal text-slate-400">
                      Same {common.length} tasks · {formatSpeedup(pairedMedian(card.key))}
                    </div>
                  </div>
                </div>

                <div className="rounded border border-arena-border bg-arena-bg p-2.5">
                  <div className="text-[10px] uppercase tracking-[0.04em] text-slate-500">
                    Mean <span className="normal-case">α</span> · post n={benchmarkData.problems.filter(p => p.methods[card.key].equivalence_passed && p.methods[card.key].alpha != null).length}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-200">
                    <span className="text-arena-red">{formatAlpha(card.data.mean_alpha_before)}</span>
                    <span className="mx-1 text-slate-600">→</span>
                    <span className="text-arena-blue">{formatAlpha(card.data.mean_alpha_after)}</span>
                  </div>
                </div>
              </div>

              {card.key === "worstcase_duel" && (
                <div className="mt-3 flex items-center justify-between rounded border border-arena-border bg-arena-bg px-3 py-1.5 font-mono text-[11px] tabular-nums">
                  <span className="text-slate-400">Red Team Hack Success Rate</span>
                  <span className="font-semibold text-arena-red">
                    {formatPct(card.data.red_hack_success_rate)}
                  </span>
                </div>
              )}
            </div>
          ))}
        </section>

        {/* Ablation Comparison Bar Chart */}
        <section
          aria-label="Ablation Method Comparison Chart"
          className="overflow-hidden rounded-md border border-arena-border bg-arena-surface"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-arena-border bg-arena-elevated px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-arena-blue" />
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-200">
                Method Comparison · Baseline Static vs Random Fuzz vs WorstCaseDuel
              </h2>
            </div>

            <div className="inline-flex rounded border border-arena-border bg-arena-bg p-0.5">
              <button
                type="button"
                onClick={() => setChartMetric("rates")}
                className={`rounded-sm px-2.5 py-0.5 font-mono text-[10px] uppercase transition-colors ${
                  chartMetric === "rates"
                    ? "bg-arena-elevated text-slate-100"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                Pass &amp; TLE Rates (%)
              </button>
              <button
                type="button"
                onClick={() => setChartMetric("complexity")}
                className={`rounded-sm px-2.5 py-0.5 font-mono text-[10px] uppercase transition-colors ${
                  chartMetric === "complexity"
                    ? "bg-arena-elevated text-slate-100"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                Speedup &amp; Mean <span className="normal-case">α</span>
              </button>
            </div>
          </div>

          <div className="h-[300px] w-full bg-arena-bg/40 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartMetric === "rates" ? ratesChartData : complexityChartData}
                margin={{ top: 10, right: 20, left: 4, bottom: 8 }}
              >
                <CartesianGrid stroke="#1A222E" strokeDasharray="2 2" vertical={false} />
                <XAxis
                  dataKey="metric"
                  stroke="#64748B"
                  tick={{ fill: "#CBD5E1", fontSize: 11, fontFamily: "var(--font-jetbrains)" }}
                  axisLine={{ stroke: "#1A222E" }}
                  tickLine={{ stroke: "#1A222E" }}
                />
                <YAxis
                  domain={chartMetric === "rates" ? [0, 100] : [0, "auto"]}
                  stroke="#64748B"
                  tick={{ fill: "#94A3B8", fontSize: 11, fontFamily: "var(--font-jetbrains)" }}
                  axisLine={{ stroke: "#1A222E" }}
                  tickLine={{ stroke: "#1A222E" }}
                />
                <Tooltip
                  cursor={{ fill: "#161D29", opacity: 0.6 }}
                  formatter={(value: unknown) => {
                    if (value === null || value === undefined || Number.isNaN(Number(value))) {
                      return "N/A";
                    }
                    return chartMetric === "rates" ? `${Number(value).toFixed(1)}%` : String(value);
                  }}
                  contentStyle={{
                    backgroundColor: "#0A0D12",
                    borderColor: "#2A3546",
                    borderRadius: "4px",
                    fontFamily: "var(--font-jetbrains)",
                    fontSize: "12px",
                  }}
                />
                <Legend
                  wrapperStyle={{
                    fontFamily: "var(--font-jetbrains)",
                    fontSize: "11px",
                    paddingTop: "8px",
                  }}
                />
                <Bar dataKey="Baseline Static" fill="#64748B" radius={[2, 2, 0, 0]} maxBarSize={48} />
                <Bar dataKey="Random Fuzz" fill="#F59E0B" radius={[2, 2, 0, 0]} maxBarSize={48} />
                <Bar dataKey="WorstCaseDuel" fill="#38BDF8" radius={[2, 2, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {chartMetric === "rates" && allTleRatesNull && (
            <div className="border-t border-arena-border bg-arena-bg/70 px-4 py-2 font-mono text-[11px] text-slate-400">
              TLE Resolution Rate is <span className="text-slate-200">N/A</span> (0 baseline TLE events triggered in this benchmark run).
            </div>
          )}
        </section>

        {/* Per-Problem Telemetry Table */}
        <section
          aria-label="Per-Problem Benchmark Telemetry"
          className="overflow-hidden rounded-md border border-arena-border bg-arena-surface"
        >
          <div className="flex items-center justify-between border-b border-arena-border bg-arena-elevated px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Database className="h-3.5 w-3.5 text-arena-emerald" />
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-200">
                Per-Problem Physical Telemetry Matrix
              </h2>
            </div>
            <span className="font-mono text-[10px] tabular-nums text-slate-400">
              {benchmarkData.problems.length} recorded row
              {benchmarkData.problems.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-arena-border bg-arena-bg text-[10px] uppercase tracking-[0.04em] text-slate-400">
                  <th className="px-3.5 py-2.5 font-medium">Problem / Category</th>
                  <th className="px-3.5 py-2.5 font-medium">
                    Original (<span className="normal-case">α</span> / Max N)
                  </th>
                  <th className="px-3.5 py-2.5 font-medium">Baseline Static</th>
                  <th className="px-3.5 py-2.5 font-medium">Random Fuzz</th>
                  <th className="px-3.5 py-2.5 font-medium text-arena-blue">WorstCaseDuel</th>
                  <th className="px-3.5 py-2.5 font-medium">Data Structure Swap</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-arena-border">
                {benchmarkData.problems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      <p className="text-xs text-slate-300">
                        No live benchmark problem rows populated yet (`problems: []`).
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Run the ablation harness to export verified per-problem results into{" "}
                        <code className="text-slate-300">web/src/data/benchmark-results.json</code>.
                      </p>
                    </td>
                  </tr>
                ) : (
                  benchmarkData.problems.map((prob) => {
                    const staticRes = prob.methods.baseline_static;
                    const fuzzRes = prob.methods.baseline_random_fuzz;
                    const duelRes = prob.methods.worstcase_duel;

                    return (
                      <tr key={prob.id} className="hover:bg-arena-elevated/60">
                        <td className="px-3.5 py-2.5">
                          <div className="font-sans text-xs font-medium text-slate-100">
                            {prob.title}
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-500">
                            {prob.id} · {prob.category}
                          </div>
                        </td>

                        <td className="px-3.5 py-2.5">
                          <div className="text-arena-red">
                            α={formatAlpha(prob.original.alpha)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {formatMs(prob.original.max_n_ms, prob.original.tle_triggered)}
                          </div>
                        </td>

                        <td className="px-3.5 py-2.5">
                          <div className="inline-flex items-center gap-1">
                            {staticRes.equivalence_passed ? (
                              <CheckCircle2 className="h-3 w-3 text-arena-emerald" />
                            ) : (
                              <XCircle className="h-3 w-3 text-arena-red" />
                            )}
                            <span>{formatSpeedup(staticRes.speedup)}</span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            α={formatAlpha(staticRes.alpha)}
                          </div>
                        </td>

                        <td className="px-3.5 py-2.5">
                          <div className="inline-flex items-center gap-1">
                            {fuzzRes.equivalence_passed ? (
                              <CheckCircle2 className="h-3 w-3 text-arena-emerald" />
                            ) : (
                              <XCircle className="h-3 w-3 text-arena-red" />
                            )}
                            <span>{formatSpeedup(fuzzRes.speedup)}</span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            α={formatAlpha(fuzzRes.alpha)}
                          </div>
                        </td>

                        <td className="px-3.5 py-2.5">
                          <div className="inline-flex items-center gap-1 font-semibold text-arena-blue">
                            {duelRes.equivalence_passed ? (
                              <CheckCircle2 className="h-3 w-3 text-arena-emerald" />
                            ) : (
                              <XCircle className="h-3 w-3 text-arena-red" />
                            )}
                            <span>{formatSpeedup(duelRes.speedup)}</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            α={formatAlpha(duelRes.alpha)}
                            {duelRes.rounds_used ? ` · R${duelRes.rounds_used}` : ""}
                          </div>
                        </td>

                        <td className="max-w-[260px] px-3.5 py-2.5">
                          <div className="truncate text-slate-200" title={duelRes.data_structure_used}>
                            {duelRes.data_structure_used || "—"}
                          </div>
                          {duelRes.red_attack_summary && (
                            <div
                              className="mt-0.5 truncate font-sans text-[11px] text-slate-500"
                              title={duelRes.red_attack_summary}
                            >
                              {duelRes.red_attack_summary}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
