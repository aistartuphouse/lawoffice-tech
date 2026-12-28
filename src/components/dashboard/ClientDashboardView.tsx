"use client";

import React, { useState } from "react";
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
  Trash2,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { attorneyHref, type AttorneyRoute } from "@/lib/attorney/practice";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import {
  caseReference,
  formatUpdated,
} from "@/lib/client/case-overview";
import { PortalLink } from "./RouteLink";

interface ClientDashboardViewProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  /** True when the case list could not be loaded, so "no cases" would be wrong. */
  loadFailed?: boolean;
  onNavigate: (route: AttorneyRoute) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
}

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

export function ClientDashboardView({
  user,
  queue,
  loading,
  loadFailed = false,
  onNavigate,
  onDeleteCase,
}: ClientDashboardViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleConfirmDelete(id: string) {
    setDeletingId(id);
    try {
      await onDeleteCase(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  function renderCard(item: MatterQueueItem) {
    const m = item.matter;
    const organizing = Boolean(item.analysisJob?.running);
    const Icon = caseIcon(m.disputeType);
    const route: AttorneyRoute = { view: "case", matterId: m.id };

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
          {/* The link's ::after covers the card, so the whole card is one target. */}
          <PortalLink
            href={attorneyHref(route)}
            onFollow={() => onNavigate(route)}
            className="cp-case-open"
          >
            {m.title}
          </PortalLink>
        </h2>
        <p className="cp-case-meta">
          Case ID {caseReference(m)}
        </p>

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
            {organizing ? (
              <span className="cp-case-busy">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Organizing files
              </span>
            ) : (
              <span>{formatUpdated(m.updatedAt)}</span>
            )}
            <ArrowRight className="cp-case-arrow h-5 w-5" aria-hidden="true" />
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
      </div>

      {firstLoad ? (
        <div role="status" className="cp-case-grid">
          <span className="sr-only">Loading your cases...</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="cp-case-card cp-skeleton" aria-hidden="true">
              <span className="cp-case-icon" />
              <b />
              <b className="short" />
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
              onClick={() => onNavigate({ view: "new" })}
              className="lot-btn lot-btn-primary cp-btn-lg"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Start Your First Case
            </button>
          </div>
        )
      ) : (
        <ul className="cp-case-grid">{queue.map(renderCard)}</ul>
      )}
    </div>
  );
}
