"use client";

import React, { useState } from "react";
import {
  Check,
  ChevronRight,
  Eye,
  MoreHorizontal,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { BalanceLoader, EmptyArt } from "@/components/ui/Brand";
import { Leaves } from "@/components/ui/Leaves";
import { NoResults } from "@/components/ui/NoResults";
import { useDismissableMenu } from "@/components/client/useDismissableMenu";
import { ClientSearchBar } from "@/components/dashboard/ClientSearchBar";
import { rowClick } from "@/components/dashboard/RouteLink";
import { TablePagination } from "@/components/dashboard/TablePagination";
import {
  ASSIGNABLE_ACCESS,
  CASE_STATUS_LABEL,
  caseStatus,
  relationshipLabel,
  type AdminRoute,
  type AdminUserProfile as Profile,
  type CaseRelationship,
  type CaseSort,
  type CaseStatus,
  type UserCase,
  type UserCasePage,
} from "@/lib/admin/directory";
import { formatTimestampDay } from "@/lib/attorney/practice";
import { caseReference, knownValue } from "@/lib/client/case-overview";
import type { MatterWorkspace, UserAccount, UserRole } from "@/lib/domain/types";
import { AssignCaseDialog, CaseAccessDialog } from "./AdminCaseAssignment";
import { AdminFilter } from "./AdminFilter";
import { AdminBreadcrumbs, AdminLink } from "./AdminNavigation";
import { AdminUserProfile } from "./AdminUserProfile";
import { ClientWorkspace } from "@/components/workspace/ClientWorkspace";
import { ReasonDialog } from "./SuperAdminDialogs";
import { sendAdminChange, useAdminFetch, useSettledUrl } from "./useAdminFetch";

/** What to put back when the administrator returns from a case. */
export interface UserCaseListState {
  userId: string;
  query: string;
  status: CaseStatus | "";
  relationship: CaseRelationship | "";
  sort: CaseSort;
  page: number;
}

export function emptyCaseList(userId: string): UserCaseListState {
  return { userId, query: "", status: "", relationship: "", sort: "updated", page: 1 };
}

const STATUS_OPTIONS: Array<[CaseStatus | "", string]> = [
  ["", "All cases"],
  ...(Object.entries(CASE_STATUS_LABEL) as Array<[CaseStatus, string]>),
];

const SORT_OPTIONS = [
  ["updated", "Last updated"],
  ["created", "Date created"],
  ["title", "Case name"],
] as const;

interface AdminUserCaseListProps {
  currentUser: UserAccount;
  userId: string;
  state: UserCaseListState;
  onStateChange: (state: UserCaseListState) => void;
  onNavigate: (route: AdminRoute) => void;
}

export function AdminUserCaseList({
  currentUser,
  userId,
  state,
  onStateChange,
  onNavigate,
}: AdminUserCaseListProps) {
  const base = `/api/admin/users/${encodeURIComponent(userId)}`;
  const account = useAdminFetch<{ user: Profile }>(base);
  const profile = account.data?.user;

  const query = state.query.trim();
  const params = new URLSearchParams({ page: String(state.page), sort: state.sort });
  if (query) params.set("search", query);
  if (state.status) params.set("status", state.status);
  if (state.relationship) params.set("relationship", state.relationship);
  const {
    data,
    status: casesStatus,
    reload,
  } = useAdminFetch<UserCasePage>(
    useSettledUrl(`${base}/matters?${params}`, query)
  );

  const [notice, setNotice] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [accessTarget, setAccessTarget] = useState<UserCase | null>(null);
  /** A client's case, about to be or being shown the way that client sees it. */
  const [viewAsTarget, setViewAsTarget] = useState<UserCase | null>(null);
  const [viewingAs, setViewingAs] = useState<MatterWorkspace | null>(null);

  if (!profile || account.status === "not_found") {
    const title =
      account.status === "loading"
        ? "Loading…"
        : account.status === "not_found"
        ? "User not found"
        : "User unavailable";
    return (
      <div>
        <AdminBreadcrumbs current={title} onNavigate={onNavigate} />
        <div className="lot-panel at-panel">
          {account.status === "loading" ? (
            <div className="at-state" role="status">
              <BalanceLoader />
              <p>Loading user…</p>
            </div>
          ) : (
            <div className="at-state" role="alert">
              <h1>{title}</h1>
              {account.status === "not_found" ? (
                <p>There is no account at this address. It may have been removed.</p>
              ) : (
                <>
                  <p>We couldn&apos;t load this account.</p>
                  <button
                    type="button"
                    onClick={() => void account.reload()}
                    className="lot-btn lot-btn-ghost at-btn"
                  >
                    Try again
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (viewingAs) {
    return (
      <div>
        <div role="status" className="cp-notice warn cw-viewing">
          <Eye className="h-4 w-4" aria-hidden="true" />
          <span>
            <strong>Viewing as {profile.fullName}.</strong> You are still signed in as{" "}
            {currentUser.fullName}. This view is read-only and has been recorded.
          </span>
          <button type="button" onClick={() => setViewingAs(null)}>
            Stop viewing
          </button>
        </div>
        <h1 className="lot-view-title at-title">{viewingAs.matter.title}</h1>
        <ClientWorkspace
          workspace={viewingAs}
          currentUserId={profile.id}
          onWorkspaceUpdated={() => {}}
          onAskSteve={() => {}}
          readOnly
        />
      </div>
    );
  }
  const canViewAs = Boolean(currentUser.isSuperAdmin) && profile.role === "client";

  const change = (patch: Partial<UserCaseListState>) =>
    onStateChange({ ...state, page: 1, ...patch });

  function onChanged(message: string) {
    setNotice(message);
    void account.reload();
    void reload();
  }

  const assignCase = (
    <button
      type="button"
      onClick={() => setAssigning(true)}
      className="lot-btn lot-btn-ghost at-btn"
    >
      Assign Existing Case
    </button>
  );
  const relationshipOptions: Array<[CaseRelationship | "", string]> = [
    ["", "Any connection"],
    ...(["owner", ...ASSIGNABLE_ACCESS[profile.role]] as CaseRelationship[]).map(
      (r): [CaseRelationship, string] => [r, relationshipLabel(r, profile.role)]
    ),
  ];

  return (
    <div>
      <AdminBreadcrumbs
        current={profile.fullName}
        onNavigate={onNavigate}
      />
      {notice && (
        <div role="status" className="at-notice">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="at-link">
            Dismiss
          </button>
        </div>
      )}
      <AdminUserProfile
        profile={profile}
        currentUser={currentUser}
        onAssignCase={profile.isActive ? () => setAssigning(true) : undefined}
        onChanged={onChanged}
      />

      {data && data.associatedTotal > 0 && (
        <>
          <div className="at-case-tools">
            <ClientSearchBar
              value={state.query}
              placeholder="Search cases"
              onChange={(next) => change({ query: next })}
            />
          </div>
          <div className="ad-filters ad-case-filters">
            <AdminFilter
              label="Status"
              value={state.status}
              options={STATUS_OPTIONS}
              onChange={(status) => change({ status })}
            />
            <AdminFilter
              label="Connection"
              value={state.relationship}
              options={relationshipOptions}
              onChange={(relationship) => change({ relationship })}
            />
            <AdminFilter
              label="Sort by"
              value={state.sort}
              options={SORT_OPTIONS}
              onChange={(sort) => change({ sort: sort || "updated" })}
            />
            {profile.isActive && (
              <div className="ad-case-actions">
                {assignCase}
              </div>
            )}
          </div>
        </>
      )}

      {casesStatus === "failed" && data && (
        <p role="alert" className="ad-inline-error">
          We couldn&apos;t update these cases.{" "}
          <button type="button" onClick={() => void reload()} className="at-link">
            Try again
          </button>
        </p>
      )}

      <div className="lot-panel at-panel at-case-panel">
        {!data ? (
          casesStatus === "loading" ? (
            <div className="at-state" role="status">
              <BalanceLoader />
              <p>Loading cases…</p>
            </div>
          ) : (
            <div className="at-state" role="alert">
              <h2>Cases unavailable</h2>
              <p>We couldn&apos;t load {profile.fullName}&apos;s cases.</p>
              <button
                type="button"
                onClick={() => void reload()}
                className="lot-btn lot-btn-ghost at-btn"
              >
                Try again
              </button>
            </div>
          )
        ) : data.associatedTotal === 0 ? (
          <div className="at-state">
            <EmptyArt name="case" />
            <h2>No cases associated with this user</h2>
            <p>
              {profile.fullName} doesn&apos;t own any cases and hasn&apos;t been given
              access to one.
              {!profile.isActive && " Activate the account to assign cases."}
              {profile.role === "admin" &&
                " Administrators can still open every case from All Cases."}
            </p>
            {profile.isActive && (
              <div className="ad-case-actions">
                {assignCase}
              </div>
            )}
          </div>
        ) : (
          <>
            {data.total === 0 ? (
              <NoResults
                clearLabel="Show all cases"
                onClear={() => change({ query: "", status: "", relationship: "" })}
              >
                None of {profile.fullName}&apos;s {data.associatedTotal} cases match this search and
                these filters.
              </NoResults>
            ) : (
              <table
                className="at-table at-cases"
                role="table"
                aria-busy={casesStatus === "loading"}
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Case <span className="at-count">({data.total})</span>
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
                  {data.cases.map((c) => (
                    <CaseRow
                      key={c.id}
                      item={c}
                      userRole={profile.role}
                      userName={profile.fullName}
                      route={{ view: "case", matterId: c.id, userId }}
                      onNavigate={onNavigate}
                      onManageAccess={() => setAccessTarget(c)}
                      onViewAs={canViewAs ? () => setViewAsTarget(c) : undefined}
                      onRemove={async () => {
                        const failed = await sendAdminChange(
                          "/api/admin/access",
                          "DELETE",
                          { matterId: c.id, userId }
                        );
                        if (!failed) {
                          onChanged(`${profile.fullName} was removed from ${c.title}.`);
                        }
                        return failed;
                      }}
                    />
                  ))}
                </tbody>
              </table>
            )}
            <TablePagination
              page={data.page}
              pageCount={data.pageCount}
              total={data.total}
              noun={["case", "cases"]}
              onPageChange={(page) => change({ page })}
            />
          </>
        )}
      </div>

      {assigning && (
        <AssignCaseDialog
          profile={profile}
          onClose={() => setAssigning(false)}
          onAssigned={(message) => {
            setAssigning(false);
            onChanged(message);
          }}
        />
      )}
      {viewAsTarget && (
        <ReasonDialog
          title="See this case as the client does"
          text={`You will see "${viewAsTarget.title}" exactly as ${profile.fullName} sees it. You stay signed in as yourself and can't change anything there. Your name, the time and your reason are recorded.`}
          confirmLabel="Open read-only view"
          onClose={() => setViewAsTarget(null)}
          onConfirm={async (reason) => {
            const result = await postViewAs(userId, viewAsTarget.id, reason);
            if (result.workspace) {
              setViewAsTarget(null);
              setViewingAs(result.workspace);
              return null;
            }
            return result.error ?? "This view couldn't be opened. Please try again.";
          }}
        />
      )}
      {accessTarget && (
        <CaseAccessDialog
          matterId={accessTarget.id}
          matterTitle={accessTarget.title}
          onClose={() => {
            setAccessTarget(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}

async function postViewAs(
  userId: string,
  matterId: string,
  reason: string
): Promise<{ workspace?: MatterWorkspace; error?: string }> {
  try {
    const res = await fetch("/api/admin/super/view-as", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, matterId, reason }),
    });
    return await res.json();
  } catch {
    return { error: "Could not reach the server. Please try again." };
  }
}

function CaseRow({
  item,
  userRole,
  userName,
  route,
  onNavigate,
  onManageAccess,
  onViewAs,
  onRemove,
}: {
  item: UserCase;
  userRole: UserRole;
  userName: string;
  route: AdminRoute;
  onNavigate: (route: AdminRoute) => void;
  onManageAccess: () => void;
  onViewAs?: () => void;
  onRemove: () => Promise<string | null>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connection =
    item.relationship && relationshipLabel(item.relationship, userRole);
  const closed = caseStatus(item.stage) === "closed";

  return (
    <tr role="row" onClick={rowClick(() => onNavigate(route))}>
      <td role="cell" className="at-case-cell">
        <strong>{item.title}</strong>
        <span className="at-case-ref">
          {[connection, knownValue(item.jurisdiction), closed && CASE_STATUS_LABEL.closed]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </td>
      <td role="cell" data-label="Case ID" className="at-date">
        {caseReference(item)}
      </td>
      <td role="cell" data-label="Court Docket No.">
        {item.docketNumber || <span className="at-none">Not filed yet</span>}
      </td>
      <td role="cell" data-label="Court">
        {item.courtName || <span className="at-none">Not set</span>}
      </td>
      <td role="cell" data-label="Type">
        {knownValue(item.disputeType) ?? <span className="at-none">Not set</span>}
      </td>
      <td role="cell" data-label="Updated" className="at-date">
        {formatTimestampDay(item.updatedAt) ?? "Not recorded"}
      </td>
      <td role="cell" className="at-action-cell">
        {confirming ? (
          <div
            className="at-confirm"
            role="group"
            aria-label={`Remove ${userName} from ${item.title}?`}
          >
            <span role={error ? "alert" : undefined}>
              {error ?? "Remove from case?"}
            </span>
            <button
              type="button"
              autoFocus
              disabled={removing}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
              className="lot-btn lot-btn-sm lot-btn-ghost"
            >
              Keep
            </button>
            <button
              type="button"
              disabled={removing}
              onClick={async () => {
                setRemoving(true);
                setError(await onRemove());
                setRemoving(false);
              }}
              className="lot-btn lot-btn-sm lot-btn-danger"
            >
              {removing ? "Removing…" : "Remove"}
            </button>
          </div>
        ) : (
          <div className="at-actions">
            <AdminLink
              route={route}
              onNavigate={onNavigate}
              aria-label={`View case: ${item.title}`}
              className="at-link"
            >
              View Case
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </AdminLink>
            <CaseMenu
              title={item.title}
              onManageAccess={onManageAccess}
              onViewAs={onViewAs}
              onRemove={
                item.relationship === "owner" ? undefined : () => setConfirming(true)
              }
            />
          </div>
        )}
      </td>
    </tr>
  );
}

function CaseMenu({
  title,
  onManageAccess,
  onViewAs,
  onRemove,
}: {
  title: string;
  onManageAccess: () => void;
  /** Super administrators only. */
  onViewAs?: () => void;
  /** Left out for the case's owner, who can't be removed. */
  onRemove?: () => void;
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
          <button
            type="button"
            role="menuitem"
            onClick={choose(onManageAccess)}
            className="cp-menu-item"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Manage case access
          </button>
          {onViewAs && (
            <button
              type="button"
              role="menuitem"
              onClick={choose(onViewAs)}
              className="cp-menu-item"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              See it as the client does
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              role="menuitem"
              onClick={choose(onRemove)}
              className="cp-menu-item"
            >
              <UserMinus className="h-4 w-4" aria-hidden="true" />
              Remove from this case
            </button>
          )}
        </div>
      )}
    </div>
  );
}
