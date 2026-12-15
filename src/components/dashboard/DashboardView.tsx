"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FilePlus2,
  FolderOpen,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";

interface DashboardViewProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  onStartNewCase: () => void;
  onOpenCase: (matterId: string) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
}

type FilterMode = "all" | "urgent" | "review" | "accepted";

function formatUsd(cents?: number): string {
  if (cents === undefined || cents === null) return "—";
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function DashboardView({
  user,
  queue,
  loading,
  onStartNewCase,
  onOpenCase,
  onDeleteCase,
}: DashboardViewProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const urgentCount = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.matter.urgency === "critical_deadline" ||
          q.matter.conflictStatus === "potential_conflict"
      ).length,
    [queue]
  );

  const totalReadableFiles = useMemo(
    () =>
      queue.reduce(
        (sum, q) =>
          sum + q.metrics.coverage.parsedOk + q.metrics.coverage.ocrCompleted,
        0
      ),
    [queue]
  );

  const totalFiles = useMemo(
    () => queue.reduce((sum, q) => sum + q.metrics.coverage.totalFiles, 0),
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
      if (filter === "urgent") {
        if (
          m.urgency !== "critical_deadline" &&
          m.conflictStatus !== "potential_conflict"
        ) {
          return false;
        }
      } else if (filter === "review") {
        if (m.stage === "accepted" || m.stage === "declined") return false;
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
      : user.role === "attorney"
      ? "Supervising Attorney"
      : user.role === "staff"
      ? "Legal Operations Staff"
      : "Client Workspace";

  return (
    <div className="ja-fade-in space-y-6">
      {/* Calm Greeting & Primary Start New Case CTA */}
      <div className="rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#061329] via-[#061329] to-[#081C38] p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[#00A8FF]/40 bg-[#087CFF]/15 px-2.5 py-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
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
              {user.role === "attorney" || user.role === "admin"
                ? "Here's everything on your desk. Jump into a case packet below, or start a new one anytime by dropping in client files."
                : "Here's where your cases stand! Open any case to see updates, or start a new one by dropping in your files and folders."}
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

        {/* Summary KPI Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Authorized Cases
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-white">
              {queue.length}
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
              Files Scanned & Indexed
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-white">
              {totalReadableFiles}{" "}
              <span className="text-base font-normal text-[#93A6C7]">
                / {totalFiles}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Avg Source Verification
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
            { id: "all" as FilterMode, label: `All Cases (${queue.length})` },
            { id: "urgent" as FilterMode, label: `Escalated / Urgent (${urgentCount})` },
            { id: "review" as FilterMode, label: "Needs Review" },
            { id: "accepted" as FilterMode, label: "Accepted" },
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
            placeholder="Search cases, parties, state..."
            className="w-full rounded-lg border border-sky-400/20 bg-[#061329] py-2 pl-9 pr-3 text-xs text-white placeholder:text-[#93A6C7]/70 focus:border-[#00A8FF] focus:outline-none"
          />
        </div>
      </div>

      {/* Case List */}
      {loading && queue.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-sky-400/20 bg-[#061329] p-16 text-sm text-[#93A6C7]">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#00A8FF]" />
          Loading your authorized cases...
        </div>
      ) : filteredQueue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sky-400/25 bg-[#061329]/70 p-12 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-[#00A8FF]" />
          <h3 className="mt-3 text-lg font-semibold text-white">
            {queue.length === 0
              ? "No cases yet — start your first case in seconds"
              : "No cases match your current filter"}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#93A6C7]">
            {queue.length === 0
              ? "Upload a folder or collection of contracts, emails, invoices, and notices. The AI will scan every file and produce a verified packet for attorney review."
              : "Try clearing the search query or switching tabs."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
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
            const isConfirming = confirmDeleteId === m.id;

            return (
              <div
                key={m.id}
                className="relative flex min-w-0 cursor-pointer flex-col justify-between rounded-xl border border-sky-400/20 bg-[#061329] p-5 transition hover:border-[#00A8FF]/70 hover:bg-[#081C38]/85 ja-card"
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
                    {m.clientEmail ? ` (${m.clientEmail})` : ""} · {m.disputeType} · {m.jurisdiction} · Claimed:{" "}
                    <strong className="text-white">
                      {formatUsd(m.claimedAmountCents)}
                    </strong>
                  </p>

                  {item.analysisJob?.running ? (
                    <p className="mt-2.5 flex min-w-0 items-center gap-1.5 rounded-lg border border-[#00A8FF]/25 bg-[#081C38]/80 px-2.5 py-1.5 text-xs text-sky-100">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00A8FF]" />
                      <span className="truncate">AI running — reviewing your files...</span>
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
                          ? `AI scanning (${item.metrics.coverage.totalFiles})`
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
                          item.analysisJob?.running && item.metrics.unresolvedContradictions === 0
                            ? "text-[#00A8FF]"
                            : item.metrics.unresolvedContradictions > 0
                            ? "text-amber-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {item.analysisJob?.running && item.metrics.unresolvedContradictions === 0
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
                          onClick={() => handleConfirmDelete(m.id)}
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
    </div>
  );
}
