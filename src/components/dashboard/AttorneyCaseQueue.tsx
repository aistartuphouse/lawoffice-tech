"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  FilePlus2,
  Loader2,
  Trash2,
  UserPlus,
} from "lucide-react";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import {
  CASE_QUEUES,
  countQueues,
  hasPotentialConflict,
  isUrgent,
  type CaseQueueFilter,
} from "@/lib/attorney/practice";
import { words } from "@/lib/text/words";
import { BalanceLoader, EmptyArt } from "@/components/ui/Brand";
import { NoResults } from "@/components/ui/NoResults";
import { MatterShareModal } from "@/components/workspace/MatterShareModal";
import { ClientSearchBar } from "./ClientSearchBar";

interface AttorneyCaseQueueProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  onStartNewCase: () => void;
  onOpenCase: (matterId: string) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
  onSharingChanged?: () => void;
}

function formatUsd(cents?: number): string {
  if (cents === undefined || cents === null) return "Not given";
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** An administrator's own cases, by review status: the "My Workspace" screen. */
export function AttorneyCaseQueue({
  user,
  queue,
  loading,
  onStartNewCase,
  onOpenCase,
  onDeleteCase,
  onSharingChanged,
}: AttorneyCaseQueueProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<CaseQueueFilter>("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<MatterQueueItem | null>(null);

  const counts = useMemo(() => countQueues(queue), [queue]);
  const alerts = queue.filter((item) => isUrgent(item) || hasPotentialConflict(item)).length;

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
    const matchesFilter =
      CASE_QUEUES.find(({ id }) => id === filter)?.matches ?? (() => true);
    return queue.filter((item) => {
      const m = item.matter;
      if (!matchesFilter(item)) return false;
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
      <div className="lot-view-head">
        <div>
          <h1 className="lot-view-title">
            Your clients arrive prepared.
          </h1>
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
          <div className="v">{counts.review_queue}</div>
          <div className="l">Matters awaiting review</div>
        </div>
        <div className={`lot-stat${alerts > 0 ? " alert" : " ok"}`}>
          <div className="v">{alerts}</div>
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
        <div className="lot-panel at-state" role="status">
          <BalanceLoader />
          <p>Loading your cases…</p>
        </div>
      ) : queue.length === 0 ? (
        <div className="lot-panel at-state">
          <EmptyArt name="case" />
          <h2>No matters on your desk yet</h2>
          <p>
            Upload a client folder or document bundle to build a source-linked
            brief, chronology, and drafting studio.
          </p>
          <button
            type="button"
            onClick={onStartNewCase}
            className="lot-btn lot-btn-gold at-btn"
          >
            Start New Case
          </button>
        </div>
      ) : (
        <div className="lot-grid-2">
          {/* Matters Queue Table with Attached Tab Bar */}
          <div className="lot-panel overflow-hidden">
            <div className="lot-panel-tabs" role="tablist" aria-label="Filter matters">
              {CASE_QUEUES.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`lot-panel-tab${filter === tab.id ? " active" : ""}`}
                >
                  {tab.label} ({counts[tab.id]})
                </button>
              ))}
            </div>
            <div className="lot-panel-head flex-wrap gap-3">
              <div className="w-full sm:max-w-sm">
                <ClientSearchBar
                  value={search}
                  onChange={setSearch}
                  placeholder="Search matters, clients or opposing parties"
                />
              </div>
              <span role="status" className="text-[14px] tabular-nums text-[var(--ja-muted)]">
                {filteredQueue.length} matter{filteredQueue.length === 1 ? "" : "s"}
              </span>
            </div>
            {filteredQueue.length === 0 ? (
              <NoResults
                clearLabel="Show all matters"
                onClear={() => {
                  setSearch("");
                  setFilter("all");
                }}
              />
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
                            className="text-left hover:text-[var(--ja-gold)]"
                          >
                            <b className="block">{m.title}</b>
                            <span className="mt-0.5 block text-[14px] text-[var(--ja-muted)]">
                              Client: {m.clientName} · vs {m.opposingParty} · {formatUsd(m.claimedAmountCents)}
                            </span>
                            <span className="mt-0.5 block text-[14px] tabular-nums text-[var(--ja-muted)]">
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
                                ? "Reading files"
                                : words(m.stage)}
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
                            <span className="text-[14px] tabular-nums">{prepPct}%</span>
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
                                  {deletingId === m.id ? "Deleting…" : "Delete"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="lot-btn lot-btn-sm lot-btn-ghost"
                                >
                                  Keep
                                </button>
                              </>
                            ) : (
                              <>
                                {canShare && (
                                  <button
                                    type="button"
                                    title="Share with client or team"
                                    aria-label={`Share ${m.title}`}
                                    onClick={() => setShareTarget(item)}
                                    className="lot-btn lot-btn-sm lot-btn-ghost px-2"
                                  >
                                    <UserPlus className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {canShare && (
                                  <button
                                    type="button"
                                    title="Delete case"
                                    aria-label={`Delete ${m.title}`}
                                    onClick={() => setConfirmDeleteId(m.id)}
                                    className="lot-btn lot-btn-sm lot-btn-ghost px-2"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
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
                <span className="lot-panel-title">Conflict checks</span>
                <span className={`lot-chip${conflictPending.length > 0 ? " warn" : " ok"}`}>
                  {conflictPending.length} pending
                </span>
              </div>
              <div className="lot-panel-body divide-y divide-[var(--ja-line)] px-4 py-3 text-[15px]">
                {conflictPending.length === 0 ? (
                  <p className="text-[15px] text-[var(--ja-muted)]">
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
                        className="min-w-0 flex-1 text-left hover:text-[var(--ja-gold)]"
                      >
                        <div className="truncate text-[var(--ja-ink)]">
                          {q.matter.opposingParty}
                        </div>
                        <div className="truncate text-[14px] text-[var(--ja-muted)]">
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
                <span className="lot-panel-title">Why packets matter</span>
              </div>
              <div className="lot-panel-body px-4 py-3">
                <p className="text-[15px] leading-relaxed text-[var(--ja-muted)]">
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
          onClose={() => {
            setShareTarget(null);
            onSharingChanged?.();
          }}
        />
      )}
    </div>
  );
}
