"use client";

import React, { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BenchPoint, DuelRound } from "@/lib/types";

interface ComplexityChartProps {
  round: DuelRound | null;
  tleThresholdMs?: number;
}

interface ChartDatum {
  n: number;
  beforeMs: number | null;
  beforePlot: number | null;
  beforeStatus: BenchPoint["status"] | null;
  afterMs: number | null;
  afterPlot: number | null;
  afterStatus: BenchPoint["status"] | null;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
  tleThresholdMs: number;
}

function formatMsShort(ms: number | null, status: BenchPoint["status"] | null, tleMs: number): string {
  if (status === "TLE") return `TLE (>${tleMs}ms)`;
  if (status === "SKIPPED") return "Skipped (after TLE)";
  if (status === "ERROR") return "ERROR";
  if (ms === null) return "—";
  if (ms >= 100) return `${ms.toFixed(0)} ms`;
  if (ms >= 10) return `${ms.toFixed(1)} ms`;
  return `${ms.toFixed(2)} ms`;
}

function TelemetryTooltip({ active, payload, tleThresholdMs }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;

  const beforeRef =
    row.beforeStatus === "TLE"
      ? tleThresholdMs
      : row.beforeStatus === "OK"
        ? row.beforeMs
        : null;
  const pointSpeedup =
    beforeRef !== null &&
    row.afterStatus === "OK" &&
    row.afterMs !== null &&
    row.afterMs >= 0.05
      ? beforeRef / row.afterMs
      : null;

  return (
    <div className="rounded border border-arena-borderStrong bg-arena-bg px-3 py-2 font-mono text-xs tabular-nums">
      <div className="mb-1.5 border-b border-arena-border pb-1 text-[11px] font-semibold text-slate-200">
        Input Scale N = {row.n.toLocaleString()}
      </div>
      <div className="space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-400">
            <span className="h-2 w-2 rounded-full bg-arena-red" />
            Original (Red Attack)
          </span>
          <span
            className={
              row.beforeStatus === "TLE"
                ? "font-semibold text-arena-amber"
                : row.beforeStatus === "SKIPPED"
                  ? "text-slate-500"
                  : "text-arena-red"
            }
          >
            {formatMsShort(row.beforeMs, row.beforeStatus, tleThresholdMs)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-400">
            <span className="h-2 w-2 rounded-full bg-arena-blue" />
            Blue Optimized
          </span>
          <span
            className={
              row.afterStatus === "ERROR"
                ? "font-semibold text-arena-red"
                : row.afterStatus === "SKIPPED"
                  ? "text-slate-500"
                  : "text-arena-blue"
            }
          >
            {formatMsShort(row.afterMs, row.afterStatus, tleThresholdMs)}
          </span>
        </div>

        {pointSpeedup !== null && (
          <div className="mt-1 flex items-center justify-between gap-4 border-t border-arena-border pt-1 text-[10px]">
            <span className="text-slate-500">Point Speedup</span>
            <span className="font-semibold text-arena-emerald">
              {row.beforeStatus === "TLE" ? "≥ " : ""}
              {pointSpeedup >= 100 ? `${pointSpeedup.toFixed(0)}×` : `${pointSpeedup.toFixed(1)}×`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ComplexityChart({ round, tleThresholdMs = 1500 }: ComplexityChartProps) {
  const [scaleMode, setScaleMode] = useState<"linear" | "log">("linear");

  const data = useMemo<ChartDatum[]>(() => {
    if (!round) return [];

    const byN = new Map<number, ChartDatum>();
    const ensure = (n: number): ChartDatum => {
      let existing = byN.get(n);
      if (!existing) {
        existing = {
          n,
          beforeMs: null,
          beforePlot: null,
          beforeStatus: null,
          afterMs: null,
          afterPlot: null,
          afterStatus: null,
        };
        byN.set(n, existing);
      }
      return existing;
    };

    for (const pt of round.beforePoints) {
      const d = ensure(pt.n);
      d.beforeMs = pt.time_ms;
      d.beforeStatus = pt.status;
      if (pt.status === "TLE") {
        d.beforePlot = tleThresholdMs;
      } else if (pt.status === "OK" && pt.time_ms !== null) {
        d.beforePlot = scaleMode === "log" ? Math.max(pt.time_ms, 0.05) : pt.time_ms;
      } else {
        // SKIPPED and ERROR are intentionally omitted from curve plots
        d.beforePlot = null;
      }
    }

    for (const pt of round.afterPoints) {
      const d = ensure(pt.n);
      d.afterMs = pt.time_ms;
      d.afterStatus = pt.status;
      if (pt.status === "TLE") {
        d.afterPlot = tleThresholdMs;
      } else if (pt.status === "OK" && pt.time_ms !== null) {
        d.afterPlot = scaleMode === "log" ? Math.max(pt.time_ms, 0.05) : pt.time_ms;
      } else {
        d.afterPlot = null;
      }
    }

    return Array.from(byN.values()).sort((a, b) => a.n - b.n);
  }, [round, scaleMode, tleThresholdMs]);

  const maxObserved = useMemo(() => {
    let maxVal = 0;
    for (const d of data) {
      if (d.beforePlot !== null) maxVal = Math.max(maxVal, d.beforePlot);
      if (d.afterPlot !== null) maxVal = Math.max(maxVal, d.afterPlot);
    }
    return maxVal;
  }, [data]);

  const showTleLine = maxObserved >= tleThresholdMs * 0.35 || round?.beforeFit.tleTriggered;

  return (
    <section
      aria-label="Execution Time Scaling Telemetry"
      className="overflow-hidden rounded-md border border-arena-border bg-arena-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-arena-border bg-arena-elevated px-4 py-2.5">
        <div>
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-200">
            Physical Timing Oracle · Scale N vs Time (ms)
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-3 font-mono text-[10px] text-slate-400 sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-arena-red" />
              Original
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-arena-blue" />
              Optimized
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t border-dashed border-arena-amber" />
              TLE {tleThresholdMs}ms
            </span>
          </div>

          <div className="inline-flex rounded border border-arena-border bg-arena-bg p-0.5">
            {(["linear", "log"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setScaleMode(m)}
                className={`rounded-sm px-2 py-0.5 font-mono text-[10px] uppercase transition-colors ${
                  scaleMode === m
                    ? "bg-arena-elevated text-slate-100"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="h-[268px] w-full bg-arena-bg/40 px-2 pb-2 pt-3">
        {data.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 10, right: 18, left: 4, bottom: 6 }}>
              <CartesianGrid stroke="#1A222E" strokeDasharray="2 2" vertical={false} />
              <XAxis
                dataKey="n"
                stroke="#64748B"
                tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "var(--font-jetbrains)" }}
                tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : String(v))}
                axisLine={{ stroke: "#1A222E" }}
                tickLine={{ stroke: "#1A222E" }}
              />
              <YAxis
                scale={scaleMode}
                domain={
                  scaleMode === "log"
                    ? [0.05, Math.max(tleThresholdMs * 1.15, maxObserved * 1.2)]
                    : [0, Math.max(Math.ceil((Math.max(maxObserved, showTleLine ? tleThresholdMs : 10) * 1.12)), 10)]
                }
                stroke="#64748B"
                tick={{ fill: "#94A3B8", fontSize: 10, fontFamily: "var(--font-jetbrains)" }}
                tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Number(v.toFixed(1))}`)}
                axisLine={{ stroke: "#1A222E" }}
                tickLine={{ stroke: "#1A222E" }}
                width={48}
              />
              <Tooltip
                content={<TelemetryTooltip tleThresholdMs={tleThresholdMs} />}
                cursor={{ stroke: "#2A3546", strokeDasharray: "3 3" }}
              />
              {showTleLine && (
                <ReferenceLine
                  y={tleThresholdMs}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  strokeWidth={1.25}
                  label={{
                    value: `TLE ${tleThresholdMs}ms`,
                    position: "insideTopRight",
                    fill: "#F59E0B",
                    fontSize: 10,
                    fontFamily: "var(--font-jetbrains)",
                  }}
                />
              )}
              <Line
                type="monotone"
                dataKey="beforePlot"
                name="Original (Red Attack)"
                stroke="#F43F5E"
                strokeWidth={2}
                dot={{ r: 3.5, fill: "#F43F5E", stroke: "#0A0D12", strokeWidth: 1 }}
                activeDot={{ r: 5, fill: "#F43F5E", stroke: "#F8FAFC", strokeWidth: 1.5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="afterPlot"
                name="Blue Optimized"
                stroke="#38BDF8"
                strokeWidth={2}
                dot={{ r: 3.5, fill: "#38BDF8", stroke: "#0A0D12", strokeWidth: 1 }}
                activeDot={{ r: 5, fill: "#38BDF8", stroke: "#F8FAFC", strokeWidth: 1.5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center font-mono text-xs text-slate-500">
            No wall-clock timing curve recorded yet.
          </div>
        )}
      </div>
    </section>
  );
}
