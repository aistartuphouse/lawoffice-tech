"use client";

import React, { useMemo, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { BalanceLoader, EmptyArt } from "@/components/ui/Brand";
import { NoResults } from "@/components/ui/NoResults";
import { MatterShareModal } from "@/components/workspace/MatterShareModal";
import {
  CASE_QUEUES,
  countQueues,
  formatTimestampDay,
  hasPotentialConflict,
  isUrgent,
  pageOf,
  searchCases,
  type CaseQueueFilter,
} from "@/lib/attorney/practice";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import { CaseMenu } from "./AttorneyClientCaseList";
import { ClientSearchBar } from "./ClientSearchBar";
import { PortalLink, rowClick } from "./RouteLink";
import { TablePagination } from "./TablePagination";

interface CaseQueueState {
  query: string;
  filter: CaseQueueFilter;
  page: number;
}
const EMPTY_QUEUE_STATE: CaseQueueState = { query: "", filter: "all", page: 1 };

interface AttorneyCaseQueueProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  caseHref: (matterId: string) => string;
  onStartNewCase: () => void;
  onOpenCase: (matterId: string) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
}

/** The parties, when the case name doesn't already say them. */
function parties({ title, clientName, opposingParty }: MatterQueueItem["matter"]): string | null {
  if (!opposingParty || /^(?:unknown|to be determined|not specified)/i.test(opposingParty)) return null;
  const said = title.toLowerCase();
  return said.includes(opposingParty.toLowerCase()) && / v\.? /.test(said) ? null : `${clientName} v. ${opposingParty}`;
}

/** An administrator's own cases, and what each one needs. */
export function AttorneyCaseQueue({
  user,
  queue,
  loading,
  caseHref,
  onStartNewCase,
  onOpenCase,
  onDeleteCase,
}: AttorneyCaseQueueProps) {
  const [state, setState] = useState(EMPTY_QUEUE_STATE);
  const [shareTarget, setShareTarget] = useState<MatterQueueItem | null>(null);

  const counts = useMemo(() => countQueues(queue), [queue]);
  const matching = useMemo(() => {
    const matches = CASE_QUEUES.find(({ id }) => id === state.filter)?.matches ?? (() => true);
    return searchCases(queue.filter(matches), state.query).sort((a, b) =>
      b.matter.updatedAt.localeCompare(a.matter.updatedAt)
    );
  }, [queue, state.filter, state.query]);
  const { page, pageCount, rows } = pageOf(matching, state.page);

  return (
    <div>
      <div className="at-head">
        <h1 className="lot-view-title at-title">My Cases</h1>
      </div>
      <div className="lot-panel at-panel at-directory-panel">
        {loading && queue.length === 0 ? (
          <div className="at-state" role="status">
            <BalanceLoader />
            <p>Loading your cases…</p>
          </div>
        ) : queue.length === 0 ? (
          <div className="at-state">
            <EmptyArt name="case" />
            <h2>No cases yet</h2>
            <p>Cases appear here once you start one or someone shares one with you.</p>
            <button type="button" onClick={onStartNewCase} className="lot-btn lot-btn-gold at-btn">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Start New Case
            </button>
          </div>
        ) : (
          <>
            <ClientSearchBar
              value={state.query}
              placeholder="Search by case, client or docket number"
              onChange={(query) => setState({ ...state, query, page: 1 })}
            />
            <div className="cq-filters" role="group" aria-label="Show">
              {CASE_QUEUES.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  aria-pressed={state.filter === q.id}
                  onClick={() => setState({ ...state, filter: q.id, page: 1 })}
                >
                  {q.label} ({counts[q.id]})
                </button>
              ))}
            </div>
            {matching.length === 0 ? (
              <NoResults clearLabel="Show all cases" onClear={() => setState(EMPTY_QUEUE_STATE)} />
            ) : (
              <table className="at-table at-cases cq-table" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Case <span className="at-count">({matching.length})</span>
                    </th>
                    <th role="columnheader" scope="col">Client</th>
                    <th role="columnheader" scope="col">Docket</th>
                    <th role="columnheader" scope="col">Updated</th>
                    <th role="columnheader" scope="col">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {rows.map((item) => (
                    <QueueRow
                      key={item.matter.id}
                      item={item}
                      href={caseHref(item.matter.id)}
                      canManage={item.matter.ownerUserId === user.id || user.role === "admin"}
                      onOpen={() => onOpenCase(item.matter.id)}
                      onShare={() => setShareTarget(item)}
                      onDelete={() => onDeleteCase(item.matter.id)}
                    />
                  ))}
                </tbody>
              </table>
            )}
            <TablePagination
              page={page}
              pageCount={pageCount}
              total={matching.length}
              noun={["case", "cases"]}
              onPageChange={(next) => setState({ ...state, page: next })}
            />
          </>
        )}
      </div>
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

function QueueRow({
  item,
  href,
  canManage,
  onOpen,
  onShare,
  onDelete,
}: {
  item: MatterQueueItem;
  href: string;
  canManage: boolean;
  onOpen: () => void;
  onShare: () => void;
  onDelete: () => Promise<void>;
}) {
  const m = item.matter;
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { total = 0, redFlags = 0 } = item.openTasks ?? {};
  const flags = [
    isUrgent(item) && "Urgent deadline",
    hasPotentialConflict(item) && "Potential conflict",
    redFlags > 0 && (redFlags === 1 ? "1 red flag" : `${redFlags} red flags`),
  ].filter(Boolean);
  const notes = [parties(m), item.analysisJob?.running && "Reading files", total > 0 && `${total} to review`].filter(Boolean);
  return (
    <tr role="row" onClick={rowClick(onOpen)}>
      <td role="cell" className="at-case-cell">
        <strong>{m.title}</strong>
        <span className="at-case-ref">
          {notes.join(" · ")}
          {flags.length > 0 && (
            <em>
              {notes.length > 0 && " · "}
              {flags.join(" · ")}
            </em>
          )}
        </span>
      </td>
      <td role="cell" data-label="Client">{m.clientName}</td>
      <td role="cell" data-label="Docket">
        {m.docketNumber ? (
          <>
            {m.docketNumber}
            {m.courtName && <span className="at-case-ref cq-court">{m.courtName}</span>}
          </>
        ) : (
          <span className="at-none">Not filed yet</span>
        )}
      </td>
      <td role="cell" data-label="Updated" className="at-date">
        {formatTimestampDay(m.updatedAt) ?? "Not recorded"}
      </td>
      <td role="cell" className="at-action-cell">
        {confirming ? (
          <div className="at-confirm" role="group" aria-label={`Delete ${m.title}?`}>
            <span>Delete case?</span>
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => setConfirming(false)}
              className="lot-btn lot-btn-sm lot-btn-ghost"
            >
              Keep
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                await onDelete();
                setDeleting(false);
                setConfirming(false);
              }}
              className="lot-btn lot-btn-sm lot-btn-danger"
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
        ) : (
          <div className="at-actions">
            <PortalLink href={href} onFollow={onOpen} aria-label={`View case: ${m.title}`} className="at-link">
              View Case
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </PortalLink>
            {canManage && <CaseMenu title={m.title} onShare={onShare} onDelete={() => setConfirming(true)} />}
          </div>
        )}
      </td>
    </tr>
  );
}
