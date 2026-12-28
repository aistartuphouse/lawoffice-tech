"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  FilePlus2,
  Loader2,
  Search,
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

  const conflictPending = useMemo(
    () => queue.filter((q) => q.matter.conflictStatus !== "clear"),
    [queue]
  );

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

  return (
    <div className="ja-fade-in">
      {/* Pro Header matching lawoffice-tech/main/attorney */}
      <div className="lot-view-head">
        <div>
          <h1 className="lot-view-title">Your clients arrive prepared.</h1>
          <p className="lot-view-sub">
            {user.fullName}
            {user.organization ? ` · ${user.organization}` : ""} · source-linked case packets, conflict discipline, and drafting studio.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNewCase}
          className="lot-btn lot-btn-gold"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          Start New Case
        </button>
      </div>

      {/* Stat Row */}
      <div className="lot-stat-row">
        <div className="lot-stat gold">
          <div className="v">{reviewQueueCount}</div>
          <div className="l">Matters awaiting review</div>
        </div>
        <div className={`lot-stat${urgentCount > 0 ? " alert" : " ok"}`}>
          <div className="v">{urgentCount}</div>
          <div className="l">Urgent / conflict alerts</div>
        </div>
        <div className="lot-stat blue">
          <div className="v">{totalPendingSuggestionsAndQas}</div>
          <div className="l">Client Q&amp;A / date suggestions</div>
        </div>
        <div className="lot-stat blue">
          <div className="v">{avgProvenance}%</div>
          <div className="l">Avg quote provenance</div>
        </div>
      </div>

      {loading && queue.length === 0 ? (
        <div className="lot-panel flex items-center justify-center p-16 text-[13.5px] text-[#93A6C7]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#C9A45C]" />
          Loading your practice queue...
        </div>
      ) : queue.length === 0 ? (
        <div className="lot-empty-card">
          <div className="big">No matters on your desk yet</div>
          <p>
            Upload a client folder or document bundle to build a source-linked
            brief, chronology, and drafting studio.
          </p>
          <button
            type="button"
            onClick={onStartNewCase}
            className="lot-btn lot-btn-gold mt-5"
          >
            Start New Case
          </button>
        </div>
      ) : (
        <div className="lot-grid-2">
          {/* Matters Queue Table with Attached Tab Bar */}
          <div className="lot-panel overflow-hidden">
            <div className="lot-panel-tabs" role="tablist" aria-label="Filter matters">
              {[
                { id: "all" as AttorneyFilterMode, label: `All (${queue.length})` },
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
                  role="tab"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`lot-panel-tab${filter === tab.id ? " active" : ""}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="lot-panel-head flex-wrap gap-3">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5F7398]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search matters, clients, opposing..."
                  className="lot-input has-icon py-2 text-[12.5px]"
                />
              </div>
              <span className="lot-mono text-[10.5px] text-[#5F7398]">
                {filteredQueue.length} matter{filteredQueue.length === 1 ? "" : "s"}
              </span>
            </div>
            {filteredQueue.length === 0 ? (
              <div key={filter} className="ja-fade-in p-10 text-center text-xs text-[#93A6C7]">
                No matters match this filter. Try clearing your search query or switching tabs.
              </div>
            ) : (
            <div key={filter} className="ja-fade-in lot-tbl-wrap">
              <table className="lot-tbl">
                <thead>
                  <tr>
                    <th>Matter</th>
                    <th>Status</th>
                    <th>Prep</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredQueue.map((item) => {
                    const m = item.matter;
                    const readable =
                      item.metrics.coverage.parsedOk +
                      item.metrics.coverage.ocrCompleted;
                    const prepPct = item.metrics.provenancePassRate;
                    const isUrgent = m.urgency === "critical_deadline";
                    const hasConflict = m.conflictStatus === "potential_conflict";
                    const suggestionCount = item.pendingDeadlineSuggestions ?? 0;
                    const isConfirming = confirmDeleteId === m.id;
                    const canShare =
                      m.ownerUserId === user.id || user.role === "admin";

                    return (
                      <tr
                        key={m.id}
                        onClick={() => onOpenCase(m.id)}
                        className="cursor-pointer"
                      >
                        <td className="min-w-[200px]">
                          <button
                            type="button"
                            onClick={() => onOpenCase(m.id)}
                            className="text-left hover:text-[#C9A45C]"
                          >
                            <b className="block">{m.title}</b>
                            <span className="mt-0.5 block text-[11.5px] text-[#5F7398]">
                              Client: {m.clientName} · vs {m.opposingParty} · {formatUsd(m.claimedAmountCents)}
                            </span>
                            <span className="lot-mono mt-0.5 block text-[10.5px] text-[#5F7398]">
                              {readable}/{item.metrics.coverage.totalFiles} readable · {item.metrics.attorneyApprovedFacts}/{item.metrics.totalFacts} verified
                            </span>
                          </button>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            <span
                              className={`lot-chip${
                                item.analysisJob?.running
                                  ? " ai"
                                  : m.stage === "accepted"
                                  ? " ok"
                                  : isUrgent
                                  ? " bad"
                                  : ""
                              }`}
                            >
                              {item.analysisJob?.running && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                              {item.analysisJob?.running
                                ? "AI Running"
                                : m.stage.replace(/_/g, " ")}
                            </span>
                            {hasConflict && (
                              <span className="lot-chip warn">Conflict</span>
                            )}
                            {suggestionCount > 0 && (
                              <span className="lot-chip gold">
                                {suggestionCount} date{suggestionCount === 1 ? "" : "s"}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className="lot-prep">
                            <span className="lot-prep-bar">
                              <i style={{ width: `${Math.min(100, prepPct)}%` }} />
                            </span>
                            <span className="lot-mono text-[11px]">{prepPct}%</span>
                          </span>
                        </td>
                        <td className="text-right whitespace-nowrap">
                          <div
                            className="inline-flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={deletingId === m.id}
                                  onClick={() => void handleConfirmDelete(m.id)}
                                  className="lot-btn lot-btn-sm lot-btn-danger"
                                >
                                  {deletingId === m.id ? "..." : "Confirm"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="lot-btn lot-btn-sm lot-btn-ghost"
                                >
                                  No
                                </button>
                              </>
                            ) : (
                              <>
                                {canShare && (
                                  <button
                                    type="button"
                                    title="Share with client or team"
                                    onClick={() => setShareTarget(item)}
                                    className="lot-btn lot-btn-sm lot-btn-ghost px-2"
                                  >
                                    <UserPlus className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Delete case"
                                  onClick={() => setConfirmDeleteId(m.id)}
                                  className="lot-btn lot-btn-sm lot-btn-ghost px-2"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenCase(m.id)}
                                  className="lot-btn lot-btn-sm lot-btn-gold"
                                >
                                  Open Packet
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </div>

          {/* Compact Side Cards */}
          <div className="space-y-3">
            <div className="lot-panel">
              <div className="lot-panel-head py-2.5 px-4">
                <span className="lot-panel-title">Conflicts Discipline</span>
                <span className={`lot-chip${conflictPending.length > 0 ? " warn" : " ok"}`}>
                  {conflictPending.length} pending
                </span>
              </div>
              <div className="lot-panel-body divide-y divide-[rgba(130,170,255,0.14)] px-4 py-3 text-[12.5px]">
                {conflictPending.length === 0 ? (
                  <p className="text-[12px] text-[#5F7398]">
                    All active matters have cleared conflicts.
                  </p>
                ) : (
                  conflictPending.slice(0, 5).map((q) => (
                    <div
                      key={q.matter.id}
                      className="flex items-center justify-between gap-2.5 py-2 first:pt-0 last:pb-0"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenCase(q.matter.id)}
                        className="min-w-0 flex-1 text-left hover:text-[#C9A45C]"
                      >
                        <div className="truncate text-[#F2F6FF]">
                          {q.matter.opposingParty}
                        </div>
                        <div className="truncate text-[11px] text-[#5F7398]">
                          {q.matter.title}
                        </div>
                      </button>
                      <span className="lot-chip warn">Pending</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="lot-panel">
              <div className="lot-panel-head py-2.5 px-4">
                <span className="lot-panel-title">Why Packets Matter</span>
              </div>
              <div className="lot-panel-body px-4 py-3">
                <div className="lot-display text-[28px] font-extrabold leading-none text-[#C9A45C]">
                  &darr; ramp-up
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-[#5F7398]">
                  Summary, linked chronology, elements, and drafts arrive pre-organized.
                </p>
              </div>
            </div>
          </div>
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
