"use client";

import React, { useState } from "react";
import { Download } from "lucide-react";
import { BalanceLoader, EmptyArt } from "@/components/ui/Brand";
import { NoResults } from "@/components/ui/NoResults";
import { ClientSearchBar } from "@/components/dashboard/ClientSearchBar";
import { TablePagination } from "@/components/dashboard/TablePagination";
import { PilotDashboard } from "@/components/metrics/PilotDashboard";
import { ADMIN_TOOLS, type AdminRoute, type AdminTool } from "@/lib/admin/directory";
import { pageOf } from "@/lib/attorney/practice";
import type { MatterQueueItem, SecurityAuditLog, UserAccount } from "@/lib/domain/types";
import { words } from "@/lib/text/words";
import { AdminBreadcrumbs } from "./AdminNavigation";
import { CaseTeams } from "./CaseTeams";
import { Connections } from "./Connections";
import { FirmAccounts } from "./FirmAccounts";
import { sendAdminChange, useAdminFetch } from "./useAdminFetch";

interface AdminToolsViewProps {
  currentUser: UserAccount;
  queue: MatterQueueItem[];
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
  const { tool, queue, currentUser, onNavigate, onOpenCase, onDeleteCase } = props;
  const label = ADMIN_TOOLS.find((t) => t.id === tool)?.label ?? "";
  return (
    <div>
      <AdminBreadcrumbs current={label} onNavigate={onNavigate} />
      <div className="at-head">
        <h1 className="lot-view-title at-title">{label}</h1>
        {tool === "security" && (
          <a
            href="/api/security/export"
            download
            title="Download every entry as a spreadsheet file (CSV)"
            className="lot-btn lot-btn-ghost at-btn"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export logs
          </a>
        )}
      </div>
      {tool === "executive" && <FirmAccounts currentUser={currentUser} onNavigate={onNavigate} />}
      {tool === "cases" && <CaseTeams queue={queue} onNavigate={onNavigate} onDeleteCase={onDeleteCase} />}
      {tool === "security" && <SecurityLog />}
      {tool === "telemetry" && (
        <>
          <Connections />
          <PilotDashboard queue={queue} onSelectMatter={onOpenCase} />
        </>
      )}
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

export function Purchases() {
  const { data, status, reload } = useAdminFetch<{ requests: Purchase[] }>("/api/admin/purchases");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);

  async function check() {
    setChecking(true);
    setResult(null);
    try {
      const res = await fetch("/api/billing/reconcile", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { checked?: number; changed?: number; failed?: number; error?: string };
      setResult(
        res.ok
          ? {
              text: `Checked ${body.checked ?? 0} plans. ${body.changed ?? 0} changed.${body.failed ? ` ${body.failed} couldn't be read, so try again later.` : ""}`,
              failed: Boolean(body.failed),
            }
          : { text: body.error ?? "Plans weren't checked. Please try again.", failed: true }
      );
      if (res.ok) await reload();
    } catch {
      setResult({ text: "Could not reach the server. Please try again.", failed: true });
    }
    setChecking(false);
  }

  return (
    <div className="lot-panel at-panel">
      <div className="fa-intro ad-check">
        <button type="button" disabled={checking} onClick={() => void check()} className="lot-btn lot-btn-ghost at-btn">
          {checking ? "Checking…" : "Check plans against Stripe"}
        </button>
        {result && <p role={result.failed ? "alert" : "status"}>{result.text}</p>}
      </div>
      {!data ? (
        <ListState failed={status === "failed"} retry={reload} />
      ) : data.requests.length === 0 ? (
        <div className="at-state">
          <EmptyArt name="case" />
          <h2>No purchases yet</h2>
          <p>When a client asks to hire an attorney, it appears here.</p>
        </div>
      ) : (
        <table className="at-table at-cases ad-purchases" role="table">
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

export function Support() {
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
