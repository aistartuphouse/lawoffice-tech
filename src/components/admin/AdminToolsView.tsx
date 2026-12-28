"use client";

import React, { useMemo, useState } from "react";
import { ChevronRight, Trash2, UserPlus } from "lucide-react";
import { BalanceLoader, EmptyArt } from "@/components/ui/Brand";
import { NoResults } from "@/components/ui/NoResults";
import { ClientSearchBar } from "@/components/dashboard/ClientSearchBar";
import { rowClick } from "@/components/dashboard/RouteLink";
import { TablePagination } from "@/components/dashboard/TablePagination";
import { PilotDashboard } from "@/components/metrics/PilotDashboard";
import { ADMIN_TOOLS, type AdminRoute, type AdminTool } from "@/lib/admin/directory";
import { formatTimestampDay, hasPotentialConflict, isUrgent, pageOf } from "@/lib/attorney/practice";
import { caseReference, knownValue } from "@/lib/client/case-overview";
import type { Matter, MatterQueueItem, SecurityAuditLog, UserAccount } from "@/lib/domain/types";
import { words } from "@/lib/text/words";
import { CaseAccessDialog } from "./AdminCaseAssignment";
import { AdminFilter } from "./AdminFilter";
import { AdminBreadcrumbs, AdminLink } from "./AdminNavigation";
import { sendAdminChange, useAdminFetch } from "./useAdminFetch";

interface AdminToolsViewProps {
  currentUser: UserAccount;
  queue: MatterQueueItem[];
  loadingQueue: boolean;
  tool: Exclude<AdminTool, "mine">;
  onNavigate: (route: AdminRoute) => void;
  onOpenCase: (matterId: string) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
}

const NOT_CONNECTED = {
  sales: "Leads and plan interest will be listed here once a sales system is connected.",
  network: "Partner attorneys and where they are licensed will be listed here once that data is connected.",
};

/** The administrator's secondary screens: all cases, audit log and operations. */
export function AdminToolsView(props: AdminToolsViewProps) {
  const { tool, queue, onNavigate, onOpenCase } = props;
  const label = ADMIN_TOOLS.find((t) => t.id === tool)?.label ?? "";
  return (
    <div>
      <AdminBreadcrumbs current={label} onNavigate={onNavigate} />
      {tool !== "telemetry" && (
        <div className="at-head">
          <h1 className="lot-view-title at-title">{label}</h1>
        </div>
      )}
      {tool === "cases" && <AllCases {...props} />}
      {tool === "security" && <SecurityLog />}
      {tool === "telemetry" && <PilotDashboard queue={queue} onSelectMatter={onOpenCase} />}
      {tool === "purchases" && <Purchases />}
      {tool === "support" && <Support />}
      {(tool === "sales" || tool === "network") && (
        <div className="lot-panel at-panel">
          <div className="at-state">
            <h2>Not connected yet</h2>
            <p>{NOT_CONNECTED[tool]}</p>
          </div>
        </div>
      )}
    </div>
  );
}

const moment = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const has = (query: string, fields: Array<string | undefined>) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => fields.join("\n").toLowerCase().includes(word));

function ListState({ failed, retry }: { failed: boolean; retry: () => unknown }) {
  return failed ? (
    <div className="at-state" role="alert">
      <h2>This list is unavailable</h2>
      <p>We couldn&apos;t load it.</p>
      <button type="button" onClick={() => void retry()} className="lot-btn lot-btn-ghost at-btn">
        Try again
      </button>
    </div>
  ) : (
    <div className="at-state" role="status">
      <BalanceLoader />
      <p>Loading…</p>
    </div>
  );
}

/* ---------- All cases ---------- */

type CaseFilter = "" | "mine" | "urgent" | "review" | "accepted";
const CASE_FILTERS: Array<[CaseFilter, string]> = [
  ["", "All cases"],
  ["mine", "My cases"],
  ["urgent", "Urgent or possible conflict"],
  ["review", "In review"],
  ["accepted", "Accepted"],
];

function AllCases({ currentUser, queue, loadingQueue, onOpenCase, onDeleteCase, onNavigate }: AdminToolsViewProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CaseFilter>("");
  const [requestedPage, setRequestedPage] = useState(1);
  const [accessTarget, setAccessTarget] = useState<Matter | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const matching = useMemo(
    () =>
      queue.filter((item) => {
        const m = item.matter;
        if (filter === "mine" && m.ownerUserId !== currentUser.id) return false;
        if (filter === "urgent" && !isUrgent(item) && !hasPotentialConflict(item)) return false;
        if (filter === "review" && ["accepted", "declined"].includes(m.stage)) return false;
        if (filter === "accepted" && m.stage !== "accepted") return false;
        return has(query, [
          m.title,
          m.clientName,
          m.clientEmail,
          m.opposingParty,
          m.docketNumber,
          caseReference(m),
          item.owner?.fullName,
          item.owner?.email,
        ]);
      }),
    [queue, query, filter, currentUser.id]
  );
  const { page, pageCount, rows } = pageOf(matching, requestedPage);

  return (
    <div className="lot-panel at-panel at-directory-panel">
      <ClientSearchBar
        value={query}
        placeholder="Search by case, client, owner or docket number"
        onChange={(next) => {
          setQuery(next);
          setRequestedPage(1);
        }}
      />
      <div className="ad-filters">
        <AdminFilter
          label="Show"
          value={filter}
          options={CASE_FILTERS}
          onChange={(next) => {
            setFilter(next);
            setRequestedPage(1);
          }}
        />
      </div>
      {loadingQueue && queue.length === 0 ? (
        <ListState failed={false} retry={() => {}} />
      ) : matching.length === 0 ? (
        <NoResults
          clearLabel="Show all cases"
          onClear={() => {
            setQuery("");
            setFilter(CASE_FILTERS[0][0]);
            setRequestedPage(1);
          }}
        />
      ) : (
        <table className="at-table at-cases" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">
                Case <span className="at-count">({matching.length})</span>
              </th>
              <th role="columnheader" scope="col">Case ID</th>
              <th role="columnheader" scope="col">Court Docket No.</th>
              <th role="columnheader" scope="col">Court</th>
              <th role="columnheader" scope="col">Owner</th>
              <th role="columnheader" scope="col">Updated</th>
              <th role="columnheader" scope="col">
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((item) => {
              const m = item.matter;
              return (
                <tr key={m.id} role="row" onClick={rowClick(() => onOpenCase(m.id))}>
                  <td role="cell" className="at-case-cell">
                    <strong>{m.title}</strong>
                    <span className="at-case-ref">
                      {[m.clientName, knownValue(m.disputeType), item.analysisJob?.running ? "Reading files" : words(m.stage)]
                        .filter(Boolean)
                        .join(" · ")}
                      {hasPotentialConflict(item) && <em> · Potential conflict</em>}
                    </span>
                  </td>
                  <td role="cell" data-label="Case ID" className="at-date">{caseReference(m)}</td>
                  <td role="cell" data-label="Court Docket No.">
                    {m.docketNumber || <span className="at-none">Not filed yet</span>}
                  </td>
                  <td role="cell" data-label="Court">
                    {m.courtName || <span className="at-none">Not set</span>}
                  </td>
                  <td role="cell" data-label="Owner">
                    {item.owner ? (
                      <AdminLink
                        route={{ view: "user", userId: m.ownerUserId! }}
                        onNavigate={onNavigate}
                        className="at-link"
                      >
                        {item.owner.fullName}
                      </AdminLink>
                    ) : (
                      <span className="at-none">Not assigned</span>
                    )}
                  </td>
                  <td role="cell" data-label="Updated" className="at-date">
                    {formatTimestampDay(m.updatedAt) ?? "Not recorded"}
                  </td>
                  <td role="cell" className="at-action-cell">
                    {confirmId === m.id ? (
                      <div className="at-confirm" role="group" aria-label={`Delete ${m.title}?`}>
                        <span>Delete for good?</span>
                        <button
                          type="button"
                          autoFocus
                          disabled={deleting}
                          onClick={() => setConfirmId(null)}
                          className="lot-btn lot-btn-sm lot-btn-ghost"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={async () => {
                            setDeleting(true);
                            await onDeleteCase(m.id);
                            setDeleting(false);
                            setConfirmId(null);
                          }}
                          className="lot-btn lot-btn-sm lot-btn-danger"
                        >
                          {deleting ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    ) : (
                      <div className="at-actions">
                        <AdminLink
                          route={{ view: "case", matterId: m.id }}
                          onNavigate={onNavigate}
                          aria-label={`View case: ${m.title}`}
                          className="at-link"
                        >
                          View Case
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </AdminLink>
                        <button
                          type="button"
                          onClick={() => setAccessTarget(m)}
                          aria-label={`Manage access to ${m.title}`}
                          title="Manage access"
                          className="cp-icon-btn"
                        >
                          <UserPlus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmId(m.id)}
                          aria-label={`Delete ${m.title}`}
                          title="Delete case"
                          className="cp-icon-btn"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <TablePagination
        page={page}
        pageCount={pageCount}
        total={matching.length}
        noun={["case", "cases"]}
        onPageChange={setRequestedPage}
      />
      {accessTarget && (
        <CaseAccessDialog
          matterId={accessTarget.id}
          matterTitle={accessTarget.title}
          onClose={() => setAccessTarget(null)}
        />
      )}
    </div>
  );
}

/* ---------- Security audit log ---------- */

const RESULT = { success: ["Done", "ok"], denied: ["Refused", "warn"], failed: ["Failed", "bad"] } as const;

function SecurityLog() {
  const { data, status, reload } = useAdminFetch<{ logs: SecurityAuditLog[] }>("/api/security");
  const [query, setQuery] = useState("");
  const [requestedPage, setRequestedPage] = useState(1);
  const matching = (data?.logs ?? []).filter((l) =>
    has(query, [words(l.eventType), l.eventType, l.detail, l.actorEmail, l.targetEmail, l.matterTitle])
  );
  const { page, pageCount, rows } = pageOf(matching, requestedPage);
  return (
    <div className="lot-panel at-panel at-directory-panel">
      <ClientSearchBar
        value={query}
        placeholder="Search by person, case or action"
        onChange={(next) => {
          setQuery(next);
          setRequestedPage(1);
        }}
      />
      {!data ? (
        <ListState failed={status === "failed"} retry={reload} />
      ) : matching.length === 0 ? (
        <NoResults onClear={() => setQuery("")}>The search covers the latest 100 entries.</NoResults>
      ) : (
        <ol className="ad-log">
          {rows.map((l) => {
            const [result, tone] = RESULT[l.result ?? "success"];
            return (
              <li key={l.id}>
                <div>
                  <strong>{words(l.eventType)}</strong>
                  <span className={`cp-status ${tone}`}>
                    <i aria-hidden="true" />
                    {result}
                  </span>
                  <time dateTime={l.createdAt}>{moment(l.createdAt)}</time>
                </div>
                <p>{l.detail}</p>
                <dl>
                  {(
                    [
                      ["By", l.actorEmail],
                      ["User", l.targetEmail],
                      ["Case", l.matterTitle],
                      ["Before", l.previousValue],
                      ["After", l.newValue],
                    ] as Array<[string, string | undefined]>
                  )
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                </dl>
              </li>
            );
          })}
        </ol>
      )}
      <TablePagination
        page={page}
        pageCount={pageCount}
        total={matching.length}
        noun={["entry", "entries"]}
        onPageChange={setRequestedPage}
      />
    </div>
  );
}

/* ---------- Purchases ---------- */

interface Purchase {
  id: string;
  planName: string;
  priceCents: number;
  status: string;
  createdAt: string;
  clientName?: string;
  clientEmail?: string;
}

function Purchases() {
  const { data, status, reload } = useAdminFetch<{ requests: Purchase[] }>("/api/admin/purchases");
  return (
    <div className="lot-panel at-panel">
      {!data ? (
        <ListState failed={status === "failed"} retry={reload} />
      ) : data.requests.length === 0 ? (
        <div className="at-state">
          <EmptyArt name="case" />
          <h2>No purchases yet</h2>
          <p>When a client asks to hire an attorney, it appears here.</p>
        </div>
      ) : (
        <table className="at-table at-cases" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {["Client", "Service", "Price", "Status", "Date"].map((h) => (
                <th key={h} role="columnheader" scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {data.requests.map((r) => (
              <tr key={r.id} role="row" className="at-still">
                <td role="cell" className="at-case-cell">
                  <strong>{r.clientName ?? "Account removed"}</strong>
                  <span className="at-case-ref">{r.clientEmail}</span>
                </td>
                <td role="cell" data-label="Service">{r.planName}</td>
                <td role="cell" data-label="Price">${r.priceCents / 100} per month</td>
                <td role="cell" data-label="Status">
                  {r.status === "requested" ? "Requested, not charged" : words(r.status)}
                </td>
                <td role="cell" data-label="Date" className="at-date">{moment(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ---------- Support ---------- */

interface SupportItem {
  id: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  status: "open" | "closed";
  createdAt: string;
}

function Support() {
  const { data, status, reload } = useAdminFetch<{ requests: SupportItem[] }>("/api/admin/support");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="lot-panel at-panel">
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}
      {!data ? (
        <ListState failed={status === "failed"} retry={reload} />
      ) : data.requests.length === 0 ? (
        <div className="at-state">
          <EmptyArt name="messages" />
          <h2>No requests yet</h2>
          <p>Messages sent from the Contact button appear here.</p>
        </div>
      ) : (
        <ol className="ad-log">
          {data.requests.map((r) => (
            <li key={r.id}>
              <div>
                <strong>{r.name}</strong>
                {r.topic && <span>{r.topic}</span>}
                <span className={`cp-status ${r.status === "open" ? "warn" : "ok"}`}>
                  <i aria-hidden="true" />
                  {r.status === "open" ? "Open" : "Closed"}
                </span>
                <time dateTime={r.createdAt}>{moment(r.createdAt)}</time>
              </div>
              <p className="ad-support-text">{r.message}</p>
              <div>
                <a href={`mailto:${r.email}`} className="at-link">
                  {r.email}
                </a>
                <button
                  type="button"
                  disabled={busy === r.id}
                  className="at-link"
                  onClick={async () => {
                    setBusy(r.id);
                    setError(
                      await sendAdminChange("/api/admin/support", "PATCH", {
                        id: r.id,
                        status: r.status === "open" ? "closed" : "open",
                      })
                    );
                    await reload();
                    setBusy(null);
                  }}
                >
                  {r.status === "open" ? "Mark as answered" : "Reopen"}
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
