"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronRight,
  MoreHorizontal,
  Plus,
  Trash2,
  UserPlus,
} from "lucide-react";
import { BalanceLoader, EmptyArt } from "@/components/ui/Brand";
import { Leaves } from "@/components/ui/Leaves";
import { useDismissableMenu } from "@/components/client/useDismissableMenu";
import { MatterShareModal } from "@/components/workspace/MatterShareModal";
import {
  casesForClient,
  formatTimestampDay,
  hasPotentialConflict,
  isUrgent,
  pageOf,
  type AttorneyRoute,
} from "@/lib/attorney/practice";
import { caseReference, knownValue } from "@/lib/client/case-overview";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import { AttorneyBreadcrumbs } from "./AttorneyBreadcrumbs";
import { AttorneyClientProfile, useClientProfile } from "./AttorneyClientProfile";
import { RouteLink, rowClick } from "./RouteLink";
import { TablePagination } from "./TablePagination";

interface AttorneyClientCaseListProps {
  user: UserAccount;
  clientId: string;
  queue: MatterQueueItem[];
  loading: boolean;
  loadFailed: boolean;
  onNavigate: (route: AttorneyRoute) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
  onSharingChanged: () => void;
}

export function AttorneyClientCaseList({
  user,
  clientId,
  queue,
  loading,
  loadFailed,
  onNavigate,
  onDeleteCase,
  onSharingChanged,
}: AttorneyClientCaseListProps) {
  const { profile, status, retry } = useClientProfile(clientId);
  const [requestedPage, setRequestedPage] = useState(1);
  const [shareTarget, setShareTarget] = useState<MatterQueueItem | null>(null);

  const cases = useMemo(() => casesForClient(queue, clientId), [queue, clientId]);
  const { page, pageCount, rows } = pageOf(cases, requestedPage);
  const client =
    profile ?? cases[0]?.clients?.find((c) => c.id === clientId);

  if (!client || status === "not_found") {
    const waiting = status === "loading";
    return (
      <div>
        <AttorneyBreadcrumbs
          current={waiting ? "Loading…" : "Client unavailable"}
          onNavigate={onNavigate}
        />
        <div className="lot-panel at-panel">
          {waiting ? (
            <div className="at-state" role="status">
              <BalanceLoader />
              <p>Loading client…</p>
            </div>
          ) : status === "failed" ? (
            <div className="at-state">
              <h1>Client unavailable</h1>
              <p>We couldn&apos;t load this client. Please try again.</p>
              <button type="button" onClick={retry} className="lot-btn lot-btn-ghost at-btn">
                Try again
              </button>
            </div>
          ) : (
            <div className="at-state">
              <h1>Client not found</h1>
              <p>
                This client isn&apos;t in your client list. You may no longer share
                a case with them.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const newCase = (
    <RouteLink
      // Only a client who still shares a case can be preselected.
      route={{ view: "new", clientId: cases.length > 0 ? clientId : undefined }}
      onNavigate={onNavigate}
      className="lot-btn lot-btn-gold at-btn"
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
      Start New Case
    </RouteLink>
  );

  return (
    <div>
      <AttorneyBreadcrumbs current={client.fullName} onNavigate={onNavigate} />
      <AttorneyClientProfile
        client={client}
        profile={profile}
        status={status}
        onRetry={retry}
      />

      <div className="lot-panel at-panel at-case-panel">
        {cases.length === 0 ? (
          loading ? (
            <div className="at-state" role="status">
              <BalanceLoader />
              <p>Loading cases…</p>
            </div>
          ) : loadFailed ? (
            <div className="at-state">
              <h2>Cases unavailable</h2>
              <p>We couldn&apos;t load these cases. Use Try again above.</p>
            </div>
          ) : (
            <div className="at-state">
              <EmptyArt name="case" />
              <h2>No cases found</h2>
              <p>
                You no longer share any cases with {client.fullName}. Start a new
                case, then share it with their account.
              </p>
              {newCase}
            </div>
          )
        ) : (
          <>
              <table className="at-table at-cases" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Case <span className="at-count">({cases.length})</span>
                    </th>
                    <th role="columnheader" scope="col">Case ID</th>
                    <th role="columnheader" scope="col">Court Docket No.</th>
                    <th role="columnheader" scope="col">Court</th>
                    <th role="columnheader" scope="col">Type</th>
                    <th role="columnheader" scope="col">Updated</th>
                    <th role="columnheader" scope="col">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {rows.map((item) => (
                    <CaseRow
                      key={item.matter.id}
                      item={item}
                      canManage={item.matter.ownerUserId === user.id}
                      onNavigate={onNavigate}
                      onShare={() => setShareTarget(item)}
                      onDelete={() => onDeleteCase(item.matter.id)}
                    />
                  ))}
                </tbody>
              </table>
            <TablePagination
              page={page}
              pageCount={pageCount}
              total={cases.length}
              noun={["case", "cases"]}
              onPageChange={setRequestedPage}
            />
          </>
        )}
      </div>

      {shareTarget && (
        <MatterShareModal
          matterId={shareTarget.matter.id}
          matterTitle={shareTarget.matter.title}
          onClose={() => {
            setShareTarget(null);
            onSharingChanged();
          }}
        />
      )}
    </div>
  );
}

function CaseRow({
  item,
  canManage,
  onNavigate,
  onShare,
  onDelete,
}: {
  item: MatterQueueItem;
  canManage: boolean;
  onNavigate: (route: AttorneyRoute) => void;
  onShare: () => void;
  onDelete: () => Promise<void>;
}) {
  const { matter } = item;
  const route: AttorneyRoute = { view: "case", matterId: matter.id };
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const flags = [
    isUrgent(item) && "Urgent deadline",
    hasPotentialConflict(item) && "Potential conflict",
  ].filter(Boolean);

  return (
    <tr role="row" onClick={rowClick(() => onNavigate(route))}>
      <td role="cell" className="at-case-cell">
        <strong>{matter.title}</strong>
        <span className="at-case-ref">
          {[knownValue(matter.jurisdiction), `Created ${formatTimestampDay(matter.createdAt) ?? "date unknown"}`]
            .filter(Boolean)
            .join(" · ")}
          {flags.length > 0 && <em> · {flags.join(" · ")}</em>}
        </span>
      </td>
      <td role="cell" data-label="Case ID" className="at-date">
        {caseReference(matter)}
      </td>
      <td role="cell" data-label="Court Docket No.">
        {matter.docketNumber || <span className="at-none">Not filed yet</span>}
      </td>
      <td role="cell" data-label="Court">
        {matter.courtName || <span className="at-none">Not set</span>}
      </td>
      <td role="cell" data-label="Type">
        {knownValue(matter.disputeType) ?? <span className="at-none">Not set</span>}
      </td>
      <td role="cell" data-label="Updated" className="at-date">
        {formatTimestampDay(matter.updatedAt) ?? "Not recorded"}
      </td>
      <td role="cell" className="at-action-cell">
        {confirming ? (
          <div className="at-confirm" role="group" aria-label={`Delete ${matter.title}?`}>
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
            <RouteLink
              route={route}
              onNavigate={onNavigate}
              aria-label={`View case: ${matter.title}`}
              className="at-link"
            >
              View Case
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </RouteLink>
            {canManage && (
              <CaseMenu
                title={matter.title}
                onShare={onShare}
                onDelete={() => setConfirming(true)}
              />
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

function CaseMenu({
  title,
  onShare,
  onDelete,
}: {
  title: string;
  onShare: () => void;
  onDelete: () => void;
}) {
  const { open, setOpen, rootRef, triggerRef, onMenuKeyDown } =
    useDismissableMenu();
  const choose = (action: () => void) => () => {
    setOpen(false);
    triggerRef.current?.focus();
    action();
  };
  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${title}`}
        onClick={() => setOpen((v) => !v)}
        className="cp-icon-btn"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`Actions for ${title}`}
          onKeyDown={onMenuKeyDown}
          className="cp-menu cp-menu-right ja-dropdown-in"
        >
          <Leaves like="menu" />
          <button type="button" role="menuitem" onClick={choose(onShare)} className="cp-menu-item">
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Share and manage access
          </button>
          <button type="button" role="menuitem" onClick={choose(onDelete)} className="cp-menu-item">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete case
          </button>
        </div>
      )}
    </div>
  );
}
