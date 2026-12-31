"use client";

import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Trash2, UserPlus, Users } from "lucide-react";
import { BalanceLoader } from "@/components/ui/Brand";
import { Dialog } from "@/components/ui/Dialog";
import { NoResults } from "@/components/ui/NoResults";
import { ClientSearchBar } from "@/components/dashboard/ClientSearchBar";
import { rowClick } from "@/components/dashboard/RouteLink";
import { TablePagination } from "@/components/dashboard/TablePagination";
import type { AdminRoute, CaseTeamRow, SortDirection } from "@/lib/admin/directory";
import { formatTimestampDay, hasPotentialConflict, isUrgent, pageOf } from "@/lib/attorney/practice";
import type { MatterQueueItem } from "@/lib/domain/types";
import { words } from "@/lib/text/words";
import { CaseAccessDialog } from "./AdminCaseAssignment";
import { AdminFilter } from "./AdminFilter";
import { AdminLink } from "./AdminNavigation";
import { sendAdminChange, useAdminFetch } from "./useAdminFetch";

type Person = { id: string; fullName: string };
interface CaseTeamsData {
  cases: CaseTeamRow[];
  /** Administrators only: who a case can be given to. */
  people?: { attorneys: Person[]; support: Person[] };
}

type Column = "case" | "client" | "attorney" | "support" | "updated";
const COLUMNS: Array<[Column, string]> = [
  ["case", "Case"],
  ["client", "Client"],
  ["attorney", "Attorney"],
  ["support", "Support"],
  ["updated", "Updated"],
];
const attorneysOf = (c: CaseTeamRow) => c.attorneys.map((a) => a.fullName).join(", ");
const valueOf: Record<Column, (c: CaseTeamRow) => string> = {
  case: (c) => c.title,
  client: (c) => c.clientName,
  attorney: attorneysOf,
  support: (c) => c.support?.fullName ?? "",
  updated: (c) => c.updatedAt,
};

/** Empty values come last either way: a case with nobody on it isn't "A". */
export function sortCaseTeams(cases: CaseTeamRow[], column: Column, direction: SortDirection): CaseTeamRow[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...cases].sort((a, b) => {
    const [x, y] = [valueOf[column](a), valueOf[column](b)];
    if (!x || !y) return Number(!x) - Number(!y);
    return sign * x.localeCompare(y, "en", { sensitivity: "base" }) || a.title.localeCompare(b.title);
  });
}

type Show = "" | "urgent" | "review" | "accepted" | "no_attorney" | "no_support";
const SHOW: Array<[Show, string]> = [
  ["", "All cases"],
  ["urgent", "Urgent or possible conflict"],
  ["review", "In review"],
  ["accepted", "Accepted"],
  ["no_attorney", "No attorney"],
  ["no_support", "No support person"],
];

/** Who is on each case. Administrators can open and reassign; support staff only see who to call. */
export function CaseTeams({
  queue = [],
  onNavigate,
  onDeleteCase,
}: {
  queue?: MatterQueueItem[];
  /** Missing for support staff, who can't open cases. */
  onNavigate?: (route: AdminRoute) => void;
  onDeleteCase?: (matterId: string) => Promise<void>;
}) {
  const { data, status, reload } = useAdminFetch<CaseTeamsData>("/api/admin/cases");
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("");
  const [sort, setSort] = useState<[Column, SortDirection]>(["updated", "desc"]);
  const [requestedPage, setRequestedPage] = useState(1);
  const [teamTarget, setTeamTarget] = useState<CaseTeamRow | null>(null);
  const [accessTarget, setAccessTarget] = useState<CaseTeamRow | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const flags = useMemo(() => new Map(queue.map((q) => [q.matter.id, q])), [queue]);
  const matching = useMemo(() => {
    const search = query.toLowerCase().split(/\s+/).filter(Boolean);
    return sortCaseTeams(
      (data?.cases ?? []).filter((c) => {
        const item = flags.get(c.id);
        if (show === "urgent" && !(item && (isUrgent(item) || hasPotentialConflict(item)))) return false;
        if (show === "review" && ["accepted", "declined"].includes(c.stage)) return false;
        if (show === "accepted" && c.stage !== "accepted") return false;
        if (show === "no_attorney" && c.attorneys.length > 0) return false;
        if (show === "no_support" && c.support) return false;
        const text = [c.title, c.clientName, c.clientEmail, c.docketNumber, attorneysOf(c), c.support?.fullName]
          .join("\n")
          .toLowerCase();
        return search.every((w) => text.includes(w));
      }),
      ...sort
    );
  }, [data, flags, query, show, sort]);
  const { page, pageCount, rows } = pageOf(matching, requestedPage);

  if (!data) {
    return (
      <div className="lot-panel at-panel">
        {status === "failed" ? (
          <div className="at-state" role="alert">
            <h2>This list is unavailable</h2>
            <p>We couldn&apos;t load it.</p>
            <button type="button" onClick={() => void reload()} className="lot-btn lot-btn-ghost at-btn">
              Try again
            </button>
          </div>
        ) : (
          <div className="at-state" role="status">
            <BalanceLoader />
            <p>Loading cases…</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="lot-panel at-panel at-directory-panel">
      <ClientSearchBar
        value={query}
        placeholder="Search by case, client, attorney or docket number"
        onChange={(next) => {
          setQuery(next);
          setRequestedPage(1);
        }}
      />
      {onNavigate && (
        <div className="ad-filters">
          <AdminFilter
            label="Show"
            value={show}
            options={SHOW}
            onChange={(next) => {
              setShow(next);
              setRequestedPage(1);
            }}
          />
        </div>
      )}
      {notice && (
        <p role="status" className="ad-saved">
          {notice}
        </p>
      )}
      {data.cases.length === 0 ? (
        <div className="at-state">
          <h2>No cases</h2>
          <p>{onNavigate ? "Nobody has started a case yet." : "Cases appear here once an administrator assigns them to you."}</p>
        </div>
      ) : matching.length === 0 ? (
        <NoResults
          clearLabel="Show all cases"
          onClear={() => {
            setQuery("");
            setShow("");
          }}
        />
      ) : (
        <table className="at-table at-cases ct-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {COLUMNS.map(([column, label]) => {
                const active = sort[0] === column;
                const Icon = active ? (sort[1] === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={column}
                    role="columnheader"
                    scope="col"
                    aria-sort={active ? (sort[1] === "asc" ? "ascending" : "descending") : undefined}
                  >
                    <button
                      type="button"
                      className="at-sort"
                      onClick={() => {
                        setSort([column, active ? (sort[1] === "asc" ? "desc" : "asc") : column === "updated" ? "desc" : "asc"]);
                        setRequestedPage(1);
                      }}
                    >
                      {label}
                      {column === "case" && <span className="at-count">({matching.length})</span>}
                      <Icon aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
              {onNavigate && (
                <th role="columnheader" scope="col">
                  <span className="sr-only">Action</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((c) => {
              const item = flags.get(c.id);
              return (
                <tr
                  key={c.id}
                  role="row"
                  className={onNavigate ? undefined : "at-still"}
                  onClick={onNavigate && rowClick(() => onNavigate({ view: "case", matterId: c.id }))}
                >
                  <td role="cell" className="at-case-cell">
                    <strong>{c.title}</strong>
                    <span className="at-case-ref">
                      {[c.docketNumber ?? "Not filed yet", item?.analysisJob?.running ? "Reading files" : words(c.stage)].join(" · ")}
                      {item && hasPotentialConflict(item) && <em> · Potential conflict</em>}
                    </span>
                  </td>
                  <td role="cell" data-label="Client">
                    {c.clientName}
                    {!onNavigate && c.clientEmail && (
                      <a href={`mailto:${c.clientEmail}`} className="at-link">
                        {c.clientEmail}
                      </a>
                    )}
                  </td>
                  <td role="cell" data-label="Attorney">
                    {attorneysOf(c) || <span className="at-none">Not assigned</span>}
                  </td>
                  <td role="cell" data-label="Support">
                    {c.support?.fullName ?? <span className="at-none">Not assigned</span>}
                  </td>
                  <td role="cell" data-label="Updated" className="at-date">
                    {formatTimestampDay(c.updatedAt) ?? "Not recorded"}
                  </td>
                  {onNavigate && (
                    <td role="cell" className="at-action-cell">
                      {confirmId === c.id ? (
                        <div className="at-confirm" role="group" aria-label={`Delete ${c.title}?`}>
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
                              await onDeleteCase?.(c.id);
                              await reload();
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
                            route={{ view: "case", matterId: c.id }}
                            onNavigate={onNavigate}
                            aria-label={`View case: ${c.title}`}
                            className="at-link"
                          >
                            View Case
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </AdminLink>
                          {(
                            [
                              ["Reassign", "Reassign case", Users, () => setTeamTarget(c)],
                              ["Manage access to", "Manage access", UserPlus, () => setAccessTarget(c)],
                              ["Delete", "Delete case", Trash2, () => setConfirmId(c.id)],
                            ] as const
                          ).map(([verb, title, Icon, act]) => (
                            <button
                              key={verb}
                              type="button"
                              onClick={act}
                              aria-label={`${verb} ${c.title}`}
                              title={title}
                              className="cp-icon-btn"
                            >
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  )}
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
      {teamTarget && data.people && (
        <ReassignDialog
          row={teamTarget}
          people={data.people}
          onClose={() => setTeamTarget(null)}
          onDone={() => {
            setNotice(`The people on ${teamTarget.title} were changed.`);
            setTeamTarget(null);
            void reload();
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

function ReassignDialog({
  row,
  people,
  onClose,
  onDone,
}: {
  row: CaseTeamRow;
  people: { attorneys: Person[]; support: Person[] };
  onClose: () => void;
  onDone: () => void;
}) {
  const [from, setFrom] = useState(row.attorneys[0]?.id ?? "");
  const [attorney, setAttorney] = useState("");
  const [support, setSupport] = useState(row.support?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supportChanged = support !== (row.support?.id ?? "");
  const leaving = row.attorneys.find((a) => a.id === from);
  // Someone deactivated or moved to other work is still named until replaced.
  const supportOptions =
    row.support && !people.support.some((p) => p.id === row.support!.id) ? [row.support, ...people.support] : people.support;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const change = (body: object) => sendAdminChange("/api/admin/cases", "PATCH", { matterId: row.id, ...body });
    let failed = attorney ? await change({ attorneyId: attorney, fromAttorneyId: from || undefined }) : null;
    if (!failed && attorney) setAttorney("");
    if (!failed && supportChanged) failed = await change({ supportUserId: support || null });
    setBusy(false);
    if (failed) setError(failed);
    else onDone();
  }

  return (
    <Dialog title="Reassign case" subtitle={row.title} busy={busy} onClose={onClose}>
      <form onSubmit={save} className="sh-form">
        {row.attorneys.length > 1 && (
          <label>
            Attorney to replace
            <select value={from} onChange={(e) => setFrom(e.target.value)} className="lot-input">
              {row.attorneys.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName}
                </option>
              ))}
              <option value="">Nobody, add another attorney</option>
            </select>
          </label>
        )}
        <label>
          {leaving ? `New attorney in place of ${leaving.fullName}` : "Attorney"}
          <select value={attorney} onChange={(e) => setAttorney(e.target.value)} className="lot-input">
            <option value="">No change</option>
            {people.attorneys
              .filter((p) => !row.attorneys.some((a) => a.id === p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
          </select>
          {attorney && leaving && <small>{leaving.fullName} will no longer be able to open this case.</small>}
        </label>
        <label>
          Support person
          <select value={support} onChange={(e) => setSupport(e.target.value)} className="lot-input">
            <option value="">Nobody</option>
            {supportOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>
          <small>
            {people.support.length === 0
              ? "Nobody has the Client support duty yet. The firm's owner sets it under Firm Accounts."
              : "They see who is on the case, not what is in it."}
          </small>
        </label>
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        <div className="ad-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="lot-btn lot-btn-ghost at-btn">
            Cancel
          </button>
          <button type="submit" disabled={busy || (!attorney && !supportChanged)} className="lot-btn lot-btn-primary at-btn">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
