"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  FileDiff,
  Pencil,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { DuelMode, DuelRound, SupportedLanguage } from "@/lib/types";

export type CodePaneTab = "diff" | "original" | "optimized";

interface CodeDuelPaneProps {
  language: SupportedLanguage;
  mode: DuelMode;
  fnName: string;
  onFnNameChange: (next: string) => void;
  originalCode: string;
  onOriginalCodeChange: (next: string) => void;
  onResetToPreset: () => void;
  isModifiedFromPreset: boolean;
  activeRound: DuelRound | null;
  rounds: DuelRound[];
  selectedRoundIndex: number;
  onSelectRound: (index: number) => void;
  isRunning: boolean;
}

interface DiffOp {
  type: "equal" | "del" | "add";
  text: string;
}

interface SideBySideRow {
  leftLineNo: number | null;
  leftText: string;
  leftType: "equal" | "del" | "empty";
  rightLineNo: number | null;
  rightText: string;
  rightType: "equal" | "add" | "empty";
}

function computeLineDiff(beforeText: string, afterText: string): {
  rows: SideBySideRow[];
  additions: number;
  deletions: number;
} {
  const a = beforeText.replace(/\r\n/g, "\n").split("\n");
  const b = afterText.replace(/\r\n/g, "\n").split("\n");

  const m = a.length;
  const n = b.length;

  // Guard against extreme pathological line counts
  const ops: DiffOp[] = [];
  if (m * n > 250000) {
    for (const line of a) ops.push({ type: "del", text: line });
    for (const line of b) ops.push({ type: "add", text: line });
  } else {
    const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (a[i] === b[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        ops.push({ type: "equal", text: a[i] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: "del", text: a[i] });
        i += 1;
      } else {
        ops.push({ type: "add", text: b[j] });
        j += 1;
      }
    }
    while (i < m) {
      ops.push({ type: "del", text: a[i] });
      i += 1;
    }
    while (j < n) {
      ops.push({ type: "add", text: b[j] });
      j += 1;
    }
  }

  // Pair contiguous del/add hunks side by side
  const rows: SideBySideRow[] = [];
  let leftLine = 1;
  let rightLine = 1;
  let additions = 0;
  let deletions = 0;

  let idx = 0;
  while (idx < ops.length) {
    if (ops[idx].type === "equal") {
      rows.push({
        leftLineNo: leftLine++,
        leftText: ops[idx].text,
        leftType: "equal",
        rightLineNo: rightLine++,
        rightText: ops[idx].text,
        rightType: "equal",
      });
      idx += 1;
      continue;
    }

    const dels: string[] = [];
    const adds: string[] = [];
    while (idx < ops.length && ops[idx].type !== "equal") {
      if (ops[idx].type === "del") {
        dels.push(ops[idx].text);
        deletions += 1;
      } else {
        adds.push(ops[idx].text);
        additions += 1;
      }
      idx += 1;
    }

    const pairCount = Math.max(dels.length, adds.length);
    for (let k = 0; k < pairCount; k += 1) {
      const hasDel = k < dels.length;
      const hasAdd = k < adds.length;
      rows.push({
        leftLineNo: hasDel ? leftLine++ : null,
        leftText: hasDel ? dels[k] : "",
        leftType: hasDel ? "del" : "empty",
        rightLineNo: hasAdd ? rightLine++ : null,
        rightText: hasAdd ? adds[k] : "",
        rightType: hasAdd ? "add" : "empty",
      });
    }
  }

  return { rows, additions, deletions };
}

export function CodeDuelPane({
  language,
  mode,
  fnName,
  onFnNameChange,
  originalCode,
  onOriginalCodeChange,
  onResetToPreset,
  isModifiedFromPreset,
  activeRound,
  rounds,
  selectedRoundIndex,
  onSelectRound,
  isRunning,
}: CodeDuelPaneProps) {
  const [activeTab, setActiveTab] = useState<CodePaneTab>("diff");
  const [copied, setCopied] = useState(false);

  const optimizedCode = activeRound?.bluePatch.optimizedCode ?? "";

  const diffResult = useMemo(() => {
    if (!optimizedCode) {
      return null;
    }
    return computeLineDiff(originalCode, optimizedCode);
  }, [originalCode, optimizedCode]);

  const handleCopyPatch = async () => {
    const textToCopy = optimizedCode || originalCode;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const originalLines = useMemo(
    () => originalCode.replace(/\r\n/g, "\n").split("\n"),
    [originalCode]
  );

  const optimizedLines = useMemo(
    () => (optimizedCode ? optimizedCode.replace(/\r\n/g, "\n").split("\n") : []),
    [optimizedCode]
  );

  return (
    <section
      aria-label="Code and Diff Arena"
      className="flex flex-col overflow-hidden rounded-md border border-arena-border bg-arena-surface"
    >
      {/* Top Pane Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-arena-border bg-arena-elevated px-3 py-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "diff"}
            onClick={() => setActiveTab("diff")}
            className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 font-mono text-[11px] font-medium transition-colors ${
              activeTab === "diff"
                ? "border border-arena-borderStrong bg-arena-bg text-slate-50"
                : "border border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <FileDiff className="h-3.5 w-3.5 text-arena-blue" />
            Side-by-Side Diff
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "original"}
            onClick={() => setActiveTab("original")}
            className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 font-mono text-[11px] font-medium transition-colors ${
              activeTab === "original"
                ? "border border-arena-borderStrong bg-arena-bg text-slate-50"
                : "border border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Pencil className="h-3.5 w-3.5 text-arena-red" />
            Original Target (Editable)
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "optimized"}
            onClick={() => setActiveTab("optimized")}
            className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 font-mono text-[11px] font-medium transition-colors ${
              activeTab === "optimized"
                ? "border border-arena-borderStrong bg-arena-bg text-slate-50"
                : "border border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-arena-emerald" />
            Blue Team Optimized
          </button>
        </div>

        <div className="flex items-center gap-2">
          {rounds.length > 1 && (
            <div className="inline-flex rounded border border-arena-border bg-arena-bg p-0.5">
              {rounds.map((r, idx) => (
                <button
                  key={r.round}
                  type="button"
                  onClick={() => onSelectRound(idx)}
                  className={`rounded-sm px-2 py-0.5 font-mono text-[10px] tabular-nums transition-colors ${
                    selectedRoundIndex === idx
                      ? "bg-arena-elevated text-arena-blue"
                      : "text-slate-500 hover:text-slate-200"
                  }`}
                >
                  R{r.round}
                </button>
              ))}
            </div>
          )}

          {diffResult && activeTab === "diff" && (
            <div className="hidden items-center gap-1.5 rounded border border-arena-border bg-arena-bg px-2 py-1 font-mono text-[10px] tabular-nums sm:inline-flex">
              <span className="text-arena-emerald">+{diffResult.additions}</span>
              <span className="text-slate-600">/</span>
              <span className="text-arena-red">-{diffResult.deletions}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleCopyPatch}
            disabled={!optimizedCode && !originalCode}
            className="inline-flex items-center gap-1.5 rounded border border-arena-border bg-arena-bg px-2.5 py-1 font-mono text-[11px] text-slate-300 transition-colors hover:border-arena-borderStrong hover:text-slate-50 disabled:opacity-40"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-arena-emerald" />
                <span className="text-arena-emerald">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy Patch
              </>
            )}
          </button>
        </div>
      </div>

      {/* Sub-header metadata bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-arena-border bg-arena-bg/60 px-3 py-1.5 font-mono text-[11px]">
        <div className="flex items-center gap-2 text-slate-400">
          <Code2 className="h-3.5 w-3.5 text-slate-500" />
          <span className="uppercase text-slate-500">
            {language === "python" ? "target.py" : "target.js"}
          </span>
          <span className="text-slate-600">·</span>
          <span>
            fn <span className="text-slate-200">{fnName || "unnamed"}()</span>
          </span>
        </div>

        <div className="flex items-center gap-2 text-[10px]">
          {activeRound ? (
            <span className="text-slate-400">
              Round {activeRound.round} ·{" "}
              <span className="text-arena-blue">{activeRound.bluePatch.expectedComplexity}</span>
            </span>
          ) : (
            <span className="text-slate-500">No Blue patch applied yet</span>
          )}
        </div>
      </div>

      {/* Main Code / Diff Body */}
      <div className="min-h-[420px] max-h-[600px] overflow-auto bg-arena-bg font-mono text-xs leading-[1.6]">
        {activeTab === "diff" && (
          <>
            {diffResult ? (
              <div className="min-w-[680px]">
                {/* Column Subheaders */}
                <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-arena-border bg-arena-surface text-[10px] uppercase tracking-[0.04em]">
                  <div className="flex items-center justify-between border-r border-arena-border px-3 py-1.5 text-arena-red">
                    <span>Original Target ({activeRound?.beforeFit.estimatedClass ?? "Baseline"})</span>
                    <span className="tabular-nums text-slate-500">-{diffResult.deletions} lines</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-1.5 text-arena-emerald">
                    <span>
                      Blue Team Optimized ({activeRound?.bluePatch.dataStructureUsed ?? "Patch"})
                    </span>
                    <span className="tabular-nums text-slate-500">+{diffResult.additions} lines</span>
                  </div>
                </div>

                {/* Diff Rows */}
                <div className="divide-y divide-arena-border/30">
                  {diffResult.rows.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-2">
                      {/* Left Side (Original) */}
                      <div
                        className={`flex min-w-0 border-r border-arena-border ${
                          row.leftType === "del"
                            ? "bg-arena-red/[0.12]"
                            : row.leftType === "empty"
                              ? "bg-arena-surface/40"
                              : ""
                        }`}
                      >
                        <span className="w-10 shrink-0 select-none border-r border-arena-border/60 px-2 text-right text-[11px] tabular-nums text-slate-600">
                          {row.leftLineNo ?? ""}
                        </span>
                        <span
                          className={`w-5 shrink-0 select-none text-center text-[11px] ${
                            row.leftType === "del" ? "text-arena-red" : "text-slate-700"
                          }`}
                        >
                          {row.leftType === "del" ? "-" : ""}
                        </span>
                        <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre pr-3 text-slate-200">
                          {row.leftText}
                        </pre>
                      </div>

                      {/* Right Side (Optimized) */}
                      <div
                        className={`flex min-w-0 ${
                          row.rightType === "add"
                            ? "bg-arena-emerald/[0.12]"
                            : row.rightType === "empty"
                              ? "bg-arena-surface/40"
                              : ""
                        }`}
                      >
                        <span className="w-10 shrink-0 select-none border-r border-arena-border/60 px-2 text-right text-[11px] tabular-nums text-slate-600">
                          {row.rightLineNo ?? ""}
                        </span>
                        <span
                          className={`w-5 shrink-0 select-none text-center text-[11px] ${
                            row.rightType === "add" ? "text-arena-emerald" : "text-slate-700"
                          }`}
                        >
                          {row.rightType === "add" ? "+" : ""}
                        </span>
                        <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre pr-3 text-slate-200">
                          {row.rightText}
                        </pre>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex h-[380px] flex-col items-center justify-center gap-2 px-6 text-center text-slate-500">
                <FileDiff className="h-6 w-6 text-slate-600" />
                <p className="text-xs text-slate-400">
                  {isRunning
                    ? "Waiting for Blue Team to synthesize an optimized patch..."
                    : "Run a duel to generate a verified Red-Blue side-by-side patch diff."}
                </p>
              </div>
            )}
          </>
        )}

        {activeTab === "original" && (
          <div className="flex flex-col">
            {/* Editable fnName & Mode Notice */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-arena-border bg-arena-surface px-3 py-2">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="fn-name-input"
                  className="font-mono text-[10px] uppercase tracking-[0.04em] text-slate-400"
                >
                  Entrypoint Function
                </label>
                <input
                  id="fn-name-input"
                  type="text"
                  value={fnName}
                  disabled={isRunning}
                  onChange={(e) => onFnNameChange(e.target.value)}
                  className="w-48 rounded border border-arena-border bg-arena-bg px-2 py-1 font-mono text-xs text-slate-100 focus:border-arena-borderStrong focus:outline-none disabled:opacity-50"
                />
              </div>

              <div className="flex items-center gap-2">
                {mode === "replay" && isModifiedFromPreset && (
                  <span className="rounded border border-arena-amber/40 bg-arena-amber/10 px-2 py-0.5 font-mono text-[10px] text-arena-amber">
                    Switch to Live Duel to benchmark custom edits
                  </span>
                )}
                {isModifiedFromPreset && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={onResetToPreset}
                    className="inline-flex items-center gap-1 rounded border border-arena-border bg-arena-bg px-2 py-1 font-mono text-[10px] text-slate-300 hover:border-arena-borderStrong hover:text-slate-50 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Preset
                  </button>
                )}
              </div>
            </div>

            <div className="flex min-h-[380px]">
              <div
                aria-hidden="true"
                className="select-none border-r border-arena-border bg-arena-surface/50 px-2.5 py-3 text-right text-[11px] leading-[1.6] tabular-nums text-slate-600"
              >
                {originalLines.map((_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                value={originalCode}
                disabled={isRunning}
                onChange={(e) => onOriginalCodeChange(e.target.value)}
                spellCheck={false}
                aria-label="Original target source code"
                rows={Math.max(18, originalLines.length + 2)}
                className="min-h-[380px] w-full resize-none bg-transparent p-3 font-mono text-xs leading-[1.6] text-slate-100 focus:outline-none disabled:opacity-70"
              />
            </div>
          </div>
        )}

        {activeTab === "optimized" && (
          <>
            {optimizedCode ? (
              <div className="py-2">
                {optimizedLines.map((line, idx) => (
                  <div key={idx} className="flex hover:bg-arena-elevated/60">
                    <span className="w-11 shrink-0 select-none border-r border-arena-border/60 px-2.5 text-right text-[11px] tabular-nums text-slate-600">
                      {idx + 1}
                    </span>
                    <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre px-3 text-slate-100">
                      {line}
                    </pre>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex h-[380px] flex-col items-center justify-center gap-2 px-6 text-center text-slate-500">
                <Sparkles className="h-6 w-6 text-slate-600" />
                <p className="text-xs text-slate-400">
                  Blue Team&apos;s verified optimized implementation will appear here.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Inline Red Team Diagnostic Callout */}
      {activeRound && (
        <div className="border-t border-arena-red/30 bg-arena-red/[0.06] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-arena-red" />
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-arena-red">
                Red Team Diagnosis · Round {activeRound.round}
              </span>
              <span className="rounded border border-arena-red/30 bg-arena-red/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
                {activeRound.redAttack.vulnerabilityType}
              </span>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-slate-400">
              Predicted: <span className="text-arena-red">{activeRound.redAttack.predictedComplexity}</span>
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
            {activeRound.redAttack.hypothesis}
          </p>
        </div>
      )}
    </section>
  );
}
