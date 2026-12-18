"use client";

import React, { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, ShieldCheck, Trash2, X } from "lucide-react";
import type { ApiKeyOverrides } from "@/lib/types";

interface ApiSettingsModalProps {
  isOpen: boolean;
  overrides: ApiKeyOverrides;
  onClose: () => void;
  onSave: (next: ApiKeyOverrides) => void;
}

const RED_MODEL_PRESETS = ["deepseek-chat", "deepseek-reasoner"];
const BLUE_MODEL_PRESETS = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"];

export function ApiSettingsModal({
  isOpen,
  overrides,
  onClose,
  onSave,
}: ApiSettingsModalProps) {
  const [deepseekApiKey, setDeepseekApiKey] = useState(overrides.deepseekApiKey ?? "");
  const [geminiApiKey, setGeminiApiKey] = useState(overrides.geminiApiKey ?? "");
  const [redModel, setRedModel] = useState(overrides.redModel ?? "deepseek-chat");
  const [blueModel, setBlueModel] = useState(overrides.blueModel ?? "gemini-3.5-flash");
  const [showDeepseek, setShowDeepseek] = useState(false);
  const [showGemini, setShowGemini] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDeepseekApiKey(overrides.deepseekApiKey ?? "");
      setGeminiApiKey(overrides.geminiApiKey ?? "");
      setRedModel(overrides.redModel ?? "deepseek-chat");
      setBlueModel(overrides.blueModel ?? "gemini-3.5-flash");
    }
  }, [isOpen, overrides]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      deepseekApiKey: deepseekApiKey.trim() || undefined,
      geminiApiKey: geminiApiKey.trim() || undefined,
      redModel: redModel.trim() || "deepseek-chat",
      blueModel: blueModel.trim() || "gemini-3.5-flash",
    });
    onClose();
  };

  const handleClear = () => {
    setDeepseekApiKey("");
    setGeminiApiKey("");
    setRedModel("deepseek-chat");
    setBlueModel("gemini-3.5-flash");
    onSave({});
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-settings-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-md border border-arena-borderStrong bg-arena-surface text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-arena-border bg-arena-elevated px-4 py-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-arena-blue" />
            <h2 id="api-settings-title" className="text-sm font-semibold tracking-tight text-slate-50">
              API Keys &amp; Heterogeneous Model Routing
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-transparent p-1 text-slate-400 transition-colors hover:border-arena-borderStrong hover:bg-arena-bg hover:text-slate-100"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-4">
          <div className="flex items-start gap-2.5 rounded border border-arena-border bg-arena-bg p-3 text-xs text-slate-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-arena-emerald" />
            <p className="leading-relaxed">
              Keys live in browser page memory only (cleared on reload) and are forwarded per
              request via <code className="mx-1 font-mono text-slate-200">x-deepseek-key</code> and
              <code className="mx-1 font-mono text-slate-200">x-gemini-key</code> headers. Both keys
              are required for <span className="text-slate-200">Live Duel</span> when server shared
              keys are disabled (default on public deployments); use{" "}
              <span className="text-slate-200">Instant Replay</span> anytime with zero keys.
            </p>
          </div>

          {/* Red Team Config */}
          <div className="space-y-2.5 rounded border border-arena-border bg-arena-bg/60 p-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-arena-red">
                Red Team · DeepSeek Attacker
              </span>
              <span className="font-mono text-[10px] text-slate-500">POST /api/red-team</span>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-slate-400">
                DeepSeek API Key (BYOK — required for Live Duel)
              </label>
              <div className="relative">
                <input
                  type={showDeepseek ? "text" : "password"}
                  value={deepseekApiKey}
                  onChange={(e) => setDeepseekApiKey(e.target.value)}
                  placeholder="sk-..."
                  autoComplete="off"
                  className="w-full rounded border border-arena-border bg-arena-bg px-3 py-2 pr-9 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-arena-borderStrong focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowDeepseek((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                  aria-label="Toggle DeepSeek key visibility"
                >
                  {showDeepseek ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-slate-400">Red Team Model</label>
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={redModel}
                  onChange={(e) => setRedModel(e.target.value)}
                  className="w-full rounded border border-arena-border bg-arena-bg px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-arena-borderStrong focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {RED_MODEL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRedModel(preset)}
                      className={`rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                        redModel === preset
                          ? "border-arena-red/60 bg-arena-red/15 text-arena-red"
                          : "border-arena-border bg-arena-bg text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Blue Team Config */}
          <div className="space-y-2.5 rounded border border-arena-border bg-arena-bg/60 p-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-arena-blue">
                Blue Team · Gemini Optimizer
              </span>
              <span className="font-mono text-[10px] text-slate-500">POST /api/blue-team</span>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-slate-400">
                Gemini API Key (BYOK — required for Live Duel)
              </label>
              <div className="relative">
                <input
                  type={showGemini ? "text" : "password"}
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="AIza..."
                  autoComplete="off"
                  className="w-full rounded border border-arena-border bg-arena-bg px-3 py-2 pr-9 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-arena-borderStrong focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowGemini((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                  aria-label="Toggle Gemini key visibility"
                >
                  {showGemini ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-slate-400">Blue Team Model</label>
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={blueModel}
                  onChange={(e) => setBlueModel(e.target.value)}
                  className="w-full rounded border border-arena-border bg-arena-bg px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-arena-borderStrong focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {BLUE_MODEL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBlueModel(preset)}
                      className={`rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                        blueModel === preset
                          ? "border-arena-blue/60 bg-arena-blue/15 text-arena-blue"
                          : "border-arena-border bg-arena-bg text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-arena-border pt-3">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded border border-arena-border bg-arena-bg px-3 py-1.5 font-mono text-xs text-slate-400 transition-colors hover:border-arena-red/50 hover:text-arena-red"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Keys
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-arena-border bg-arena-bg px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-arena-borderStrong hover:text-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-arena-blue px-3.5 py-1.5 text-xs font-semibold text-arena-bg transition-colors hover:bg-sky-300"
              >
                Save Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
