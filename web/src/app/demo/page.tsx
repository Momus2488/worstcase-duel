"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Database,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Swords,
  Wrench,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { WorstCaseMonogram } from "@/components/ArenaHeader";
import rawBenchmarkData from "@/data/benchmark-results.json";
import { computeSpeedup } from "@/lib/complexity";
import { PRESET_PROBLEMS } from "@/lib/presets";
import type { BenchPoint, BenchmarkSummary, DuelRound } from "@/lib/types";

// ---------------------------------------------------------------------------
// Static, zero-network data sources (checked-in snapshot + saved preset replay)
// ---------------------------------------------------------------------------

const benchmarkData = rawBenchmarkData as unknown as BenchmarkSummary;

type MethodKey = "baseline_static" | "baseline_random_fuzz" | "worstcase_duel";

const METHODS: Array<{ key: MethodKey; label: string; color: string; revealStage: number }> = [
  { key: "baseline_static", label: "Baseline Static", color: "#64748B", revealStage: 3 },
  { key: "baseline_random_fuzz", label: "Random Fuzz", color: "#F59E0B", revealStage: 4 },
  { key: "worstcase_duel", label: "WorstCaseDuel", color: "#38BDF8", revealStage: 5 },
];

const STAGE_LABELS = ["Red attack", "Original timing", "Blue patch", "Optimized timing", "Verdict"];
// Elapsed ms at which stage 1..5 begins; the whole timeline is ~9.5s.
const STAGE_STARTS = [300, 1800, 4300, 5800, 8300];
const TOTAL_MS = 9500;
const CURVE_DRAW_MS = 2000;

const replayPreset = PRESET_PROBLEMS[0];
const replayRound: DuelRound =
  [...replayPreset.replayRounds].reverse().find((r) => r.afterPoints.length > 0) ??
  replayPreset.replayRounds[replayPreset.replayRounds.length - 1];

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function logBounds(values: number[]): { lo: number; hi: number; ticks: number[] } {
  const finite = values.filter((v) => Number.isFinite(v) && v > 0);
  if (finite.length === 0) return { lo: 0.1, hi: 10, ticks: [0.1, 1, 10] };
  const loExp = Math.floor(Math.log10(Math.min(...finite)));
  let hiExp = Math.ceil(Math.log10(Math.max(...finite)));
  if (hiExp <= loExp) hiExp = loExp + 1;
  const ticks: number[] = [];
  for (let e = loExp; e <= hiExp; e += 1) ticks.push(Number((10 ** e).toPrecision(6)));
  return { lo: ticks[0], hi: ticks[ticks.length - 1], ticks };
}

function formatTick(v: number): string {
  if (v >= 1000) return `${v / 1000}k`;
  return String(v);
}

function formatSpeedup(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${v.toFixed(2)}×`;
}

function formatAlpha(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toFixed(2);
}

function okPoints(points: BenchPoint[]): Array<{ n: number; ms: number }> {
  return points
    .filter((p) => p.status === "OK" && p.time_ms !== null && p.time_ms > 0)
    .map((p) => ({ n: p.n, ms: p.time_ms as number }))
    .sort((a, b) => a.n - b.n);
}

const beforeSeries = okPoints(replayRound.beforePoints);
const afterSeries = okPoints(replayRound.afterPoints);
const lineNs = Array.from(new Set([...beforeSeries, ...afterSeries].map((p) => p.n))).sort(
  (a, b) => a - b
);
const lineYBounds = logBounds([...beforeSeries, ...afterSeries].map((p) => p.ms));
const replaySpeedup = computeSpeedup(replayRound.beforePoints, replayRound.afterPoints) ?? replayRound.speedup;

// Common cohort: problems where every method produced a measured speedup.
const cohort = benchmarkData.problems.filter((p) =>
  METHODS.every((m) => {
    const s = p.methods[m.key].speedup;
    return typeof s === "number" && Number.isFinite(s) && s > 0;
  })
);

const cohortMedians: Record<MethodKey, number | null> = {
  baseline_static: medianOf(cohort.map((p) => p.methods.baseline_static.speedup as number)),
  baseline_random_fuzz: medianOf(cohort.map((p) => p.methods.baseline_random_fuzz.speedup as number)),
  worstcase_duel: medianOf(cohort.map((p) => p.methods.worstcase_duel.speedup as number)),
};

const cohortYBounds = logBounds(
  cohort.flatMap((p) => METHODS.map((m) => p.methods[m.key].speedup as number))
);

const passCounts: Record<MethodKey, { passed: number; total: number }> = {
  baseline_static: { passed: 0, total: benchmarkData.problems.length },
  baseline_random_fuzz: { passed: 0, total: benchmarkData.problems.length },
  worstcase_duel: { passed: 0, total: benchmarkData.problems.length },
};
for (const p of benchmarkData.problems) {
  for (const m of METHODS) {
    if (p.methods[m.key].equivalence_passed) passCounts[m.key].passed += 1;
  }
}

function shortProblemLabel(id: string): string {
  return id.replace(/^p0?(\d+)_/, "P$1 ");
}

// ---------------------------------------------------------------------------
// Donut
// ---------------------------------------------------------------------------

function PassDonut({
  label,
  color,
  passed,
  total,
  revealed,
  animate,
}: {
  label: string;
  color: string;
  passed: number;
  total: number;
  revealed: boolean;
  animate: boolean;
}) {
  const data = revealed
    ? [
        { name: "Pass", value: passed },
        { name: "Fail", value: total - passed },
      ]
    : [{ name: "Pending", value: 1 }];

  return (
    <div
      className="flex items-center gap-4 rounded border border-arena-border bg-arena-bg p-3"
      role="img"
      aria-label={
        revealed
          ? `${label}: ${passed} of ${total} problems passed differential equivalence`
          : `${label}: pending reveal`
      }
    >
      <div className="relative h-[104px] w-[104px] shrink-0">
        <PieChart width={104} height={104} key={revealed ? "on" : "off"}>
          <Pie
            data={data}
            dataKey="value"
            innerRadius={34}
            outerRadius={50}
            startAngle={90}
            endAngle={-270}
            stroke="none"
            isAnimationActive={animate && revealed}
            animationDuration={900}
          >
            {data.map((d) => (
              <Cell
                key={d.name}
                fill={d.name === "Pass" ? color : d.name === "Fail" ? "#F43F5E" : "#1A222E"}
                fillOpacity={d.name === "Fail" ? 0.55 : 1}
              />
            ))}
          </Pie>
        </PieChart>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center font-mono tabular-nums">
          <span className="text-base font-semibold text-slate-50">
            {revealed ? `${passed}/${total}` : "—"}
          </span>
          <span className="text-[10px] text-slate-500">
            {revealed ? `${((passed / total) * 100).toFixed(1)}%` : "pending"}
          </span>
        </div>
      </div>
      <div className="min-w-0 font-mono text-[11px]">
        <div className="font-semibold" style={{ color }}>
          {label}
        </div>
        <div className="mt-1 text-slate-400">Differential equivalence pass</div>
        <div className="mt-0.5 text-slate-500">
          <span className="text-arena-red">{revealed ? total - passed : "—"}</span> failed or unavailable
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AnimatedDemoPage() {
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [runId, setRunId] = useState(0);
  const elapsedRef = useRef(0);

  // Respect prefers-reduced-motion: jump straight to the final state.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) {
      setReduced(true);
      elapsedRef.current = TOTAL_MS;
      setElapsed(TOTAL_MS);
      setPlaying(false);
    }
  }, []);

  // rAF-driven timeline; cleaned up on pause, replay, and unmount.
  useEffect(() => {
    if (!playing || reduced) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      const next = Math.min(TOTAL_MS, elapsedRef.current + dt);
      elapsedRef.current = next;
      setElapsed(next);
      if (next >= TOTAL_MS) {
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, reduced, runId]);

  const replay = useCallback(() => {
    const start = reduced ? TOTAL_MS : 0;
    elapsedRef.current = start;
    setElapsed(start);
    setPlaying(!reduced);
    setRunId((v) => v + 1);
  }, [reduced]);

  const togglePlay = useCallback(() => {
    if (elapsedRef.current >= TOTAL_MS) {
      replay();
      return;
    }
    setPlaying((p) => !p);
  }, [replay]);

  const stage = STAGE_STARTS.filter((s) => elapsed >= s).length;
  const finished = elapsed >= TOTAL_MS;

  // Progressive curve reveal: points appear one by one while their stage draws.
  const beforeCount =
    stage < 2
      ? 0
      : stage > 2
        ? beforeSeries.length
        : Math.min(
            beforeSeries.length,
            Math.ceil(((elapsed - STAGE_STARTS[1]) / CURVE_DRAW_MS) * beforeSeries.length)
          );
  const afterCount =
    stage < 4
      ? 0
      : stage > 4
        ? afterSeries.length
        : Math.min(
            afterSeries.length,
            Math.ceil(((elapsed - STAGE_STARTS[3]) / CURVE_DRAW_MS) * afterSeries.length)
          );

  const lineData = useMemo(() => {
    const beforeMap = new Map(beforeSeries.slice(0, beforeCount).map((p) => [p.n, p.ms]));
    const afterMap = new Map(afterSeries.slice(0, afterCount).map((p) => [p.n, p.ms]));
    return lineNs.map((n) => ({
      n,
      before: beforeMap.get(n) ?? null,
      after: afterMap.get(n) ?? null,
    }));
  }, [beforeCount, afterCount]);

  const barData = useMemo(
    () =>
      cohort.map((p) => ({
        label: shortProblemLabel(p.id),
        title: p.title,
        baseline_static: stage >= 3 ? p.methods.baseline_static.speedup : null,
        baseline_random_fuzz: stage >= 4 ? p.methods.baseline_random_fuzz.speedup : null,
        worstcase_duel: stage >= 5 ? p.methods.worstcase_duel.speedup : null,
      })),
    [stage]
  );

  const animate = !reduced;
  const redAttack = replayRound.redAttack;
  const bluePatch = replayRound.bluePatch;

  const stepperPct = Math.min(100, (elapsed / TOTAL_MS) * 100);

  return (
    <div className="flex min-h-screen flex-col bg-arena-bg text-slate-100">
      {/* Header strip */}
      <header className="sticky top-0 z-40 border-b border-arena-border bg-arena-bg/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <WorstCaseMonogram />
              <span className="text-sm font-semibold tracking-tight text-slate-50">WorstCaseDuel</span>
            </Link>
            <span className="text-slate-700">/</span>
            <h1 className="text-sm font-semibold tracking-tight text-slate-50">
              Animated Demo · Zero API Calls
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded border border-arena-emerald/40 bg-arena-emerald/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.04em] text-arena-emerald">
              <Database className="h-3 w-3" />
              Saved snapshot data
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Pause animation" : finished ? "Replay animation" : "Play animation"}
              className="inline-flex h-9 items-center gap-1.5 rounded border border-arena-border bg-arena-surface px-3 font-mono text-[11px] text-slate-200 transition-colors hover:border-arena-borderStrong hover:bg-arena-elevated"
            >
              {playing ? (
                <Pause className="h-3.5 w-3.5 text-arena-amber" />
              ) : (
                <Play className="h-3.5 w-3.5 text-arena-blue" />
              )}
              {playing ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              onClick={replay}
              aria-label="Restart animation from the beginning"
              className="inline-flex h-9 items-center gap-1.5 rounded bg-arena-blue px-3.5 font-mono text-xs font-semibold text-arena-bg transition-colors hover:bg-sky-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Replay
            </button>
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded border border-arena-border bg-arena-surface px-3 font-mono text-[11px] text-slate-200 transition-colors hover:border-arena-borderStrong hover:bg-arena-elevated"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-arena-blue" />
              <span className="hidden sm:inline">Back to Arena</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-4 px-4 py-4">
        {/* Progress stepper */}
        <section
          aria-label="Animation progress"
          className="rounded-md border border-arena-border bg-arena-surface p-3.5"
        >
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {STAGE_LABELS.map((label, i) => {
              const n = i + 1;
              const done = stage > n || (n === 5 && stage >= 5);
              const active = stage === n && n < 5;
              return (
                <li
                  key={label}
                  aria-current={active ? "step" : undefined}
                  className={`flex items-center gap-2 rounded border px-2.5 py-1.5 font-mono text-[11px] ${
                    done
                      ? "border-arena-emerald/40 bg-arena-emerald/[0.06] text-arena-emerald"
                      : active
                        ? "border-arena-blue/50 bg-arena-blue/[0.08] text-arena-blue"
                        : "border-arena-border bg-arena-bg text-slate-500"
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] tabular-nums ${
                      done
                        ? "border-arena-emerald bg-arena-emerald text-arena-bg"
                        : active
                          ? "border-arena-blue animate-pulse"
                          : "border-arena-borderStrong"
                    }`}
                  >
                    {done ? <Check className="h-2.5 w-2.5" /> : n}
                  </span>
                  <span className="truncate">{label}</span>
                </li>
              );
            })}
          </ol>
          <div
            className="mt-3 h-px w-full bg-arena-border"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(stepperPct)}
            aria-label="Demo timeline progress"
          >
            <div className="h-px bg-arena-blue" style={{ width: `${stepperPct}%` }} />
          </div>
        </section>

        {/* Narrative cards */}
        <section aria-label="Red Blue narrative" className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="min-h-[150px] rounded-md border border-arena-border bg-arena-surface p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-arena-red">
              <Swords className="h-3.5 w-3.5" />
              Stage 1 · Red Team attack
            </div>
            {stage >= 1 ? (
              <div className="mt-2 space-y-2 text-xs">
                <div className="font-mono text-[11px] text-slate-200">
                  {redAttack.vulnerabilityType.replace(/`/g, "")}
                </div>
                <p className="leading-relaxed text-slate-400">{redAttack.attackSummary}</p>
                <pre className="overflow-x-auto rounded border border-arena-border bg-arena-bg p-2 font-mono text-[11px] leading-relaxed text-slate-300">
                  {redAttack.generatorCode}
                </pre>
              </div>
            ) : (
              <p className="mt-3 font-mono text-[11px] text-slate-500">Waiting for Red Team…</p>
            )}
          </div>

          <div className="min-h-[150px] rounded-md border border-arena-border bg-arena-surface p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-arena-blue">
              <Wrench className="h-3.5 w-3.5" />
              Stage 3 · Blue Team patch
            </div>
            {stage >= 3 ? (
              <div className="mt-2 space-y-2 text-xs">
                <div className="font-mono text-[11px] text-slate-200">{bluePatch.dataStructureUsed}</div>
                <p className="leading-relaxed text-slate-400">{bluePatch.algorithmChange}</p>
                <div className="font-mono text-[11px] text-slate-500">
                  expected {bluePatch.expectedComplexity}
                </div>
              </div>
            ) : (
              <p className="mt-3 font-mono text-[11px] text-slate-500">Waiting for Blue Team…</p>
            )}
          </div>

          <div
            className="min-h-[150px] rounded-md border border-arena-border bg-arena-surface p-3.5"
            aria-live="polite"
          >
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-arena-emerald">
              <Gauge className="h-3.5 w-3.5" />
              Stage 5 · Verdict
            </div>
            {stage >= 5 ? (
              <div className="mt-2 space-y-2 font-mono tabular-nums">
                <div className="text-2xl font-semibold tracking-tight text-arena-blue">
                  {formatSpeedup(replaySpeedup)}
                </div>
                <div className="text-[11px] text-slate-400">
                  <span className="normal-case">α</span>{" "}
                  <span className="text-arena-red">{formatAlpha(replayRound.beforeFit.alpha)}</span>
                  <span className="mx-1 text-slate-600">→</span>
                  <span className="text-arena-blue">{formatAlpha(replayRound.afterFit.alpha)}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded border border-arena-emerald/40 bg-arena-emerald/10 px-2 py-0.5 text-[10px] uppercase text-arena-emerald">
                  <ShieldCheck className="h-3 w-3" />
                  Equivalence {replayRound.equivalence.passed ? "passed" : "failed"}{" "}
                  {replayRound.equivalence.passedCases}/{replayRound.equivalence.totalCases}
                </div>
              </div>
            ) : (
              <p className="mt-3 font-mono text-[11px] text-slate-500">Verdict pending…</p>
            )}
          </div>
        </section>

        {/* Combined charts */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* LINE */}
          <section
            aria-label="Runtime curve, original versus optimized"
            className="overflow-hidden rounded-md border border-arena-border bg-arena-surface xl:col-span-4"
          >
            <div className="border-b border-arena-border bg-arena-elevated px-4 py-2.5">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-200">
                Runtime Curve · Time (ms) vs Input Scale N
              </h2>
            </div>
            <div
              className="h-[300px] bg-arena-bg/40 px-2 pb-2 pt-3"
              role="img"
              aria-label={`Log-log line chart of execution time versus input size. Original alpha ${formatAlpha(
                replayRound.beforeFit.alpha
              )}, optimized alpha ${formatAlpha(replayRound.afterFit.alpha)}.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={lineData} margin={{ top: 10, right: 18, left: 6, bottom: 22 }}>
                  <CartesianGrid stroke="#1A222E" strokeDasharray="2 2" />
                  <XAxis
                    dataKey="n"
                    type="number"
                    scale="log"
                    domain={[lineNs[0], lineNs[lineNs.length - 1]]}
                    ticks={lineNs}
                    tickFormatter={formatTick}
                    stroke="#64748B"
                    tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "var(--font-jetbrains)" }}
                    axisLine={{ stroke: "#1A222E" }}
                    tickLine={{ stroke: "#1A222E" }}
                    label={{
                      value: "Input scale N (log)",
                      position: "insideBottom",
                      offset: -14,
                      fill: "#94A3B8",
                      fontSize: 10,
                      fontFamily: "var(--font-jetbrains)",
                    }}
                  />
                  <YAxis
                    scale="log"
                    domain={[lineYBounds.lo, lineYBounds.hi]}
                    ticks={lineYBounds.ticks}
                    tickFormatter={formatTick}
                    allowDataOverflow
                    stroke="#64748B"
                    tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "var(--font-jetbrains)" }}
                    axisLine={{ stroke: "#1A222E" }}
                    tickLine={{ stroke: "#1A222E" }}
                    width={48}
                    label={{
                      value: "Time ms (log)",
                      angle: -90,
                      position: "insideLeft",
                      offset: 4,
                      fill: "#94A3B8",
                      fontSize: 10,
                      fontFamily: "var(--font-jetbrains)",
                    }}
                  />
                  <Tooltip
                    cursor={{ stroke: "#2A3546", strokeDasharray: "3 3" }}
                    formatter={(value: unknown, name: unknown) => [
                      typeof value === "number" ? `${value.toFixed(2)} ms` : "—",
                      String(name),
                    ]}
                    labelFormatter={(label: unknown) => `N = ${Number(label).toLocaleString()}`}
                    contentStyle={{
                      backgroundColor: "#0A0D12",
                      borderColor: "#2A3546",
                      borderRadius: "4px",
                      fontFamily: "var(--font-jetbrains)",
                      fontSize: "12px",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="before"
                    name="Original (Red attack)"
                    stroke="#F43F5E"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: "#F43F5E", stroke: "#0A0D12", strokeWidth: 1 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="after"
                    name="Blue optimized"
                    stroke="#38BDF8"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: "#38BDF8", stroke: "#0A0D12", strokeWidth: 1 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1.5 border-t border-arena-border px-4 py-2.5 font-mono text-[11px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="text-arena-red">
                  Original <span className="normal-case">α</span>{" "}
                  {stage >= 2 ? formatAlpha(replayRound.beforeFit.alpha) : "—"}
                </span>
                <span className="text-arena-blue">
                  Optimized <span className="normal-case">α</span>{" "}
                  {stage >= 4 ? formatAlpha(replayRound.afterFit.alpha) : "—"}
                </span>
              </div>
              <div className="text-[10px] text-slate-500">
                Source: saved replay round {replayRound.round} of preset{" "}
                <span className="text-slate-400">{replayPreset.id}</span>, not the 12-problem benchmark.
              </div>
            </div>
          </section>

          {/* BAR */}
          <section
            aria-label="Per-problem speedup by method"
            className="overflow-hidden rounded-md border border-arena-border bg-arena-surface xl:col-span-5"
          >
            <div className="border-b border-arena-border bg-arena-elevated px-4 py-2.5">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-200">
                Speedup per Problem · Common Cohort (log scale)
              </h2>
            </div>
            <div
              className="h-[300px] bg-arena-bg/40 px-2 pb-2 pt-3"
              role="img"
              aria-label={`Grouped bar chart of speedup on a log scale for ${cohort.length} problems comparing Baseline Static, Random Fuzz and WorstCaseDuel.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="#1A222E" strokeDasharray="2 2" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#64748B"
                    interval={0}
                    tick={{ fill: "#CBD5E1", fontSize: 10, fontFamily: "var(--font-jetbrains)" }}
                    axisLine={{ stroke: "#1A222E" }}
                    tickLine={{ stroke: "#1A222E" }}
                  />
                  <YAxis
                    scale="log"
                    domain={[cohortYBounds.lo, cohortYBounds.hi]}
                    ticks={cohortYBounds.ticks}
                    tickFormatter={(v: number) => `${formatTick(v)}×`}
                    allowDataOverflow
                    stroke="#64748B"
                    tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "var(--font-jetbrains)" }}
                    axisLine={{ stroke: "#1A222E" }}
                    tickLine={{ stroke: "#1A222E" }}
                    width={48}
                  />
                  <Tooltip
                    cursor={{ fill: "#161D29", opacity: 0.6 }}
                    formatter={(value: unknown) =>
                      typeof value === "number" ? `${value.toFixed(2)}×` : "—"
                    }
                    labelFormatter={(label: unknown, payload: ReadonlyArray<{ payload?: { title?: string } }>) =>
                      payload?.[0]?.payload?.title ?? String(label)
                    }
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
                      paddingTop: "4px",
                    }}
                  />
                  {METHODS.map((m) => (
                    <Bar
                      key={m.key}
                      dataKey={m.key}
                      name={m.label}
                      fill={m.color}
                      radius={[2, 2, 0, 0]}
                      maxBarSize={14}
                      isAnimationActive={animate}
                      animationDuration={800}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1.5 border-t border-arena-border px-4 py-2.5 font-mono text-[11px] tabular-nums">
              <div className="grid grid-cols-3 gap-2">
                {METHODS.map((m) => (
                  <div key={m.key} className="rounded border border-arena-border bg-arena-bg px-2 py-1.5">
                    <div className="text-[10px] uppercase tracking-[0.04em] text-slate-500">
                      {m.label} median
                    </div>
                    <div className="mt-0.5 text-sm font-semibold" style={{ color: m.color }}>
                      {stage >= m.revealStage ? formatSpeedup(cohortMedians[m.key]) : "—"}
                    </div>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-500">
                Cohort: {cohort.length} of {benchmarkData.problems.length} problems where all three methods
                produced a measured speedup. Medians computed from the snapshot.
              </div>
            </div>
          </section>

          {/* DONUT */}
          <section
            aria-label="Equivalence pass rate by method"
            className="overflow-hidden rounded-md border border-arena-border bg-arena-surface xl:col-span-3"
          >
            <div className="border-b border-arena-border bg-arena-elevated px-4 py-2.5">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-200">
                Equivalence Pass · out of {benchmarkData.problems.length}
              </h2>
            </div>
            <div className="space-y-2.5 p-3">
              {METHODS.map((m) => (
                <PassDonut
                  key={m.key}
                  label={m.label}
                  color={m.color}
                  passed={passCounts[m.key].passed}
                  total={passCounts[m.key].total}
                  revealed={stage >= m.revealStage}
                  animate={animate}
                />
              ))}
            </div>
          </section>
        </div>

        {/* Honest footnote */}
        <footer className="rounded-md border border-arena-amber/30 bg-arena-amber/[0.06] px-4 py-3 text-xs leading-relaxed text-slate-300">
          <p className="font-mono font-semibold text-arena-amber">
            Replay of a saved snapshot. Pilot run, single trial, unequal model budgets. Not a live API call.
          </p>
          <p className="mt-1 text-slate-400">
            Benchmark data: <code className="font-mono text-slate-300">web/src/data/benchmark-results.json</code>{" "}
            generated {benchmarkData.generated_at} with Red {benchmarkData.models.red_team} and Blue{" "}
            {benchmarkData.models.blue_team}. This page makes no network or API requests.
          </p>
        </footer>
      </main>
    </div>
  );
}
