"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  Baby,
  BriefcaseBusiness,
  Copyright,
  FileText,
  HeartPulse,
  House,
  Loader2,
  Plus,
  Scale,
  Search,
  Trash2,
  Truck,
  type LucideIcon,
} from "lucide-react";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import {
  getClientStageDisplay,
  getClientStageTone,
} from "@/lib/domain/client-stage-labels";
import {
  caseReference,
  formatDay,
  formatUpdated,
} from "@/lib/client/case-overview";

interface ClientDashboardViewProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  /** True when the case list could not be loaded, so "no cases" would be wrong. */
  loadFailed?: boolean;
  onStartNewCase: () => void;
  onOpenCase: (matterId: string) => void | Promise<void>;
  onDeleteCase: (matterId: string) => Promise<void>;
}

type ClientFilterMode = "all" | "action_needed" | "in_review" | "active";

const CASE_ICONS: Array<[RegExp, LucideIcon]> = [
  [/injur|medical|malpractice|accident/i, HeartPulse],
  [/custody|family|divorce|child/i, Baby],
  [/employ|wage|labor|workplace/i, BriefcaseBusiness],
  [/lease|landlord|tenant|property|real estate|housing/i, House],
  [/vendor|supply|supplier|shipping|goods/i, Truck],
  [/intellectual|copyright|trademark|patent/i, Copyright],
  [/contract|agreement|invoice|payment|business/i, FileText],
];

function caseIcon(disputeType: string): LucideIcon {
  return CASE_ICONS.find(([pattern]) => pattern.test(disputeType))?.[1] ?? Scale;
}

function needsAction(item: MatterQueueItem): boolean {
  return (
    item.metrics.pendingClarifications > 0 ||
    item.matter.stage === "client_clarification" ||
    item.matter.urgency === "critical_deadline"
  );
}

const FILTERS: Array<{
  id: ClientFilterMode;
  label: string;
  matches: (item: MatterQueueItem) => boolean;
}> = [
  { id: "all", label: "All", matches: () => true },
  { id: "action_needed", label: "Action needed", matches: needsAction },
  {
    id: "in_review",
    label: "In review",
    matches: ({ matter }) =>
      matter.stage !== "accepted" && matter.stage !== "declined",
  },
  {
    id: "active",
    label: "Active",
    matches: ({ matter }) => matter.stage === "accepted",
  },
];

export function ClientDashboardView({
  user,
  queue,
  loading,
  loadFailed = false,
  onStartNewCase,
  onOpenCase,
  onDeleteCase,
}: ClientDashboardViewProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ClientFilterMode>("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const visibleCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchesFilter = FILTERS.find((f) => f.id === filter)!.matches;
    return queue.filter((item) => {
      if (!matchesFilter(item)) return false;
      if (!q) return true;
      const m = item.matter;
      return [
        m.title,
        m.opposingParty,
        m.jurisdiction,
        m.disputeType,
        caseReference(m.id),
      ].some((v) => v.toLowerCase().includes(q));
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

  async function handleOpen(id: string) {
    setOpeningId(id);
    try {
      await onOpenCase(id);
    } finally {
      setOpeningId(null);
    }
  }

  function renderCard(item: MatterQueueItem) {
    const m = item.matter;
    const organizing = Boolean(item.analysisJob?.running);
    const Icon = caseIcon(m.disputeType);
    const pendingQ = item.metrics.pendingClarifications;
    const nextDate = item.nextDeadlineDate || m.hardDeadlineDate;
    const tone = organizing ? "ai" : getClientStageTone(m.stage);
    const label = organizing
      ? "Organizing files"
      : getClientStageDisplay(m.stage).label;

    return (
      <li key={m.id} className="cp-case-card" data-testid="case-card">
        <div className="cp-case-top">
          <span className="cp-case-icon" aria-hidden="true">
            <Icon className="h-6 w-6" strokeWidth={1.75} />
          </span>
          {m.ownerUserId === user.id && confirmDeleteId !== m.id && (
            <button
              type="button"
              onClick={() => setConfirmDeleteId(m.id)}
              aria-label={`Delete ${m.title}`}
              title="Delete case"
              className="cp-icon-btn cp-case-delete"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <h2 className="cp-case-title">
          {/* The button's ::after covers the card, so the whole card is one target. */}
          <button
            type="button"
            onClick={() => void handleOpen(m.id)}
            disabled={openingId !== null}
            className="cp-case-open"
          >
            {m.title}
          </button>
        </h2>
        <p className="cp-case-meta">
          Case ID {caseReference(m.id)}
          {nextDate && <> · Next date {formatDay(nextDate)}</>}
        </p>

        <div className="cp-case-badges">
          <span className={`cp-status ${tone}`}>
            {organizing ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <i aria-hidden="true" />
            )}
            {label}
          </span>
          {pendingQ > 0 && (
            <span className="cp-status warn">
              {pendingQ} question{pendingQ === 1 ? "" : "s"} for you
            </span>
          )}
        </div>

        {confirmDeleteId === m.id ? (
          <div className="cp-case-confirm" role="group" aria-label="Confirm delete">
            <span>Delete this case and its files? This can&rsquo;t be undone.</span>
            <div>
              <button
                type="button"
                disabled={deletingId === m.id}
                onClick={() => void handleConfirmDelete(m.id)}
                className="lot-btn lot-btn-sm lot-btn-danger"
              >
                {deletingId === m.id ? "Deleting..." : "Delete case"}
              </button>
              <button
                type="button"
                autoFocus
                disabled={deletingId === m.id}
                onClick={() => setConfirmDeleteId(null)}
                className="lot-btn lot-btn-sm lot-btn-ghost"
              >
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <div className="cp-case-foot">
            <span>{formatUpdated(m.updatedAt)}</span>
            {openingId === m.id ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-label="Opening case" />
            ) : (
              <ArrowRight className="cp-case-arrow h-5 w-5" aria-hidden="true" />
            )}
          </div>
        )}
      </li>
    );
  }

  const firstLoad = loading && queue.length === 0;

  return (
    <div className="cp-dashboard">
      <div className="cp-dashboard-head">
        <h1 className="lot-view-title cp-page-title">My Cases</h1>
        {!firstLoad && queue.length > 0 && (
          <button
            type="button"
            onClick={onStartNewCase}
            className="lot-btn lot-btn-primary cp-btn-lg"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Start New Case
          </button>
        )}
      </div>

      {queue.length > 1 && (
        <div className="cp-filters">
          <div role="group" aria-label="Filter cases" className="cp-filter-group">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`cp-filter${filter === f.id ? " active" : ""}`}
              >
                {f.label} <span>{queue.filter(f.matches).length}</span>
              </button>
            ))}
          </div>
          <div className="cp-search">
            <Search className="h-4 w-4" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your cases"
              aria-label="Search your cases"
              className="lot-input has-icon"
            />
          </div>
        </div>
      )}

      {firstLoad ? (
        <div role="status" className="cp-case-grid">
          <span className="sr-only">Loading your cases...</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="cp-case-card cp-skeleton" aria-hidden="true">
              <span className="cp-case-icon" />
              <b />
              <b className="short" />
              <b className="pill" />
            </div>
          ))}
        </div>
      ) : queue.length === 0 ? (
        loadFailed ? null : (
          <div className="lot-empty-card cp-empty">
            <span className="cp-case-icon" aria-hidden="true">
              <Scale className="h-6 w-6" strokeWidth={1.75} />
            </span>
            <h2 className="big">Welcome, {user.fullName.split(/\s+/)[0]}</h2>
            <p>
              Upload your contracts, emails, invoices or notices. We&rsquo;ll
              organize them into a clear timeline and show you what to do next.
            </p>
            <button
              type="button"
              onClick={onStartNewCase}
              className="lot-btn lot-btn-primary cp-btn-lg"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Start Your First Case
            </button>
          </div>
        )
      ) : visibleCases.length === 0 ? (
        <div className="lot-empty-card" role="status">
          <p>No cases match your search.</p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setFilter("all");
            }}
            className="lot-btn lot-btn-ghost mt-4"
          >
            Show all cases
          </button>
        </div>
      ) : (
        <ul className="cp-case-grid">{visibleCases.map(renderCard)}</ul>
      )}
    </div>
  );
}
