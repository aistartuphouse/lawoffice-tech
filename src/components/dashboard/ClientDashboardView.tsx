"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  FilePlus2,
  FolderOpen,
  HelpCircle,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import { getClientStageDisplay } from "@/lib/domain/client-stage-labels";

interface ClientDashboardViewProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  onStartNewCase: () => void;
  onOpenCase: (matterId: string) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
}

type ClientFilterMode = "all" | "action_needed" | "in_review" | "active";

function formatUsd(cents?: number): string {
  if (cents === undefined || cents === null) return "—";
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ClientDashboardView({
  user,
  queue,
  loading,
  onStartNewCase,
  onOpenCase,
  onDeleteCase,
}: ClientDashboardViewProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ClientFilterMode>("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const totalPendingQuestions = useMemo(
    () => queue.reduce((sum, q) => sum + q.metrics.pendingClarifications, 0),
    [queue]
  );

  const totalUpcomingDeadlines = useMemo(
    () => queue.reduce((sum, q) => sum + (q.upcomingDeadlines ?? 0), 0),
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

  const actionNeededCount = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.metrics.pendingClarifications > 0 ||
          q.matter.stage === "client_clarification" ||
          q.matter.urgency === "critical_deadline"
      ).length,
    [queue]
  );

  const inReviewCount = useMemo(
    () =>
      queue.filter(
        (q) => q.matter.stage !== "accepted" && q.matter.stage !== "declined"
      ).length,
    [queue]
  );

  const activeCount = useMemo(
    () => queue.filter((q) => q.matter.stage === "accepted").length,
    [queue]
  );

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queue.filter((item) => {
      const m = item.matter;
      if (filter === "action_needed") {
        if (
          item.metrics.pendingClarifications === 0 &&
          m.stage !== "client_clarification" &&
          m.urgency !== "critical_deadline"
        ) {
          return false;
        }
      } else if (filter === "in_review") {
        if (m.stage === "accepted" || m.stage === "declined") return false;
      } else if (filter === "active") {
        if (m.stage !== "accepted") return false;
      }

      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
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

  return (
    <div className="ja-fade-in space-y-6">
      {/* Calm Client Portal Header */}
      <div className="rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#061329] via-[#061329] to-[#081C38] p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[#00A8FF]/40 bg-[#087CFF]/15 px-2.5 py-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
                Client Portal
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
              Track where your cases stand, answer questions from your legal team, manage your deadlines, or draft self-help documents anytime.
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

        {/* Client-Friendly Summary Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              My Cases
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-white">
              {queue.length}
            </p>
          </div>
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Questions Waiting
            </p>
            <p
              className={`mt-1 font-display text-3xl font-bold ${
                totalPendingQuestions > 0 ? "text-purple-300" : "text-emerald-400"
              }`}
            >
              {totalPendingQuestions}
            </p>
          </div>
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Upcoming Deadlines
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-[#00A8FF]">
              {totalUpcomingDeadlines}
            </p>
          </div>
          <div className="rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-4">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Uploaded Records
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-white">
              {totalReadableFiles}{" "}
              <span className="text-base font-normal text-[#93A6C7]">
                / {totalFiles}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all" as ClientFilterMode, label: `All Cases (${queue.length})` },
            {
              id: "action_needed" as ClientFilterMode,
              label: `Action Needed (${actionNeededCount})`,
            },
            {
              id: "in_review" as ClientFilterMode,
              label: `In Review (${inReviewCount})`,
            },
            {
              id: "active" as ClientFilterMode,
              label: `Active Cases (${activeCount})`,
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
            placeholder="Search your cases, opposing party..."
            className="w-full rounded-lg border border-sky-400/20 bg-[#061329] py-2 pl-9 pr-3 text-xs text-white placeholder:text-[#93A6C7]/70 focus:border-[#00A8FF] focus:outline-none"
          />
        </div>
      </div>

      {/* Client Case Cards */}
      {loading && queue.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-sky-400/20 bg-[#061329] p-16 text-sm text-[#93A6C7]">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#00A8FF]" />
          Loading your cases...
        </div>
      ) : filteredQueue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sky-400/25 bg-[#061329]/70 p-12 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-[#00A8FF]" />
          <h3 className="mt-3 text-lg font-semibold text-white">
            {queue.length === 0
              ? "No cases yet — start your first case in minutes"
              : "No cases match this filter"}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#93A6C7]">
            {queue.length === 0
              ? "Drop in contracts, emails, invoices, or notices. We'll organize your timeline and prepare everything for you and your legal team."
              : "Try clearing the search query or switching tabs."}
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
            const stageInfo = getClientStageDisplay(m.stage);
            const readable =
              item.metrics.coverage.parsedOk +
              item.metrics.coverage.ocrCompleted;
            const isUrgent = m.urgency === "critical_deadline";
            const pendingQ = item.metrics.pendingClarifications;
            const isConfirming = confirmDeleteId === m.id;
            const canDelete = m.ownerUserId === user.id;

            return (
              <div
                key={m.id}
                className="ja-card relative flex min-w-0 cursor-pointer flex-col justify-between rounded-xl border border-sky-400/20 bg-[#061329] p-5 transition hover:border-[#00A8FF]/70 hover:bg-[#081C38]/85"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono-code text-[10px] font-semibold uppercase ${
                          item.analysisJob?.running
                            ? "inline-flex items-center gap-1 border-[#00A8FF]/40 bg-[#087CFF]/20 text-[#00A8FF]"
                            : stageInfo.badgeClass
                        }`}
                      >
                        {item.analysisJob?.running && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {item.analysisJob?.running
                          ? "Organizing Files"
                          : stageInfo.label}
                      </span>
                      {isUrgent && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/25 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-rose-200">
                          <ShieldAlert className="h-3 w-3" />
                          Urgent Date {m.hardDeadlineDate || ""}
                        </span>
                      )}
                      {pendingQ > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/25 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-purple-200">
                          <HelpCircle className="h-3 w-3" />
                          {pendingQ} question{pendingQ === 1 ? "" : "s"} for you
                        </span>
                      )}
                    </div>
                    <span className="font-mono-code text-[10px] text-[#93A6C7]">
                      Updated {new Date(m.updatedAt).toLocaleDateString()}
                    </span>
                  </div>

                  <h3 className="ja-wrap mt-2.5 text-base font-bold text-white">
                    {m.title}
                  </h3>
                  <p className="ja-wrap mt-0.5 text-xs text-[#93A6C7]">
                    Opposing: <strong className="text-white">{m.opposingParty}</strong> ·{" "}
                    {m.disputeType} · {m.jurisdiction} · Amount:{" "}
                    <strong className="text-white">
                      {formatUsd(m.claimedAmountCents)}
                    </strong>
                  </p>

                  {item.analysisJob?.running ? (
                    <p className="mt-2.5 flex min-w-0 items-center gap-1.5 rounded-lg border border-[#00A8FF]/25 bg-[#081C38]/80 px-2.5 py-1.5 text-xs text-sky-100">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00A8FF]" />
                      <span className="truncate">
                        Reading and organizing your uploaded files...
                      </span>
                    </p>
                  ) : (
                    <p className="ja-wrap mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-300">
                      {m.clientSummary || stageInfo.description}
                    </p>
                  )}

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-sky-400/10 bg-[#02050B]/60 p-2.5 text-[11px]">
                    <div>
                      <p className="font-mono-code text-[9px] uppercase text-[#93A6C7]">
                        Files Ready
                      </p>
                      <p className="mt-0.5 font-semibold text-white">
                        {readable}/{item.metrics.coverage.totalFiles} files
                      </p>
                    </div>
                    <div>
                      <p className="font-mono-code text-[9px] uppercase text-[#93A6C7]">
                        Next Date
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 font-semibold text-[#00A8FF]">
                        <CalendarClock className="h-3 w-3 shrink-0" />
                        {item.nextDeadlineDate || "None set"}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono-code text-[9px] uppercase text-[#93A6C7]">
                        Counsel Q&amp;A
                      </p>
                      <p
                        className={`mt-0.5 font-semibold ${
                          pendingQ > 0 ? "text-purple-200" : "text-emerald-300"
                        }`}
                      >
                        {pendingQ > 0 ? `${pendingQ} waiting` : "All caught up"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/10 pt-3">
                  <span className="text-[11px] text-[#93A6C7]">
                    {stageInfo.description}
                  </span>

                  <div className="flex items-center gap-2">
                    {canDelete &&
                      (isConfirming ? (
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
                        <button
                          type="button"
                          title="Delete case"
                          onClick={() => setConfirmDeleteId(m.id)}
                          className="ja-btn relative z-10 rounded-lg border border-sky-400/15 p-1.5 text-[#93A6C7] hover:border-rose-400/40 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => onOpenCase(m.id)}
                      className="ja-btn inline-flex items-center gap-1.5 rounded-lg bg-[#087CFF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#00A8FF] after:absolute after:inset-0 after:rounded-xl after:content-['']"
                    >
                      Open My Case
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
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
