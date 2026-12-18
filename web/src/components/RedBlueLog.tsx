"use client";

import React, { useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  ShieldCheck,
  Swords,
  Wrench,
  XCircle,
} from "lucide-react";
import type { DuelProgressEvent } from "@/lib/duel-runner";
import type { DuelRound } from "@/lib/types";

interface RedBlueLogProps {
  rounds: DuelRound[];
  selectedRoundIndex: number;
  onSelectRound: (index: number) => void;
  isRunning: boolean;
  liveProgress: DuelProgressEvent | null;
}

function statusBadge(status: DuelRound["status"]) {
  switch (status) {
    case "blue_won":
      return {
        label: "BLUE WON",
        className: "border-arena-emerald/40 bg-arena-emerald/10 text-arena-emerald",
      };
    case "equivalence_failed":
      return {
        label: "EQUIVALENCE FAILED",
        className: "border-arena-red/40 bg-arena-red/10 text-arena-red",
      };
    case "no_improvement":
      return {
        label: "NO IMPROVEMENT",
        className: "border-arena-amber/40 bg-arena-amber/10 text-arena-amber",
      };
    default:
      return {
        label: "ERROR",
        className: "border-arena-red/40 bg-arena-red/10 text-arena-red",
      };
  }
}

export function RedBlueLog({
  rounds,
  selectedRoundIndex,
  onSelectRound,
  isRunning,
  liveProgress,
}: RedBlueLogProps) {
  const [expandedGenerators, setExpandedGenerators] = useState<Record<number, boolean>>({});
  const [copiedRound, setCopiedRound] = useState<number | null>(null);

  const toggleGenerator = (roundNumber: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedGenerators((prev) => ({
      ...prev,
      [roundNumber]: !prev[roundNumber],
    }));
  };

  const handleCopyGenerator = async (roundNumber: number, code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      setCopiedRound(roundNumber);
      setTimeout(() => setCopiedRound(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section
      aria-label="Red-Blue Adversarial Duel Timeline"
      className="flex flex-col overflow-hidden rounded-md border border-arena-border bg-arena-surface"
    >
      <div className="flex items-center justify-between border-b border-arena-border bg-arena-elevated px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Swords className="h-3.5 w-3.5 text-arena-red" />
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-200">
            Red-Blue Adversarial Duel Log
          </h2>
        </div>
        <span className="font-mono text-[10px] tabular-nums uppercase text-slate-400">
          {rounds.length} Round{rounds.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="max-h-[420px] space-y-3 overflow-y-auto p-3">
        {/* Live Progress Card */}
        {isRunning && liveProgress && (
          <div className="rounded border border-arena-blue/40 bg-arena-blue/[0.06] p-3">
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold text-arena-blue">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                ROUND {liveProgress.round}/{liveProgress.maxRounds} ·{" "}
                {liveProgress.phase.replace(/_/g, " ").toUpperCase()}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-300">{liveProgress.message}</p>
          </div>
        )}

        {rounds.length === 0 && !isRunning && (
          <div className="flex flex-col items-center justify-center rounded border border-dashed border-arena-border py-10 text-center">
            <p className="font-mono text-xs text-slate-400">No adversarial rounds executed yet.</p>
            <p className="mt-1 text-[11px] text-slate-500">
              Click <span className="text-arena-blue">Start Duel</span> to attack &amp; optimize this target.
            </p>
          </div>
        )}

        {rounds.map((round, idx) => {
          const isSelected = idx === selectedRoundIndex;
          const badge = statusBadge(round.status);
          const isGenOpen = Boolean(expandedGenerators[round.round]);

          return (
            <div
              key={round.round}
              onClick={() => onSelectRound(idx)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectRound(idx);
                }
              }}
              className={`cursor-pointer rounded border p-3 transition-colors ${
                isSelected
                  ? "border-arena-borderStrong bg-arena-bg"
                  : "border-arena-border bg-arena-bg/50 hover:border-arena-borderStrong/70"
              }`}
            >
              {/* Round Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-arena-border pb-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-100">
                    ROUND 0{round.round}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  {round.speedup !== null && (
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-arena-blue">
                      {round.speedup >= 100
                        ? `${round.speedup.toFixed(0)}×`
                        : `${round.speedup.toFixed(1)}×`}
                    </span>
                  )}
                </div>

                <div className="font-mono text-[10px] text-slate-500">
                  <span className="text-rose-400/90">{round.redAttack.modelUsed}</span>
                  <span className="mx-1">vs</span>
                  <span className="text-sky-400/90">{round.bluePatch.modelUsed}</span>
                </div>
              </div>

              <div className="mt-2.5 space-y-2.5 text-xs">
                {/* 1. Red Team Attack */}
                <div className="border-l-2 border-arena-red pl-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.04em] text-arena-red">
                      Red Attack · {round.redAttack.vulnerabilityType}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-400">
                      α={round.beforeFit.alpha !== null ? round.beforeFit.alpha.toFixed(2) : "—"} (
                      {round.beforeFit.estimatedClass})
                    </span>
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-300">{round.redAttack.attackSummary}</p>

                  {/* Collapsible Generator Code */}
                  <div className="mt-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => toggleGenerator(round.round, e)}
                        className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 hover:text-slate-200"
                      >
                        {isGenOpen ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronRight className="h-3 w-3" />
                        )}
                        {isGenOpen ? "Hide Adversarial Generator" : "Inspect Adversarial Generator"}
                      </button>

                      {isGenOpen && (
                        <button
                          type="button"
                          onClick={(e) =>
                            handleCopyGenerator(round.round, round.redAttack.generatorCode, e)
                          }
                          className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500 hover:text-slate-200"
                        >
                          {copiedRound === round.round ? (
                            <>
                              <Check className="h-2.5 w-2.5 text-arena-emerald" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-2.5 w-2.5" />
                              Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {isGenOpen && (
                      <pre
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1.5 max-h-44 overflow-auto rounded border border-arena-border bg-arena-surface p-2 font-mono text-[11px] leading-relaxed text-slate-300"
                      >
                        {round.redAttack.generatorCode}
                      </pre>
                    )}
                  </div>
                </div>

                {/* 2. Physical Oracle & 3-Layer Equivalence */}
                <div
                  className={`border-l-2 pl-2.5 ${
                    round.equivalence.passed ? "border-arena-emerald" : "border-arena-amber"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.04em] text-arena-emerald">
                      {round.equivalence.passed ? (
                        <ShieldCheck className="h-3 w-3 text-arena-emerald" />
                      ) : (
                        <XCircle className="h-3 w-3 text-arena-red" />
                      )}
                      Physical Oracle &amp; 3-Layer Equivalence
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-400">
                      {round.equivalence.passedCases}/{round.equivalence.totalCases} passed
                    </span>
                  </div>

                  {round.equivalence.passed ? (
                    <div className="mt-1 space-y-1 font-mono text-[11px] tabular-nums text-slate-400">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1 text-arena-emerald">
                          <CheckCircle2 className="h-3 w-3" />
                          Edge + Random + Scaled Red verified
                        </span>
                        {round.retriedFromEquivalence && (
                          <span className="text-arena-amber">Auto-repaired via 1× retry</span>
                        )}
                      </div>
                      {round.beforePoints.some((p) => p.status === "SKIPPED") && (
                        <div className="text-[10px] text-slate-500">
                          Baseline skipped larger scales after TLE:{" "}
                          {round.beforePoints
                            .filter((p) => p.status === "SKIPPED")
                            .map((p) => `N=${p.n.toLocaleString()}`)
                            .join(", ")}
                        </div>
                      )}
                      {round.afterPoints.some((p) => p.status === "ERROR") && (
                        <div className="rounded border border-arena-red/30 bg-arena-red/[0.08] px-2 py-1 text-[10px] text-rose-300">
                          Optimized patch threw a runtime error at large scale (
                          {round.afterPoints
                            .filter((p) => p.status === "ERROR")
                            .map((p) => `N=${p.n.toLocaleString()}${p.error ? `: ${p.error}` : ""}`)
                            .join("; ")}
                          ) — disqualified from win.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-1.5 rounded border border-arena-red/30 bg-arena-red/[0.08] p-2 font-mono text-[11px] text-rose-200">
                      <div className="font-semibold text-arena-red">
                        Counterexample on [{round.equivalence.firstCounterexample?.layer ?? "unknown"}]
                        layer
                      </div>
                      {round.equivalence.firstCounterexample?.inputSummary && (
                        <div className="mt-1 truncate text-slate-300">
                          in: {round.equivalence.firstCounterexample.inputSummary}
                        </div>
                      )}
                      {round.equivalence.firstCounterexample?.error ? (
                        <div className="mt-0.5 text-rose-300">
                          err: {round.equivalence.firstCounterexample.error}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-slate-300">
                          expected: {round.equivalence.firstCounterexample?.expectedSummary} · got:{" "}
                          {round.equivalence.firstCounterexample?.actualSummary}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 3. Blue Team Patch Rationale */}
                <div className="border-l-2 border-arena-blue pl-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.04em] text-arena-blue">
                      <Wrench className="h-3 w-3" />
                      Blue Patch · {round.bluePatch.dataStructureUsed}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-arena-blue">
                      α={round.afterFit.alpha !== null ? round.afterFit.alpha.toFixed(2) : "—"} (
                      {round.bluePatch.expectedComplexity})
                    </span>
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-300">{round.bluePatch.rationale}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
