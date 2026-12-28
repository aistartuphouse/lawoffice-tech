"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Loader2,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type {
  ClientNextStep,
  ClientStepPriority,
  MatterWorkspace,
} from "@/lib/domain/types";
import { resolveClientNextSteps } from "@/lib/pipeline/client-steps";

interface NextLegalStepsTabProps {
  workspace: MatterWorkspace;
  analysisRunning: boolean;
  compactMode?: boolean;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onJumpToDate?: (isoDate: string) => void;
}

const PRIORITY_META: Record<
  ClientStepPriority,
  { label: string; cls: string }
> = {
  immediate: {
    label: "Immediate",
    cls: "bg-rose-500/20 text-rose-200 border-rose-400/35",
  },
  this_week: {
    label: "This Week",
    cls: "bg-amber-500/20 text-amber-200 border-amber-400/35",
  },
  before_filing: {
    label: "Before Filing",
    cls: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
  },
  ongoing: {
    label: "Ongoing",
    cls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/35",
  },
};

export function NextLegalStepsTab({
  workspace,
  analysisRunning,
  compactMode = false,
  onWorkspaceUpdated,
  onJumpToDate,
}: NextLegalStepsTabProps) {
  const [filter, setFilter] = useState<"all" | ClientStepPriority>("all");
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAiRecommended = Boolean(
    workspace.matter.clientNextSteps && workspace.matter.clientNextSteps.length > 0
  );
  const steps = useMemo(() => resolveClientNextSteps(workspace), [workspace]);

  const filteredSteps = useMemo(
    () => (filter === "all" ? steps : steps.filter((s) => s.priority === filter)),
    [filter, steps]
  );

  const completedCount = steps.filter((s) => s.completed).length;
  const pct = steps.length > 0 ? Math.round((completedCount / steps.length) * 100) : 0;

  async function toggleStep(step: ClientNextStep) {
    setBusyStepId(step.id);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${workspace.matter.id}/next-steps`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId: step.id, completed: !step.completed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Unable to update step status right now.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusyStepId(null);
    }
  }

  async function refreshWithAi() {
    setGeneratingAi(true);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${workspace.matter.id}/next-steps`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Unable to generate AI next steps right now.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setGeneratingAi(false);
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="rounded-lg border border-[#00A8FF]/30 bg-[#081C38]/75 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#00A8FF]">
                <ClipboardCheck className="h-4 w-4 shrink-0" />
                Recommended Next Legal Steps for Client
              </h3>
              {isAiRecommended ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-emerald-300">
                  <Sparkles className="h-2.5 w-2.5" />
                  AI Recommended
                  {workspace.matter.extractionProvider &&
                  workspace.matter.extractionProvider !== "deterministic" &&
                  workspace.matter.extractionProvider !== "unconfigured"
                    ? ` · ${workspace.matter.extractionProvider}`
                    : ""}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-amber-200">
                  Standard Checklist
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-300">
              {isAiRecommended
                ? "Tailored by AI from your uploaded documents, deadlines, and evidence gaps. Review major filings with supervising counsel before acting."
                : "Checklist derived from your case workspace. Use Generate with AI once documents finish scanning for tailored recommendations."}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={generatingAi || analysisRunning}
              onClick={() => void refreshWithAi()}
              className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-[#00A8FF]/40 bg-[#02050B]/70 px-2.5 py-1.5 text-[11px] font-semibold text-[#00A8FF] hover:border-[#00A8FF] hover:bg-[#087CFF]/20 disabled:opacity-50"
            >
              {generatingAi ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generatingAi
                ? "Generating..."
                : isAiRecommended
                ? "Refresh AI Steps"
                : "Generate with AI"}
            </button>
            <div className="text-right">
              <span className="font-mono-code text-xs font-semibold text-white">
                {completedCount} / {steps.length} done
              </span>
              <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-[#02050B]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#087CFF] to-emerald-400 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Priority filter pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "all", label: `All (${steps.length})` },
            { id: "immediate", label: "Immediate" },
            { id: "this_week", label: "This Week" },
            { id: "before_filing", label: "Before Filing" },
            { id: "ongoing", label: "Ongoing" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={`ja-btn rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              filter === item.id
                ? "border-[#00A8FF] bg-[#087CFF]/25 text-white"
                : "border-sky-400/20 bg-[#02050B]/60 text-[#93A6C7] hover:text-white"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {analysisRunning && steps.length === 0 ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-4 text-xs text-sky-100">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
          <span>AI running — preparing tailored client next steps...</span>
        </div>
      ) : filteredSteps.length === 0 ? (
        <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4 text-xs text-[#93A6C7]">
          No recommended steps in this priority filter.
        </div>
      ) : (
        <div className={compactMode ? "space-y-1.5" : "space-y-3"}>
          {filteredSteps.map((step, idx) => {
            const pMeta = PRIORITY_META[step.priority] ?? PRIORITY_META.this_week;
            const busy = busyStepId === step.id;
            return (
              <div
                key={step.id}
                className={`min-w-0 rounded-lg border p-3.5 ja-card ${
                  step.completed
                    ? "border-emerald-500/25 bg-[#02050B]/45 opacity-75"
                    : "border-sky-400/20 bg-[#02050B]/75"
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void toggleStep(step)}
                    aria-label={
                      step.completed
                        ? `Mark "${step.title}" incomplete`
                        : `Mark "${step.title}" complete`
                    }
                    className="mt-0.5 shrink-0 text-[#00A8FF] hover:text-emerald-300 disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : step.completed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4
                        className={`ja-wrap text-sm font-semibold ${
                          step.completed ? "line-through text-slate-400" : "text-white"
                        }`}
                      >
                        {idx + 1}. {step.title}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase ${pMeta.cls}`}
                        >
                          {pMeta.label}
                        </span>
                        {step.dueDate && (
                          <button
                            type="button"
                            onClick={() => onJumpToDate?.(step.dueDate!)}
                            className="inline-flex items-center gap-1 rounded border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-mono-code text-[10px] font-medium text-amber-200 hover:border-amber-300"
                            title="View this date on the Calendar"
                          >
                            <CalendarClock className="h-3 w-3" />
                            {step.dueDate}
                          </button>
                        )}
                      </div>
                    </div>

                    {step.whyItMatters && (
                      <p className="ja-wrap mt-1 text-xs leading-relaxed text-slate-300">
                        {step.whyItMatters}
                      </p>
                    )}

                    {step.checklist.length > 0 && (
                      <ul className="mt-2 space-y-1 border-t border-sky-400/15 pt-2 text-xs text-slate-200">
                        {step.checklist.map((item, cIdx) => (
                          <li key={cIdx} className="flex min-w-0 items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00A8FF]" />
                            <span className="ja-wrap min-w-0 flex-1">{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-start gap-2 rounded-lg border border-sky-400/15 bg-[#02050B]/50 p-2.5 text-[11px] text-[#93A6C7]">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C9A45C]" />
        <span>
          These steps organize evidence and procedural preparation for your case. Confirm court deadlines and formal legal strategy with licensed counsel.
        </span>
      </div>
    </div>
  );
}
