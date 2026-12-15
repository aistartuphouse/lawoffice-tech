"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  FilePlus2,
  FolderOpen,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserPlus,
} from "lucide-react";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import { MatterShareModal } from "@/components/workspace/MatterShareModal";

interface AttorneyDashboardViewProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  onStartNewCase: () => void;
  onOpenCase: (matterId: string) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
}

type AttorneyFilterMode =
  | "all"
  | "review_queue"
  | "awaiting_client"
  | "accepted";

function formatUsd(cents?: number): string {
  if (cents === undefined || cents === null) return "—";
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function AttorneyDashboardView({
  user,
  queue,
  loading,
  onStartNewCase,
  onOpenCase,
  onDeleteCase,
}: AttorneyDashboardViewProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<AttorneyFilterMode>("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<MatterQueueItem | null>(null);

  const urgentCount = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.matter.urgency === "critical_deadline" ||
          q.matter.conflictStatus === "potential_conflict"
      ).length,
    [queue]
  );

  const reviewQueueCount = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.matter.stage !== "accepted" &&
          q.matter.stage !== "declined" &&
          (q.matter.urgency === "critical_deadline" ||
            q.matter.conflictStatus === "potential_conflict" ||
            q.matter.stage === "triage" ||
            q.matter.stage === "conflict_review" ||
            q.matter.stage === "attorney_review" ||
            q.matter.stage === "uploaded_processing" ||
            q.matter.stage === "escalated_urgent")
      ).length,
    [queue]
  );

  const awaitingClientCount = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.matter.stage === "client_clarification" ||
          q.metrics.pendingClarifications > 0 ||
          (q.pendingDeadlineSuggestions ?? 0) > 0
      ).length,
    [queue]
  );

  const acceptedCount = useMemo(
    () => queue.filter((q) => q.matter.stage === "accepted").length,
    [queue]
  );

  const totalPendingSuggestionsAndQas = useMemo(
    () =>
      queue.reduce(
        (sum, q) =>
          sum +
          q.metrics.pendingClarifications +
          (q.pendingDeadlineSuggestions ?? 0),
        0
      ),
    [queue]
  );

  const avgProvenance = useMemo(() => {
    if (queue.length === 0) return 100;
    return Math.round(
      queue.reduce((sum, q) => sum + q.metrics.provenancePassRate, 0) /
        queue.length
    );
  }, [queue]);

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queue.filter((item) => {
      const m = item.matter;
      if (filter === "review_queue") {
        if (m.stage === "accepted" || m.stage === "declined") return false;
      } else if (filter === "awaiting_client") {
        const hasClientPending =
          m.stage === "client_clarification" ||
          item.metrics.pendingClarifications > 0 ||
          (item.pendingDeadlineSuggestions ?? 0) > 0;
        if (!hasClientPending) return false;
      } else if (filter === "accepted") {
        if (m.stage !== "accepted") return false;
      }

      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.clientName.toLowerCase().includes(q) ||
        m.clientEmail.toLowerCase().includes(q) ||
        m.opposingParty.toLowerCase().includes(q) ||
        m.jurisdiction.toLowerCase().includes(q) ||
        m.disputeType.toLowerCase().includes(q)
      );
    });
  }, [queue, search, filter]);

  async function handleConfirmDelete(id: string) {
    setDeletingId(id);
    try {
      await onDeleteCase(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  const roleLabel =
    user.role === "admin"
      ? "Platform Administrator"
      : user.role === "staff"
      ? "Legal Operations Staff"
      : "Supervising Attorney";

  return (
    <div className="ja-fade-in space-y-6">
      {/* Attorney Practice Header */}
      <div className="rounded-2xl border border-[#C9A45C]/30 bg-gradient-to-br from-[#061329] via-[#061329] to-[#081C38] p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[#C9A45C]/45 bg-[#C9A45C]/15 px-2.5 py-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#C9A45C]">
                {roleLabel}
              </span>
              {user.organization && (
                <span className="ja-wrap font-mono-code text-[11px] text-[#93A6C7]">
                  {user.organization}
                </span>
              )}
            </div>
            <h1 className="ja-wrap text-2xl font-bold text-white sm:text-3xl">
              Welcome back, {user.fullName}
            </h1>
            <p className="max-w-2xl text-sm text-[#93A6C7]">
              Review source-linked case packets, clear conflicts, verify extracted facts, approve client deadline suggestions, and draft filings.
            </p>
          </div>

          <button
            type="button"
            onClick={onStartNewCase}
            className="ja-btn inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-5 py-3 text-sm font-semibold text-white shadow-lg hover:opacity-95"
          >
            <FilePlus2 className="h-4 w-4" />
            Start New Case
          </button>
        </div>

        {/* Attorney Practice KPI Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Active &amp; Pending Matters
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-white">
              {queue.length}{" "}
              <span className="text-base font-normal text-[#93A6C7]">
                ({acceptedCount} engaged)
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Urgent / Conflict Alerts
            </p>
            <p
              className={`mt-1 font-display text-3xl font-bold ${
                urgentCount > 0 ? "text-amber-300" : "text-emerald-400"
              }`}
            >
              {urgentCount}
            </p>
          </div>
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Client Q&amp;A / Date Suggestions
            </p>
            <p
              className={`mt-1 font-display text-3xl font-bold ${
                totalPendingSuggestionsAndQas > 0
                  ? "text-[#00A8FF]"
                  : "text-white"
              }`}
            >
              {totalPendingSuggestionsAndQas}
            </p>
          </div>
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Avg Quote Provenance
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-emerald-400">
              {avgProvenance}%
            </p>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all" as AttorneyFilterMode, label: `All Matters (${queue.length})` },
            {
              id: "review_queue" as AttorneyFilterMode,
              label: `Review Queue (${reviewQueueCount})`,
            },
            {
              id: "awaiting_client" as AttorneyFilterMode,
              label: `Client Activity (${awaitingClientCount})`,
            },
            {
              id: "accepted" as AttorneyFilterMode,
              label: `Engaged (${acceptedCount})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`ja-btn rounded-lg px-3 py-1.5 text-xs font-semibold ${
                filter === tab.id
                  ? "bg-[#087CFF] text-white"
                  : "border border-sky-400/15 bg-[#061329] text-[#93A6C7] hover:border-sky-400/40 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#93A6C7]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search matters, clients, opposing..."
            className="w-full rounded-lg border border-sky-400/20 bg-[#061329] py-2 pl-9 pr-3 text-xs text-white placeholder:text-[#93A6C7]/70 focus:border-[#00A8FF] focus:outline-none"
          />
        </div>
      </div>

      {/* Case List */}
      {loading && queue.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-sky-400/20 bg-[#061329] p-16 text-sm text-[#93A6C7]">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#00A8FF]" />
          Loading your practice queue...
        </div>
      ) : filteredQueue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sky-400/25 bg-[#061329]/70 p-12 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-[#00A8FF]" />
          <h3 className="mt-3 text-lg font-semibold text-white">
            {queue.length === 0
              ? "No matters on your desk yet"
              : "No matters match this filter"}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#93A6C7]">
            {queue.length === 0
              ? "Drop in a client folder or document bundle to build a source-linked attorney brief, chronology, and drafting studio."
              : "Try clearing the search query or switching queue tabs."}
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={onStartNewCase}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-4 py-2.5 text-xs font-semibold text-white shadow-md hover:opacity-95"
            >
              <Sparkles className="h-4 w-4" />
              Start New Case
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredQueue.map((item) => {
            const m = item.matter;
            const readable =
              item.metrics.coverage.parsedOk +
              item.metrics.coverage.ocrCompleted;
            const isUrgent = m.urgency === "critical_deadline";
            const hasConflict = m.conflictStatus === "potential_conflict";
            const suggestionCount = item.pendingDeadlineSuggestions ?? 0;
            const isConfirming = confirmDeleteId === m.id;
            const canShare = m.ownerUserId === user.id || user.role === "admin";

            return (
              <div
                key={m.id}
                className="ja-card relative flex min-w-0 cursor-pointer flex-col justify-between rounded-xl border border-sky-400/20 bg-[#061329] p-5 transition hover:border-[#00A8FF]/70 hover:bg-[#081C38]/85"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono-code text-[10px] font-semibold uppercase ${
                          item.analysisJob?.running
                            ? "inline-flex items-center gap-1 border border-[#00A8FF]/40 bg-[#087CFF]/20 text-[#00A8FF]"
                            : m.stage === "accepted"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : m.stage === "declined"
                            ? "bg-slate-600/30 text-slate-300"
                            : "bg-sky-500/20 text-[#00A8FF]"
                        }`}
                      >
                        {item.analysisJob?.running && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {item.analysisJob?.running
                          ? "AI Running"
                          : m.stage.replace(/_/g, " ")}
                      </span>
                      {isUrgent && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/25 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-rose-200">
                          <ShieldAlert className="h-3 w-3" />
                          Deadline {m.hardDeadlineDate || "Urgent"}
                        </span>
                      )}
                      {hasConflict && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/25 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-amber-200">
                          <AlertTriangle className="h-3 w-3" />
                          Conflict Check
                        </span>
                      )}
                      {suggestionCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/25 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-purple-200">
                          <CalendarClock className="h-3 w-3" />
                          {suggestionCount} date suggestion{suggestionCount === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                    <span className="font-mono-code text-[10px] text-[#93A6C7]">
                      {new Date(m.updatedAt).toLocaleDateString()}
                    </span>
                  </div>

                  <h3 className="ja-wrap mt-2.5 text-base font-bold text-white">
                    {m.title}
                  </h3>
                  <p className="ja-wrap mt-0.5 text-xs text-[#93A6C7]">
                    Client: <strong className="text-white">{m.clientName}</strong>
                    {m.clientEmail ? ` (${m.clientEmail})` : ""} · Opposing:{" "}
                    <strong className="text-white">{m.opposingParty}</strong> ·{" "}
                    {m.jurisdiction} · Claimed:{" "}
                    <strong className="text-white">
                      {formatUsd(m.claimedAmountCents)}
                    </strong>
                  </p>

                  {item.analysisJob?.running ? (
                    <p className="mt-2.5 flex min-w-0 items-center gap-1.5 rounded-lg border border-[#00A8FF]/25 bg-[#081C38]/80 px-2.5 py-1.5 text-xs text-sky-100">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00A8FF]" />
                      <span className="truncate">AI running — reviewing case files...</span>
                    </p>
                  ) : m.clientSummary ? (
                    <p className="ja-wrap mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-300">
                      {m.clientSummary}
                    </p>
                  ) : null}

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-sky-400/10 bg-[#02050B]/60 p-2.5 text-[11px]">
                    <div>
                      <p className="font-mono-code text-[9px] uppercase text-[#93A6C7]">
                        Coverage
                      </p>
                      <p className="mt-0.5 font-semibold text-white">
                        {item.analysisJob?.running && readable === 0
                          ? `Scanning (${item.metrics.coverage.totalFiles})`
                          : `${readable}/${item.metrics.coverage.totalFiles} readable`}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono-code text-[9px] uppercase text-[#93A6C7]">
                        Quote Proof
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 font-semibold text-emerald-300">
                        <FileCheck2 className="h-3 w-3" />
                        {item.analysisJob?.running && item.metrics.totalFacts === 0
                          ? "Scanning..."
                          : `${item.metrics.provenancePassRate}%`}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono-code text-[9px] uppercase text-[#93A6C7]">
                        Red Flags
                      </p>
                      <p
                        className={`mt-0.5 font-semibold ${
                          item.analysisJob?.running &&
                          item.metrics.unresolvedContradictions === 0
                            ? "text-[#00A8FF]"
                            : item.metrics.unresolvedContradictions > 0
                            ? "text-amber-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {item.analysisJob?.running &&
                        item.metrics.unresolvedContradictions === 0
                          ? "Scanning..."
                          : `${item.metrics.unresolvedContradictions} alert(s)`}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/10 pt-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#93A6C7]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>
                      {item.metrics.attorneyApprovedFacts}/
                      {item.metrics.totalFacts} facts verified
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isConfirming ? (
                      <div className="relative z-10 flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === m.id}
                          onClick={() => void handleConfirmDelete(m.id)}
                          className="ja-btn rounded-md bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          {deletingId === m.id ? "Removing..." : "Confirm Delete"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="ja-btn rounded-md border border-sky-400/20 px-2 py-1.5 text-[11px] text-[#93A6C7] hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        {canShare && (
                          <button
                            type="button"
                            title="Share with client or team"
                            onClick={() => setShareTarget(item)}
                            className="ja-btn relative z-10 inline-flex items-center gap-1 rounded-lg border border-sky-400/20 bg-[#02050B]/60 px-2.5 py-1.5 text-[11px] font-medium text-[#93A6C7] hover:border-[#00A8FF] hover:text-white"
                          >
                            <UserPlus className="h-3.5 w-3.5 text-[#00A8FF]" />
                            Share
                          </button>
                        )}
                        <button
                          type="button"
                          title="Delete case"
                          onClick={() => setConfirmDeleteId(m.id)}
                          className="ja-btn relative z-10 rounded-lg border border-sky-400/15 p-1.5 text-[#93A6C7] hover:border-rose-400/40 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCase(m.id)}
                          className="ja-btn inline-flex items-center gap-1.5 rounded-lg bg-[#087CFF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#00A8FF] after:absolute after:inset-0 after:rounded-xl after:content-['']"
                        >
                          Open Case Packet
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {shareTarget && (
        <MatterShareModal
          matterId={shareTarget.matter.id}
          matterTitle={shareTarget.matter.title}
          defaultEmail={shareTarget.matter.clientEmail}
          onClose={() => setShareTarget(null)}
        />
      )}
    </div>
  );
}
