"use client";

import React from "react";
import Link from "next/link";
import { BarChart3, Clapperboard, Play, Settings2, Square } from "lucide-react";
import type { DuelMode, PresetProblem, SupportedLanguage } from "@/lib/types";

interface ArenaHeaderProps {
  language: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  presets: PresetProblem[];
  selectedPresetId: string;
  onPresetChange: (presetId: string) => void;
  mode: DuelMode;
  onModeChange: (mode: DuelMode) => void;
  hasCustomKeys: boolean;
  onOpenSettings: () => void;
  isRunning: boolean;
  onStartDuel: () => void;
  onStopDuel: () => void;
}

export function WorstCaseMonogram() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <rect x="0.5" y="0.5" width="23" height="23" rx="3.5" fill="#11161F" stroke="#2A3546" />
      <path d="M5 17L10 7L13 13" stroke="#F43F5E" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" />
      <path d="M11 17L14 11L19 17" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" />
      <line x1="5" y1="6.5" x2="19" y2="6.5" stroke="#F59E0B" strokeWidth="1" strokeDasharray="2 2" />
    </svg>
  );
}

export function ArenaHeader({
  language,
  onLanguageChange,
  presets,
  selectedPresetId,
  onPresetChange,
  mode,
  onModeChange,
  hasCustomKeys,
  onOpenSettings,
  isRunning,
  onStartDuel,
  onStopDuel,
}: ArenaHeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-arena-border bg-arena-bg/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
        {/* Brand Monogram & Wordmark */}
        <div className="flex items-center gap-2.5">
          <Link href="/" className="flex items-center gap-2.5 focus:outline-none">
            <WorstCaseMonogram />
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-semibold tracking-tight text-slate-50">
                WorstCaseDuel
              </span>
              <span className="hidden rounded border border-arena-border bg-arena-surface px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.04em] text-slate-400 sm:inline-block">
                ARENA v1.0
              </span>
            </div>
          </Link>
        </div>

        {/* Center Engineering Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Language Segmented Toggle */}
          <div
            className="inline-flex rounded border border-arena-border bg-arena-surface p-0.5"
            role="group"
            aria-label="Target language"
          >
            {(["python", "javascript"] as SupportedLanguage[]).map((lang) => {
              const active = language === lang;
              return (
                <button
                  key={lang}
                  type="button"
                  disabled={isRunning}
                  onClick={() => onLanguageChange(lang)}
                  className={`rounded-sm px-2.5 py-1 font-mono text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    active
                      ? "bg-arena-elevated text-slate-50"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {lang === "python" ? "Python" : "JS"}
                </button>
              );
            })}
          </div>

          {/* 6-Preset Selector */}
          <div className="relative">
            <label htmlFor="preset-select" className="sr-only">
              Select algorithmic trap preset
            </label>
            <select
              id="preset-select"
              value={selectedPresetId}
              disabled={isRunning}
              onChange={(e) => onPresetChange(e.target.value)}
              className="h-9 w-[230px] truncate rounded border border-arena-border bg-arena-surface px-2.5 py-1.5 pr-7 font-mono text-xs leading-normal text-slate-100 focus:border-arena-borderStrong focus:outline-none disabled:opacity-50 sm:w-[270px]"
            >
              {presets.map((preset) => (
                <option key={preset.id} value={preset.id} className="bg-arena-surface text-slate-100">
                  [{preset.language === "python" ? "PY" : "JS"}] {preset.title}
                </option>
              ))}
            </select>
          </div>

          {/* Mode Toggle: Instant Replay vs Live Duel */}
          <div
            className="inline-flex rounded border border-arena-border bg-arena-surface p-0.5"
            role="group"
            aria-label="Execution mode"
          >
            <button
              type="button"
              disabled={isRunning}
              onClick={() => onModeChange("replay")}
              className={`rounded-sm px-2.5 py-1 font-mono text-[11px] font-medium transition-colors disabled:opacity-50 ${
                mode === "replay"
                  ? "bg-arena-elevated text-arena-emerald"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Instant Replay
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => onModeChange("live")}
              className={`rounded-sm px-2.5 py-1 font-mono text-[11px] font-medium transition-colors disabled:opacity-50 ${
                mode === "live"
                  ? "bg-arena-elevated text-arena-blue"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Live Duel
            </button>
          </div>
        </div>

        {/* Right Actions & Primary CTA */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-arena-border bg-arena-surface px-2.5 font-mono text-[11px] text-slate-300 transition-colors hover:border-arena-borderStrong hover:bg-arena-elevated hover:text-slate-50"
            title="Configure DeepSeek / Gemini API Keys and Model Selection"
          >
            <Settings2 className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden md:inline">API &amp; Models</span>
            {hasCustomKeys && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-arena-emerald"
                title="Custom BYOK API key configured"
              />
            )}
          </button>

          <Link
            href="/benchmark"
            className="inline-flex h-9 items-center gap-1.5 rounded border border-arena-border bg-arena-surface px-2.5 font-mono text-[11px] text-slate-300 transition-colors hover:border-arena-borderStrong hover:bg-arena-elevated hover:text-slate-50"
          >
            <BarChart3 className="h-3.5 w-3.5 text-arena-blue" />
            <span className="hidden sm:inline">Benchmark</span>
          </Link>

          <Link
            href="/demo"
            className="inline-flex h-9 items-center gap-1.5 rounded border border-arena-border bg-arena-surface px-2.5 font-mono text-[11px] text-slate-300 transition-colors hover:border-arena-borderStrong hover:bg-arena-elevated hover:text-slate-50"
          >
            <Clapperboard className="h-3.5 w-3.5 text-arena-emerald" />
            <span className="hidden sm:inline">Animated Demo</span>
          </Link>

          {isRunning ? (
            <button
              type="button"
              onClick={onStopDuel}
              className="inline-flex h-9 items-center gap-1.5 rounded bg-arena-red px-3.5 font-mono text-xs font-semibold text-slate-50 transition-colors hover:bg-rose-500"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop / Kill Worker
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartDuel}
              className="inline-flex h-9 items-center gap-1.5 rounded bg-arena-blue px-3.5 font-mono text-xs font-semibold text-arena-bg transition-colors hover:bg-sky-300"
            >
              <Play className="h-3 w-3 fill-current" />
              Start Duel
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
