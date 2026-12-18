"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, FlaskConical, Github, Terminal } from "lucide-react";
import { ApiSettingsModal } from "@/components/ApiSettingsModal";
import { ArenaHeader } from "@/components/ArenaHeader";
import { CodeDuelPane } from "@/components/CodeDuelPane";
import { ComplexityChart } from "@/components/ComplexityChart";
import { RedBlueLog } from "@/components/RedBlueLog";
import { VerdictBanner } from "@/components/VerdictBanner";
import {
  type DuelProgressEvent,
  runLiveDuel,
  verifyRoundInPhysicalSandbox,
} from "@/lib/duel-runner";
import { getPresetById, PRESET_PROBLEMS } from "@/lib/presets";
import { terminateAllSandboxes } from "@/lib/sandbox-client";
import type {
  ApiKeyOverrides,
  DuelMode,
  DuelRound,
  SupportedLanguage,
} from "@/lib/types";

const STORAGE_KEY = "worstcase_duel_api_settings_v1";

type SandboxState = "ready" | "running" | "terminated" | "error";

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export default function ArenaStudioPage() {
  const initialPreset = PRESET_PROBLEMS[0];

  const [selectedPresetId, setSelectedPresetId] = useState<string>(initialPreset.id);
  const [language, setLanguage] = useState<SupportedLanguage>(initialPreset.language);
  const [mode, setMode] = useState<DuelMode>("replay");

  const [fnName, setFnName] = useState<string>(initialPreset.fnName);
  const [originalCode, setOriginalCode] = useState<string>(initialPreset.slowCode);

  const [rounds, setRounds] = useState<DuelRound[]>(initialPreset.replayRounds);
  const [selectedRoundIndex, setSelectedRoundIndex] = useState<number>(
    Math.max(0, initialPreset.replayRounds.length - 1)
  );

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [liveProgress, setLiveProgress] = useState<DuelProgressEvent | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sandboxState, setSandboxState] = useState<SandboxState>("ready");
  const [sandboxVerifiedTag, setSandboxVerifiedTag] = useState<boolean>(false);

  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [apiOverrides, setApiOverrides] = useState<ApiKeyOverrides>({});

  const abortControllerRef = useRef<AbortController | null>(null);

  // Hydrate optional BYOK settings from localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ApiKeyOverrides;
        setApiOverrides(parsed);
      }
    } catch {
      // Ignore storage access failures
    }
  }, []);

  // Terminate isolated browser workers on page unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      terminateAllSandboxes();
    };
  }, []);

  const currentPreset = useMemo(() => getPresetById(selectedPresetId), [selectedPresetId]);

  const isModifiedFromPreset =
    originalCode !== currentPreset.slowCode || fnName !== currentPreset.fnName;

  const activeRound: DuelRound | null =
    rounds.length > 0 ? rounds[Math.min(selectedRoundIndex, rounds.length - 1)] : null;

  const hasCustomKeys = Boolean(
    apiOverrides.deepseekApiKey?.trim() || apiOverrides.geminiApiKey?.trim()
  );

  const applyPreset = useCallback((presetId: string) => {
    const preset = getPresetById(presetId);
    setSelectedPresetId(preset.id);
    setLanguage(preset.language);
    setFnName(preset.fnName);
    setOriginalCode(preset.slowCode);
    setRounds(preset.replayRounds);
    setSelectedRoundIndex(Math.max(0, preset.replayRounds.length - 1));
    setErrorMessage(null);
    setLiveProgress(null);
    setSandboxVerifiedTag(false);
  }, []);

  const handleLanguageChange = useCallback(
    (nextLang: SupportedLanguage) => {
      setLanguage(nextLang);
      if (currentPreset.language !== nextLang) {
        const matching = PRESET_PROBLEMS.find((p) => p.language === nextLang);
        if (matching) {
          applyPreset(matching.id);
        }
      }
    },
    [applyPreset, currentPreset.language]
  );

  const handleSaveSettings = useCallback((next: ApiKeyOverrides) => {
    setApiOverrides(next);
    try {
      if (
        !next.deepseekApiKey &&
        !next.geminiApiKey &&
        !next.redModel &&
        !next.blueModel
      ) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // Ignore storage write failures
    }
  }, []);

  const handleStopDuel = useCallback(() => {
    abortControllerRef.current?.abort();
    terminateAllSandboxes();
    setIsRunning(false);
    setSandboxState("terminated");
    setLiveProgress({
      round: rounds.length,
      maxRounds: 2,
      phase: "aborted",
      message: "Worker terminated by user. Sandbox ready to respawn on next run.",
    });
  }, [rounds.length]);

  const handleStartDuel = useCallback(async () => {
    setErrorMessage(null);
    setSandboxVerifiedTag(false);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (mode === "replay") {
      const targetRounds = currentPreset.replayRounds;
      setIsRunning(true);
      setSandboxState("running");
      setRounds([]);
      setSelectedRoundIndex(0);

      try {
        for (let i = 0; i < targetRounds.length; i += 1) {
          const r = targetRounds[i];
          setLiveProgress({
            round: r.round,
            maxRounds: targetRounds.length,
            phase: "red_attacking",
            message: `Instant Replay R${r.round}: Red Team (${r.redAttack.modelUsed}) attacking ${r.redAttack.vulnerabilityType}...`,
          });
          await sleepAbortable(260, controller.signal);

          setLiveProgress({
            round: r.round,
            maxRounds: targetRounds.length,
            phase: "blue_patching",
            message: `Instant Replay R${r.round}: Blue Team (${r.bluePatch.modelUsed}) swapping to ${r.bluePatch.dataStructureUsed} & verifying ${r.equivalence.totalCases} oracle cases...`,
          });
          await sleepAbortable(280, controller.signal);

          setRounds((prev) => {
            const next = [...prev, r];
            setSelectedRoundIndex(next.length - 1);
            return next;
          });
        }

        setLiveProgress({
          round: targetRounds.length,
          maxRounds: targetRounds.length,
          phase: "completed",
          message: "Instant Replay completed (zero API keys used).",
        });
        setSandboxState("ready");
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setSandboxState("terminated");
        } else {
          setSandboxState("error");
          setErrorMessage(err instanceof Error ? err.message : "Replay failed.");
        }
      } finally {
        setIsRunning(false);
      }
      return;
    }

    // Live Duel Mode
    if (!fnName.trim() || !originalCode.trim()) {
      setErrorMessage("Please provide both a target function name and source code before starting Live Duel.");
      return;
    }

    setIsRunning(true);
    setSandboxState("running");
    setRounds([]);
    setSelectedRoundIndex(0);

    try {
      const result = await runLiveDuel({
        language,
        fnName: fnName.trim(),
        originalCode,
        edgeCasesJson: currentPreset.edgeCasesJson,
        randomGenCode: currentPreset.randomGenCode,
        scaleGrid: currentPreset.defaultScaleGrid,
        maxRounds: 2,
        timeoutMs: 1500,
        apiOverrides,
        signal: controller.signal,
        onProgress: (ev) => setLiveProgress(ev),
        onRoundComplete: (roundResult) => {
          setRounds((prev) => {
            const next = [...prev, roundResult];
            setSelectedRoundIndex(next.length - 1);
            return next;
          });
        },
      });

      if (!result.aborted) {
        setSandboxState("ready");
        setSandboxVerifiedTag(true);
      }
    } catch (err) {
      setSandboxState("error");
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Live Duel failed. Configure DeepSeek & Gemini API keys or switch to Instant Replay."
      );
    } finally {
      setIsRunning(false);
    }
  }, [apiOverrides, currentPreset, fnName, language, mode, originalCode]);

  const handleVerifyActiveInSandbox = useCallback(async () => {
    if (!activeRound || isRunning) return;
    setErrorMessage(null);
    setIsRunning(true);
    setSandboxState("running");

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLiveProgress({
      round: activeRound.round,
      maxRounds: rounds.length,
      phase: "benchmarking_before",
      message: `Executing Round ${activeRound.round} in live isolated ${
        language === "python" ? "Pyodide WASM" : "JavaScript"
      } Web Worker (zero LLM calls)...`,
    });

    try {
      const verifiedRound = await verifyRoundInPhysicalSandbox({
        language,
        fnName: fnName.trim() || currentPreset.fnName,
        originalCode,
        edgeCasesJson: currentPreset.edgeCasesJson,
        randomGenCode: currentPreset.randomGenCode,
        round: activeRound,
        timeoutMs: 1500,
        signal: controller.signal,
      });

      setRounds((prev) =>
        prev.map((item, idx) => (idx === selectedRoundIndex ? verifiedRound : item))
      );
      setSandboxVerifiedTag(true);
      setSandboxState("ready");
      setLiveProgress({
        round: verifiedRound.round,
        maxRounds: rounds.length,
        phase: "completed",
        message: `Live browser sandbox verification finished (${verifiedRound.equivalence.passedCases}/${verifiedRound.equivalence.totalCases} oracle cases).`,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setSandboxState("terminated");
      } else {
        setSandboxState("error");
        setErrorMessage(
          err instanceof Error ? err.message : "Browser sandbox verification failed."
        );
      }
    } finally {
      setIsRunning(false);
    }
  }, [
    activeRound,
    currentPreset.edgeCasesJson,
    currentPreset.fnName,
    currentPreset.randomGenCode,
    fnName,
    isRunning,
    language,
    originalCode,
    rounds.length,
    selectedRoundIndex,
  ]);

  const sandboxStatusDotClass =
    sandboxState === "running"
      ? "bg-arena-blue animate-pulse"
      : sandboxState === "terminated"
        ? "bg-arena-amber"
        : sandboxState === "error"
          ? "bg-arena-red"
          : "bg-arena-emerald";

  const sandboxStatusText =
    sandboxState === "running"
      ? "Executing Isolated Worker"
      : sandboxState === "terminated"
        ? "Worker Terminated (Auto-Respawn)"
        : sandboxState === "error"
          ? "Sandbox Error"
          : "Worker Ready";

  return (
    <div className="flex min-h-screen flex-col bg-arena-bg text-slate-100">
      <ArenaHeader
        language={language}
        onLanguageChange={handleLanguageChange}
        presets={PRESET_PROBLEMS}
        selectedPresetId={selectedPresetId}
        onPresetChange={applyPreset}
        mode={mode}
        onModeChange={setMode}
        hasCustomKeys={hasCustomKeys}
        onOpenSettings={() => setIsSettingsOpen(true)}
        isRunning={isRunning}
        onStartDuel={handleStartDuel}
        onStopDuel={handleStopDuel}
      />

      <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-4 px-4 py-4">
        {/* Preset Context & Quick Sandbox Verification Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-arena-border bg-arena-surface px-3.5 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
            <span className="rounded border border-arena-borderStrong bg-arena-bg px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.04em] text-arena-blue">
              {currentPreset.category}
            </span>
            <span className="font-medium text-slate-200">{currentPreset.title}</span>
            <span className="hidden text-slate-600 md:inline">·</span>
            <span className="truncate text-slate-400">{currentPreset.description}</span>
          </div>

          <div className="flex items-center gap-2">
            {sandboxVerifiedTag && (
              <span className="rounded border border-arena-emerald/40 bg-arena-emerald/10 px-2 py-0.5 font-mono text-[10px] uppercase text-arena-emerald">
                Live Worker Measured
              </span>
            )}
            <button
              type="button"
              disabled={!activeRound || isRunning}
              onClick={handleVerifyActiveInSandbox}
              className="inline-flex items-center gap-1.5 rounded border border-arena-border bg-arena-bg px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.04em] text-slate-300 transition-colors hover:border-arena-emerald/60 hover:text-arena-emerald disabled:opacity-40"
              title="Run this round's code & adversarial generator directly inside your local browser Web Worker / Pyodide WASM sandbox"
            >
              <FlaskConical className="h-3 w-3 text-arena-emerald" />
              Run Physical Oracle Locally
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-arena-red/50 bg-arena-red/[0.08] px-4 py-2.5 text-xs text-rose-200"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-arena-red" />
              <span className="font-mono">{errorMessage}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="rounded border border-arena-red/40 bg-arena-bg px-2.5 py-1 font-mono text-[11px] text-slate-200 hover:border-arena-borderStrong"
              >
                Configure API Keys
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("replay");
                  setErrorMessage(null);
                  applyPreset(selectedPresetId);
                }}
                className="rounded border border-arena-border bg-arena-bg px-2.5 py-1 font-mono text-[11px] text-arena-emerald hover:border-arena-emerald/50"
              >
                Use Instant Replay
              </button>
            </div>
          </div>
        )}

        {/* Physical Verdict KPI Strip */}
        <VerdictBanner round={activeRound} isRunning={isRunning} />

        {/* 60/40 Asymmetric Split-Screen Workbench */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          {/* Left ~60% (7/12): Code & Diff Arena */}
          <div className="lg:col-span-7">
            <CodeDuelPane
              language={language}
              mode={mode}
              fnName={fnName}
              onFnNameChange={setFnName}
              originalCode={originalCode}
              onOriginalCodeChange={setOriginalCode}
              onResetToPreset={() => {
                setFnName(currentPreset.fnName);
                setOriginalCode(currentPreset.slowCode);
              }}
              isModifiedFromPreset={isModifiedFromPreset}
              activeRound={activeRound}
              rounds={rounds}
              selectedRoundIndex={selectedRoundIndex}
              onSelectRound={setSelectedRoundIndex}
              isRunning={isRunning}
            />
          </div>

          {/* Right ~40% (5/12): Physical Timing Chart + Red-Blue Adversarial Log */}
          <div className="space-y-4 lg:col-span-5">
            <ComplexityChart round={activeRound} tleThresholdMs={1500} />
            <RedBlueLog
              rounds={rounds}
              selectedRoundIndex={selectedRoundIndex}
              onSelectRound={setSelectedRoundIndex}
              isRunning={isRunning}
              liveProgress={liveProgress}
            />
          </div>
        </div>
      </main>

      {/* Compact Engineering Status Footer */}
      <footer className="mt-auto border-t border-arena-border bg-arena-surface">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-2 font-mono text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 text-slate-300">
              <span className={`h-2 w-2 rounded-full ${sandboxStatusDotClass}`} />
              Isolated Browser Web Worker / Pyodide WASM Sandbox
            </span>
            <span className="hidden text-slate-600 sm:inline">|</span>
            <span className="inline-flex items-center gap-1.5 text-slate-500">
              <Terminal className="h-3 w-3" />
              {sandboxStatusText} · {language === "python" ? "Pyodide WASM" : "V8 Worker"} · TLE 1500ms
            </span>
          </div>

          <div className="flex items-center gap-3 text-slate-500">
            <span className="hidden md:inline">
              Zero-Instrumentation Physical Oracle · DeepSeek Red vs Gemini Blue
            </span>
            <a
              href="https://github.com/Momus2488/worstcase-duel"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-slate-400 transition-colors hover:text-slate-100"
            >
              <Github className="h-3.5 w-3.5" />
              <span>GitHub</span>
            </a>
          </div>
        </div>
      </footer>

      <ApiSettingsModal
        isOpen={isSettingsOpen}
        overrides={apiOverrides}
        onClose={() => setIsSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
}
