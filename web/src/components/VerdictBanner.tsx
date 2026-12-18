"use client";

import React from "react";
import { Activity, CheckCircle2, Cpu, Gauge, ShieldAlert, XCircle } from "lucide-react";
import type { DuelRound } from "@/lib/types";

interface VerdictBannerProps {
  round: DuelRound | null;
  isRunning: boolean;
}

function formatMs(ms: number | null | undefined, tle?: boolean): string {
  if (tle) return "TLE (>1500ms)";
  if (ms === null || ms === undefined) return "—";
  if (ms >= 100) return `${ms.toFixed(0)}ms`;
  if (ms >= 10) return `${ms.toFixed(1)}ms`;
  return `${ms.toFixed(2)}ms`;
}

function formatAlpha(alpha: number | null | undefined): string {
  if (alpha === null || alpha === undefined) return "—";
  return alpha.toFixed(2);
}

function formatR2(r2: number | null | undefined): string {
  if (r2 === null || r2 === undefined) return "—";
  return r2.toFixed(3);
}

export function VerdictBanner({ round, isRunning }: VerdictBannerProps) {
  const speedupStr =
    round?.speedup !== null && round?.speedup !== undefined
      ? round.speedup >= 100
        ? `${round.speedup.toFixed(0)}×`
        : `${round.speedup.toFixed(1)}×`
      : "—";

  const beforeMaxPoint = round?.beforePoints[round.beforePoints.length - 1];
  const afterMaxPoint = round?.afterPoints[round.afterPoints.length - 1];

  const maxNLabel = beforeMaxPoint?.n ?? afterMaxPoint?.n ?? null;
  const beforeTimingLabel = formatMs(
    beforeMaxPoint?.time_ms ?? round?.beforeFit.maxOkMs,
    beforeMaxPoint?.status === "TLE" || round?.beforeFit.tleTriggered
  );
  const afterTimingLabel = formatMs(
    afterMaxPoint?.time_ms ?? round?.afterFit.maxOkMs,
    afterMaxPoint?.status === "TLE" || round?.afterFit.tleTriggered
  );

  const eq = round?.equivalence;
  const eqPassed = eq?.passed === true;
  const eqFailed = eq?.passed === false;

  return (
    <section
      aria-label="Physical Verdict Telemetry"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* Card 1: Verified Speedup */}
      <div className="flex flex-col justify-between rounded-md border border-arena-border bg-arena-surface p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.05em] text-slate-400">
            Verified Speedup
          </span>
          <Gauge className="h-3.5 w-3.5 text-arena-blue" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-arena-blue">
            {speedupStr}
          </span>
          {round?.beforeFit.tleTriggered && !round.afterFit.tleTriggered && (
            <span className="rounded border border-arena-amber/40 bg-arena-amber/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-arena-amber">
              TLE Resolved
            </span>
          )}
        </div>
        <div className="mt-2 truncate font-mono text-[11px] tabular-nums text-slate-400">
          {round ? (
            <>
              <span className="text-arena-red">{beforeTimingLabel}</span>
              <span className="mx-1.5 text-slate-600">→</span>
              <span className="text-arena-blue">{afterTimingLabel}</span>
              {maxNLabel !== null && (
                <span className="ml-1.5 text-slate-500">@ N={maxNLabel.toLocaleString()}</span>
              )}
            </>
          ) : isRunning ? (
            "Measuring physical wall-clock..."
          ) : (
            "Awaiting duel telemetry"
          )}
        </div>
      </div>

      {/* Card 2: Empirical Complexity Exponent */}
      <div className="flex flex-col justify-between rounded-md border border-arena-border bg-arena-surface p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.05em] text-slate-400">
            Empirical Complexity (<span className="normal-case">α</span>)
          </span>
          <Activity className="h-3.5 w-3.5 text-arena-red" />
        </div>
        <div className="mt-2 flex items-baseline gap-2 font-mono text-2xl font-semibold tabular-nums tracking-tight">
          <span className="text-arena-red">{formatAlpha(round?.beforeFit.alpha)}</span>
          <span className="text-base text-slate-600">→</span>
          <span className="text-arena-blue">{formatAlpha(round?.afterFit.alpha)}</span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-slate-400">
          <span className="truncate">
            {round
              ? `${round.beforeFit.estimatedClass} → ${round.afterFit.estimatedClass}`
              : "Log-log OLS regression"}
          </span>
          <span className="shrink-0 text-slate-500">
            R² {formatR2(round?.beforeFit.r2)}/{formatR2(round?.afterFit.r2)}
          </span>
        </div>
      </div>

      {/* Card 3: Differential Equivalence Oracle */}
      <div className="flex flex-col justify-between rounded-md border border-arena-border bg-arena-surface p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.05em] text-slate-400">
            Differential Equivalence Oracle
          </span>
          {eqPassed ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-arena-emerald" />
          ) : eqFailed ? (
            <XCircle className="h-3.5 w-3.5 text-arena-red" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 text-slate-500" />
          )}
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span
            className={`font-mono text-2xl font-semibold tracking-tight ${
              eqPassed
                ? "text-arena-emerald"
                : eqFailed
                  ? "text-arena-red"
                  : "text-slate-400"
            }`}
          >
            {eqPassed ? "PASSED" : eqFailed ? "FAILED" : isRunning ? "CHECKING" : "IDLE"}
          </span>
          {round?.retriedFromEquivalence && (
            <span className="rounded border border-arena-amber/40 bg-arena-amber/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-arena-amber">
              1× Repaired
            </span>
          )}
        </div>
        <div className="mt-2 truncate font-mono text-[11px] tabular-nums text-slate-400">
          {eq ? (
            <>
              <span className={eqPassed ? "text-arena-emerald" : "text-arena-red"}>
                {eq.passedCases}/{eq.totalCases}
              </span>{" "}
              <span className="text-slate-500">cases · Edge + Random + Red</span>
            </>
          ) : (
            "3-layer deep-cloned differential test"
          )}
        </div>
      </div>

      {/* Card 4: Active Data Structure Swap */}
      <div className="flex flex-col justify-between rounded-md border border-arena-border bg-arena-surface p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.05em] text-slate-400">
            Active Data Structure Swap
          </span>
          <Cpu className="h-3.5 w-3.5 text-arena-emerald" />
        </div>
        <div
          className="mt-2 truncate font-mono text-base font-semibold tracking-tight text-slate-50"
          title={round?.bluePatch.dataStructureUsed ?? ""}
        >
          {round?.bluePatch.dataStructureUsed ?? "—"}
        </div>
        <div
          className="mt-2 line-clamp-2 font-mono text-[11px] leading-snug text-slate-400"
          title={round?.bluePatch.algorithmChange ?? ""}
        >
          {round?.bluePatch.algorithmChange ?? "Awaiting Blue Team architectural patch"}
        </div>
      </div>
    </section>
  );
}
