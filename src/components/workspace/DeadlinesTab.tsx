"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  FileSearch,
  Loader2,
  MessageSquarePlus,
  Trash2,
  X,
} from "lucide-react";
import type {
  DeadlineEntryType,
  DeadlineKind,
  ExtractedFact,
  MatterDeadline,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserRole,
} from "@/lib/domain/types";

interface DeadlinesTabProps {
  workspace: MatterWorkspace;
  userRole?: UserRole;
  compactMode?: boolean;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onOpenCalendar?: (focusDate?: string) => void;
}

const KIND_LABELS: Record<DeadlineKind, string> = {
  hard_deadline: "Hard Deadline",
  cure_window: "Cure Window",
  response_due: "Response Due",
  hearing: "Hearing",
  filing: "Filing Deadline",
  payment_due: "Payment Due",
  custom: "Custom Date",
};

function daysBetweenToday(isoDate: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((targetUtc - todayUtc) / 86400000);
}

function countdownBadge(isoDate: string, completed: boolean) {
  if (completed) {
    return {
      label: "Completed",
      cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
    };
  }
  const diff = daysBetweenToday(isoDate);
  if (diff < 0) {
    return {
      label: `${Math.abs(diff)}d overdue`,
      cls: "bg-rose-500/25 text-rose-200 border-rose-400/45",
    };
  }
  if (diff === 0) {
    return {
      label: "Due today",
      cls: "bg-rose-500/25 text-rose-200 border-rose-400/45",
    };
  }
  if (diff <= 7) {
    return {
      label: `In ${diff}d`,
      cls: "bg-amber-500/25 text-amber-200 border-amber-400/45",
    };
  }
  return {
    label: `In ${diff}d`,
    cls: "bg-sky-500/20 text-[#00A8FF] border-sky-400/30",
  };
}

export function DeadlinesTab({
  workspace,
  userRole = "attorney",
  compactMode = false,
  onWorkspaceUpdated,
  onInspectAnchor,
  onOpenCalendar,
}: DeadlinesTabProps) {
  const isClient = userRole === "client";
  const { matter, facts } = workspace;
  const deadlines = workspace.deadlines || [];

  const [formMode, setFormMode] = useState<null | "add" | "suggest">(null);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [kind, setKind] = useState<DeadlineKind>("custom");
  const [priority, setPriority] = useState<"critical" | "high" | "normal">("high");
  const [description, setDescription] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const factById = useMemo(() => {
    const m = new Map<string, ExtractedFact>();
    for (const f of facts) m.set(f.id, f);
    return m;
  }, [facts]);

  const datedFacts = useMemo(
    () =>
      facts
        .filter(
          (f) =>
            f.eventDate &&
            f.verificationStatus !== "attorney_rejected" &&
            (f.category === "deadline" ||
              f.category === "notice" ||
              f.category === "payment" ||
              f.category === "signature")
        )
        .slice()
        .sort((a, b) => (a.eventDate || "").localeCompare(b.eventDate || "")),
    [facts]
  );

  const pendingSuggestions = useMemo(
    () =>
      deadlines.filter(
        (d) =>
          d.entryType === "client_suggestion" &&
          d.suggestionStatus === "pending_review"
      ),
    [deadlines]
  );

  const clientPersonalDeadlines = useMemo(
    () => deadlines.filter((d) => d.entryType === "client_personal"),
    [deadlines]
  );

  const clientAllSuggestions = useMemo(
    () => deadlines.filter((d) => d.entryType === "client_suggestion"),
    [deadlines]
  );

  const officialDeadlines = useMemo(
    () =>
      deadlines.filter(
        (d) => !d.entryType || d.entryType === "official"
      ),
    [deadlines]
  );

  const attorneyVisibleOpen = useMemo(
    () =>
      deadlines.filter(
        (d) =>
          !d.completed &&
          !(d.entryType === "client_suggestion" && d.suggestionStatus === "pending_review") &&
          !(d.entryType === "client_suggestion" && d.suggestionStatus === "declined")
      ),
    [deadlines]
  );

  const attorneyVisibleCompleted = useMemo(
    () =>
      deadlines.filter(
        (d) =>
          d.completed &&
          !(d.entryType === "client_suggestion" && d.suggestionStatus === "declined")
      ),
    [deadlines]
  );

  async function handleAddDeadline(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !dueDate || !formMode) return;
    setBusyId("add");
    setError(null);
    const entryType: DeadlineEntryType = isClient
      ? formMode === "suggest"
        ? "client_suggestion"
        : "client_personal"
      : "official";

    try {
      const res = await fetch(`/api/matters/${matter.id}/deadlines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          dueDate,
          kind,
          priority,
          entryType,
          description: description.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not add deadline.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
      setTitle("");
      setDueDate("");
      setDescription("");
      setFormMode(null);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleCompleted(d: MatterDeadline) {
    setBusyId(d.id);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}/deadlines/${d.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: !d.completed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not update deadline.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSuggestionDecision(
    d: MatterDeadline,
    decision: "approve" | "decline"
  ) {
    setBusyId(`sug-${d.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}/deadlines/${d.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ suggestionDecision: decision }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not process suggestion.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeDeadline(d: MatterDeadline) {
    setBusyId(`del-${d.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}/deadlines/${d.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not remove deadline.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  function renderDeadlineRow(
    d: MatterDeadline,
    options?: { canComplete?: boolean; canDelete?: boolean }
  ) {
    const canComplete = options?.canComplete ?? !isClient;
    const canDelete = options?.canDelete ?? !isClient;
    const badge = countdownBadge(d.dueDate, d.completed);
    const linkedFact = d.relatedFactId ? factById.get(d.relatedFactId) : undefined;
    const busy =
      busyId === d.id || busyId === `del-${d.id}` || busyId === `sug-${d.id}`;

    return (
      <div
        key={d.id}
        className={`min-w-0 rounded-lg border p-3 ja-card ${
          d.completed
            ? "border-sky-400/15 bg-[#02050B]/45 opacity-70"
            : d.priority === "critical"
            ? "border-rose-400/40 bg-rose-950/25"
            : d.priority === "high"
            ? "border-amber-400/35 bg-amber-950/20"
            : "border-sky-400/20 bg-[#02050B]/70"
        }`}
      >
        <div className="flex items-start gap-2.5">
          {canComplete ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleCompleted(d)}
              aria-label={d.completed ? `Reopen ${d.title}` : `Complete ${d.title}`}
              className="mt-0.5 shrink-0 text-[#00A8FF] hover:text-emerald-300"
            >
              {busyId === d.id ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : d.completed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <Circle className="h-4 w-4" />
              )}
            </button>
          ) : (
            <span className="mt-0.5 shrink-0 text-[#93A6C7]">
              {d.completed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <Clock className="h-4 w-4 text-[#00A8FF]" />
              )}
            </span>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenCalendar?.(d.dueDate)}
                  className="rounded bg-[#081C38] px-2 py-0.5 font-mono-code text-[11px] font-semibold text-white hover:text-[#00A8FF]"
                  title="Show on Calendar"
                >
                  {d.dueDate}
                </button>
                <span className="rounded border border-sky-400/20 bg-[#061329] px-1.5 py-0.5 font-mono-code text-[10px] uppercase text-[#93A6C7]">
                  {KIND_LABELS[d.kind] ?? d.kind}
                </span>
                {d.entryType === "client_personal" && (
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono-code text-[10px] uppercase text-[#00A8FF]">
                    Personal
                  </span>
                )}
                {d.entryType === "client_suggestion" && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono-code text-[10px] uppercase ${
                      d.suggestionStatus === "approved"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : d.suggestionStatus === "declined"
                        ? "bg-rose-500/20 text-rose-200"
                        : "bg-purple-500/20 text-purple-200"
                    }`}
                  >
                    {d.suggestionStatus === "approved"
                      ? "Approved by Counsel"
                      : d.suggestionStatus === "declined"
                      ? "Declined"
                      : "Pending Counsel Review"}
                  </span>
                )}
                {!isClient && (
                  <span className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                    {d.source}
                  </span>
                )}
              </div>
              <span
                className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-semibold ${badge.cls}`}
              >
                {badge.label}
              </span>
            </div>

            <h4
              className={`ja-wrap mt-1 text-sm font-semibold ${
                d.completed ? "line-through text-slate-400" : "text-white"
              }`}
            >
              {d.title}
            </h4>
            {d.description && (
              <p className="ja-wrap mt-0.5 text-xs text-slate-300">{d.description}</p>
            )}
            {d.attorneyResponseNote && (
              <p className="ja-wrap mt-1 text-[11px] text-[#93A6C7]">
                <strong className="text-white">Counsel note:</strong>{" "}
                {d.attorneyResponseNote}
              </p>
            )}

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {linkedFact?.anchor && (
                  <button
                    type="button"
                    onClick={() => onInspectAnchor(linkedFact.anchor!)}
                    className="ja-btn inline-flex items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2 py-0.5 text-[11px] text-[#00A8FF] hover:border-[#00A8FF]"
                  >
                    <FileSearch className="h-3 w-3" />
                    {linkedFact.anchor.documentName} · p.{linkedFact.anchor.pageNumber}
                  </button>
                )}
              </div>
              {canDelete && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void removeDeadline(d)}
                  aria-label={`Delete ${d.title}`}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-rose-950/50 hover:text-rose-200"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={compactMode ? "min-w-0 space-y-2.5" : "min-w-0 space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3.5">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#00A8FF]">
            <Clock className="h-4 w-4 shrink-0" />
            Important Dates &amp; Legal Deadlines
          </h3>
          <p className="mt-0.5 text-xs text-[#93A6C7]">
            {isClient
              ? "View case dates managed by your legal team, track your personal deadlines, or suggest a date to counsel."
              : "Track hard filing dates, contractual cure periods, notice dates, and review client date suggestions."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenCalendar && (
            <button
              type="button"
              onClick={() => onOpenCalendar()}
              className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#081C38] px-2.5 py-1.5 text-xs font-medium text-[#00A8FF] hover:border-[#00A8FF]"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Open Calendar
            </button>
          )}
          {isClient ? (
            <>
              <button
                type="button"
                onClick={() => setFormMode(formMode === "add" ? null : "add")}
                className="ja-btn inline-flex items-center gap-1.5 rounded-lg bg-[#087CFF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#00A8FF]"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                Add Personal Deadline
              </button>
              <button
                type="button"
                onClick={() =>
                  setFormMode(formMode === "suggest" ? null : "suggest")
                }
                className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-purple-400/40 bg-purple-950/40 px-3 py-1.5 text-xs font-semibold text-purple-100 hover:bg-purple-900/50"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Suggest to Attorney
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setFormMode(formMode === "add" ? null : "add")}
              className="ja-btn inline-flex items-center gap-1.5 rounded-lg bg-[#087CFF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#00A8FF]"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Add Deadline
            </button>
          )}
        </div>
      </div>

      {matter.curePeriodDays !== undefined && (
        <div className="rounded-lg border border-amber-400/30 bg-amber-950/25 px-3.5 py-2 text-xs text-amber-100">
          <strong>Contractual Cure Period:</strong> {matter.curePeriodDays} calendar days notice to cure prior to termination or suit.
        </div>
      )}

      {formMode && (
        <form
          onSubmit={handleAddDeadline}
          className="ja-panel-in space-y-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-3.5 text-xs"
        >
          <p className="font-semibold text-white">
            {formMode === "suggest"
              ? "Suggest a Deadline or Date Change to Your Attorney"
              : isClient
              ? "Add a Personal Deadline or Reminder"
              : "Add Important Date or Deadline"}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                formMode === "suggest"
                  ? "e.g., Mediation date or response deadline from notice"
                  : "e.g., Response to Demand Letter Due"
              }
              className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder-[#93A6C7]/50 focus:border-[#00A8FF] focus:outline-none sm:col-span-2"
            />
            <div>
              <label className="mb-1 block text-[11px] text-[#93A6C7]">Date</label>
              <input
                required
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[#93A6C7]">Type</label>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as DeadlineKind)}
                  className="w-full rounded border border-sky-400/25 bg-[#02050B] px-2 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  {Object.entries(KIND_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#93A6C7]">Priority</label>
                <select
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as "critical" | "high" | "normal")
                  }
                  className="w-full rounded border border-sky-400/25 bg-[#02050B] px-2 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                </select>
              </div>
            </div>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                formMode === "suggest"
                  ? "Explain why this date matters or what document it came from"
                  : "Optional notes (e.g., court rule or service requirement)"
              }
              className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder-[#93A6C7]/50 focus:border-[#00A8FF] focus:outline-none sm:col-span-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormMode(null)}
              className="rounded border border-sky-400/25 px-3 py-1 text-xs text-[#93A6C7] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === "add"}
              className="rounded bg-[#087CFF] px-3 py-1 text-xs font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-50"
            >
              {busyId === "add"
                ? "Saving..."
                : formMode === "suggest"
                ? "Send Suggestion"
                : "Save Deadline"}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {/* ATTORNEY: Pending Client Deadline Suggestions */}
      {!isClient && pendingSuggestions.length > 0 && (
        <div className="space-y-2.5 rounded-xl border border-purple-400/35 bg-purple-950/25 p-3.5">
          <h4 className="flex items-center gap-1.5 font-mono-code text-[11px] font-semibold uppercase tracking-wider text-purple-200">
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Client Deadline Suggestions ({pendingSuggestions.length})
          </h4>
          {pendingSuggestions.map((d) => (
            <div
              key={d.id}
              className="rounded-lg border border-purple-400/25 bg-[#02050B]/70 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-[#081C38] px-2 py-0.5 font-mono-code text-[11px] font-semibold text-white">
                    {d.dueDate}
                  </span>
                  <span className="rounded border border-sky-400/20 px-1.5 py-0.5 font-mono-code text-[10px] uppercase text-[#93A6C7]">
                    {KIND_LABELS[d.kind] ?? d.kind}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === `sug-${d.id}`}
                    onClick={() => void handleSuggestionDecision(d, "approve")}
                    className="ja-btn inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Check className="h-3 w-3" />
                    Approve to Calendar
                  </button>
                  <button
                    type="button"
                    disabled={busyId === `sug-${d.id}`}
                    onClick={() => void handleSuggestionDecision(d, "decline")}
                    className="ja-btn inline-flex items-center gap-1 rounded border border-rose-400/35 bg-rose-950/40 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-900/50 disabled:opacity-50"
                  >
                    <X className="h-3 w-3" />
                    Decline
                  </button>
                </div>
              </div>
              <p className="mt-1.5 font-semibold text-white">{d.title}</p>
              {d.description && (
                <p className="mt-0.5 text-slate-300">{d.description}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {isClient ? (
        <>
          <div className="space-y-2.5">
            <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#93A6C7]">
              Official Case Deadlines ({officialDeadlines.length})
            </h4>
            {officialDeadlines.length === 0 ? (
              <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/60 p-3.5 text-xs text-[#93A6C7]">
                No official case deadlines recorded yet. You can add personal reminders or suggest a date to your attorney above.
              </div>
            ) : (
              officialDeadlines.map((d) =>
                renderDeadlineRow(d, { canComplete: false, canDelete: false })
              )
            )}
          </div>

          <div className="space-y-2.5">
            <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#93A6C7]">
              My Personal Deadlines ({clientPersonalDeadlines.length})
            </h4>
            {clientPersonalDeadlines.length === 0 ? (
              <p className="text-xs text-[#93A6C7]">
                No personal deadlines yet. Use <strong className="text-white">Add Personal Deadline</strong> to track your own reminders.
              </p>
            ) : (
              clientPersonalDeadlines.map((d) =>
                renderDeadlineRow(d, { canComplete: true, canDelete: true })
              )
            )}
          </div>

          {clientAllSuggestions.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-purple-200">
                My Suggestions to Counsel ({clientAllSuggestions.length})
              </h4>
              {clientAllSuggestions.map((d) =>
                renderDeadlineRow(d, {
                  canComplete: false,
                  canDelete: d.suggestionStatus === "pending_review",
                })
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="space-y-2.5">
            <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#93A6C7]">
              Active Deadlines ({attorneyVisibleOpen.length})
            </h4>
            {attorneyVisibleOpen.length === 0 ? (
              <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/60 p-3.5 text-xs text-[#93A6C7]">
                No active deadlines recorded yet. Click <strong className="text-white">Add Deadline</strong> to mark an important date.
              </div>
            ) : (
              attorneyVisibleOpen.map((d) =>
                renderDeadlineRow(d, { canComplete: true, canDelete: true })
              )
            )}
          </div>

          {attorneyVisibleCompleted.length > 0 && (
            <div className="space-y-2">
              <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#93A6C7]">
                Completed ({attorneyVisibleCompleted.length})
              </h4>
              {attorneyVisibleCompleted.map((d) =>
                renderDeadlineRow(d, { canComplete: true, canDelete: true })
              )}
            </div>
          )}
        </>
      )}

      {/* Key Document-Linked Dates Reference */}
      <div className="space-y-2 border-t border-sky-400/15 pt-3">
        <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#93A6C7]">
          Key Document-Linked Dates ({datedFacts.length})
        </h4>
        {datedFacts.length === 0 ? (
          <p className="text-xs text-[#93A6C7]">
            No contract execution, notice, or payment dates extracted yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            {datedFacts.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-sky-400/15 bg-[#02050B]/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenCalendar?.(f.eventDate)}
                      className="rounded bg-[#081C38] px-1.5 py-0.5 font-mono-code text-[11px] font-semibold text-[#00A8FF] hover:underline"
                    >
                      {f.eventDate}
                    </button>
                    <span className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                      {f.category.replace("_", " ")}
                    </span>
                    <span className="ja-wrap font-medium text-white">{f.title}</span>
                  </div>
                </div>
                {f.anchor && (
                  <button
                    type="button"
                    onClick={() => onInspectAnchor(f.anchor!)}
                    className="inline-flex items-center gap-1 rounded border border-sky-400/20 bg-[#081C38] px-2 py-0.5 text-[11px] text-[#00A8FF] hover:border-[#00A8FF]"
                  >
                    <FileSearch className="h-3 w-3" />
                    p.{f.anchor.pageNumber}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
