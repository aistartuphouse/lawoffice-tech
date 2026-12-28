"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CreditCard,
  FilePlus2,
  FolderOpen,
  Headphones,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type {
  MatterQueueItem,
  SecurityAuditLog,
  UserAccount,
  UserRole,
} from "@/lib/domain/types";
import { PilotDashboard } from "@/components/metrics/PilotDashboard";
import { PlaceholderTab } from "@/components/shared/PlaceholderTab";

export type AdminTab =
  | "cases"
  | "users"
  | "security"
  | "telemetry"
  | "purchases"
  | "sales"
  | "support"
  | "network";

type AdminUserRow = UserAccount & { ownedMatterCount: number };

interface AccessMember {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accessRole: string;
  grantedAt: string;
}

interface AdminViewProps {
  currentUser: UserAccount;
  queue: MatterQueueItem[];
  loadingQueue: boolean;
  activeTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  hideInlineTabs?: boolean;
  onStartNewCase: () => void;
  onOpenCase: (matterId: string) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
  onRefreshQueue: () => Promise<void>;
}

function formatUsd(cents?: number): string {
  if (cents === undefined || cents === null) return "—";
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function AdminView({
  currentUser,
  queue,
  loadingQueue,
  activeTab,
  onTabChange,
  hideInlineTabs = false,
  onStartNewCase,
  onOpenCase,
  onDeleteCase,
  onRefreshQueue,
}: AdminViewProps) {
  const [internalTab, setInternalTab] = useState<AdminTab>("cases");
  const tab = activeTab ?? internalTab;
  const setTab = (next: AdminTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<"all" | "mine" | "urgent" | "review" | "accepted">("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Users tab state
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Security logs tab state
  const [logs, setLogs] = useState<SecurityAuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logFilter, setLogFilter] = useState("");

  // Matter access modal/drawer state
  const [accessMatterId, setAccessMatterId] = useState<string | null>(null);
  const [accessMembers, setAccessMembers] = useState<AccessMember[]>([]);
  const [accessEmail, setAccessEmail] = useState("");
  const [accessRole, setAccessRole] = useState<"viewer" | "attorney" | "staff">("viewer");
  const [accessBusy, setAccessBusy] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to load users.");
        return;
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch {
      setErrorMsg("Unable to reach server while loading users.");
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  const fetchLogs = useCallback(async () => {
    setLoadingLogs(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/security", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to load security audit logs.");
        return;
      }
      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch {
      setErrorMsg("Unable to reach server while loading security logs.");
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "users") void fetchUsers();
    if (tab === "security") void fetchLogs();
  }, [tab, fetchUsers, fetchLogs]);

  async function handleUpdateUser(
    userId: string,
    patch: { role?: UserRole; isActive?: boolean }
  ) {
    setBusyUserId(userId);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...patch }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to update user.");
        return;
      }
      await fetchUsers();
    } catch {
      setErrorMsg("Could not reach server.");
    } finally {
      setBusyUserId(null);
    }
  }

  async function openAccessManager(matterId: string) {
    setAccessMatterId(matterId);
    setAccessEmail("");
    setErrorMsg(null);
    setAccessBusy(true);
    try {
      const res = await fetch(
        `/api/admin/access?matterId=${encodeURIComponent(matterId)}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to load matter access list.");
        return;
      }
      setAccessMembers(Array.isArray(data.members) ? data.members : []);
    } finally {
      setAccessBusy(false);
    }
  }

  async function handleGrantAccess(e: React.FormEvent) {
    e.preventDefault();
    if (!accessMatterId || !accessEmail.trim()) return;
    setAccessBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matterId: accessMatterId,
          email: accessEmail.trim(),
          accessRole,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to grant access.");
        return;
      }
      setAccessMembers(Array.isArray(data.members) ? data.members : []);
      setAccessEmail("");
    } finally {
      setAccessBusy(false);
    }
  }

  async function handleRevokeAccess(userId: string) {
    if (!accessMatterId) return;
    setAccessBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/access", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matterId: accessMatterId, userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to revoke access.");
        return;
      }
      setAccessMembers(Array.isArray(data.members) ? data.members : []);
    } finally {
      setAccessBusy(false);
    }
  }

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queue.filter((item) => {
      const m = item.matter;
      if (stageFilter === "mine") {
        if (m.ownerUserId !== currentUser.id) return false;
      } else if (stageFilter === "urgent") {
        if (
          m.urgency !== "critical_deadline" &&
          m.conflictStatus !== "potential_conflict"
        ) {
          return false;
        }
      } else if (stageFilter === "review") {
        if (m.stage === "accepted" || m.stage === "declined") return false;
      } else if (stageFilter === "accepted") {
        if (m.stage !== "accepted") return false;
      }

      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.clientName.toLowerCase().includes(q) ||
        m.clientEmail.toLowerCase().includes(q) ||
        m.opposingParty.toLowerCase().includes(q) ||
        (item.owner?.fullName || "").toLowerCase().includes(q) ||
        (item.owner?.email || "").toLowerCase().includes(q)
      );
    });
  }, [queue, search, stageFilter, currentUser.id]);

  const filteredLogs = useMemo(() => {
    const q = logFilter.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.eventType.toLowerCase().includes(q) ||
        l.detail.toLowerCase().includes(q) ||
        (l.targetMatterId || "").toLowerCase().includes(q)
    );
  }, [logs, logFilter]);

  const urgentCount = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.matter.urgency === "critical_deadline" ||
          q.matter.conflictStatus === "potential_conflict"
      ).length,
    [queue]
  );

  const uniqueOwnersCount = useMemo(
    () =>
      new Set(
        queue.map((q) => q.matter.ownerUserId).filter((id): id is string => Boolean(id))
      ).size,
    [queue]
  );

  return (
    <div className="ja-fade-in space-y-5">
      {/* Admin Header matching lawoffice-tech/main/admin */}
      <div className="lot-view-head">
        <div>
          <h1 className="lot-view-title">Operations overview.</h1>
          <p className="lot-view-sub">
            Cross-account oversight · {currentUser.fullName} · every sensitive action is recorded in the append-only audit log.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onRefreshQueue()}
            className="lot-btn lot-btn-ghost lot-btn-sm"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingQueue ? "animate-spin" : ""}`} />
            Refresh Data
          </button>
          <button
            type="button"
            onClick={onStartNewCase}
            className="lot-btn lot-btn-primary lot-btn-sm"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Start New Case
          </button>
        </div>
      </div>

      <div className="lot-stat-row">
        <div className="lot-stat">
          <div className="v">{queue.length}</div>
          <div className="l">Total cases</div>
        </div>
        <div className="lot-stat blue">
          <div className="v">{uniqueOwnersCount}</div>
          <div className="l">Active case owners</div>
        </div>
        <div className={`lot-stat${urgentCount > 0 ? " alert" : " ok"}`}>
          <div className="v">{urgentCount}</div>
          <div className="l">Urgent / conflict alerts</div>
        </div>
        <div className="lot-stat ok">
          <div className="v">{queue.filter((q) => q.analysisJob?.running).length}</div>
          <div className="l">Running AI jobs</div>
        </div>
      </div>

      {/* Sub-navigation Tabs (hidden when AppShell drives navigation via sidebar) */}
      {!hideInlineTabs && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[rgba(130,170,255,0.14)] pb-3">
          {(
            [
              { id: "cases", label: `All Cases (${queue.length})`, icon: FolderOpen },
              { id: "users", label: "Users & Roles", icon: Users },
              { id: "security", label: "Security Audit Log", icon: ShieldCheck },
              { id: "telemetry", label: "Pilot Telemetry", icon: Activity },
              { id: "purchases", label: "Purchases", icon: CreditCard },
              { id: "sales", label: "Sales Pipeline", icon: TrendingUp },
              { id: "support", label: "Support", icon: Headphones },
              { id: "network", label: "Attorney Network", icon: Scale },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`lot-filter-btn inline-flex items-center gap-1.5${active ? " active" : ""}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: ALL CASES */}
      {tab === "cases" && (
        <div className="lot-panel overflow-hidden">
          <div className="lot-panel-tabs" role="tablist" aria-label="Filter cases">
            {(
              [
                { id: "all", label: `All (${queue.length})` },
                {
                  id: "mine",
                  label: `My Cases (${queue.filter((q) => q.matter.ownerUserId === currentUser.id).length})`,
                },
                { id: "urgent", label: `Urgent / Conflict (${urgentCount})` },
                { id: "review", label: "In Review" },
                { id: "accepted", label: "Accepted" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={stageFilter === f.id}
                onClick={() => setStageFilter(f.id)}
                className={`lot-panel-tab${stageFilter === f.id ? " active" : ""}`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="lot-panel-head flex-wrap gap-3">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5F7398]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search case, owner, client, opposing party..."
                className="lot-input has-icon py-2 text-[12.5px]"
              />
            </div>
            <span className="lot-mono text-[10.5px] text-[#5F7398]">
              {filteredQueue.length} case{filteredQueue.length === 1 ? "" : "s"}
            </span>
          </div>

          <div key={stageFilter} className="ja-fade-in p-4">
          {filteredQueue.length === 0 ? (
            <div className="rounded-xl border border-dashed border-sky-400/25 bg-[#02050B]/55 p-10 text-center text-xs text-[#93A6C7]">
              No cases match the current filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredQueue.map((item) => {
                const m = item.matter;
                const readable =
                  item.metrics.coverage.parsedOk +
                  item.metrics.coverage.ocrCompleted;
                const isConfirming = confirmDeleteId === m.id;
                const isOwnedByAdmin = m.ownerUserId === currentUser.id;
                return (
                  <div
                    key={m.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenCase(m.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpenCase(m.id);
                      }
                    }}
                    className="lot-panel lot-hover-card cursor-pointer p-4 hover:border-[rgba(0,168,255,0.5)] hover:bg-[#081C38]/65"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-sky-500/20 px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase text-[#00A8FF]">
                            {item.analysisJob?.running
                              ? "AI Running"
                              : m.stage.replace(/_/g, " ")}
                          </span>
                          <span className="rounded-full border border-sky-400/25 bg-[#02050B]/70 px-2 py-0.5 text-[10px] text-[#93A6C7]">
                            Owner:{" "}
                            <strong className="text-white">
                              {item.owner
                                ? `${item.owner.fullName} (${item.owner.email})`
                                : isOwnedByAdmin
                                ? currentUser.fullName
                                : m.ownerUserId || "Unassigned / Sample"}
                            </strong>
                          </span>
                          {m.conflictStatus === "potential_conflict" && (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono-code text-[10px] uppercase text-amber-200">
                              Conflict Check
                            </span>
                          )}
                        </div>
                        <h3 className="ja-wrap text-base font-bold text-white">
                          {m.title}
                        </h3>
                        <p className="ja-wrap text-xs text-[#93A6C7]">
                          Client: <strong className="text-white">{m.clientName}</strong>
                          {m.clientEmail ? ` (${m.clientEmail})` : ""} · Opposing:{" "}
                          <strong className="text-white">{m.opposingParty}</strong> ·{" "}
                          {readable}/{item.metrics.coverage.totalFiles} readable · Quote proof{" "}
                          {item.metrics.provenancePassRate}% · Claimed{" "}
                          {formatUsd(m.claimedAmountCents)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openAccessManager(m.id);
                          }}
                          className="lot-btn lot-btn-sm lot-btn-ghost"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Access
                        </button>
                        {isConfirming ? (
                          <div
                            className="flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={deletingId === m.id}
                              onClick={async (e) => {
                                e.stopPropagation();
                                setDeletingId(m.id);
                                try {
                                  await onDeleteCase(m.id);
                                  setConfirmDeleteId(null);
                                } finally {
                                  setDeletingId(null);
                                }
                              }}
                              className="lot-btn lot-btn-sm lot-btn-danger"
                            >
                              {deletingId === m.id ? "Removing..." : "Confirm Delete"}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteId(null);
                              }}
                              className="lot-btn lot-btn-sm lot-btn-ghost"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title="Delete case"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(m.id);
                            }}
                            className="lot-btn lot-btn-sm lot-btn-ghost px-2"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCase(m.id);
                          }}
                          className="lot-btn lot-btn-sm lot-btn-primary"
                        >
                          Open Case
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>
      )}

      {/* TAB 2: USERS & ROLES */}
      {tab === "users" && (
        <div className="space-y-3 rounded-xl border border-sky-400/20 bg-[#061329] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Registered Accounts ({users.length})
            </h2>
            <button
              type="button"
              onClick={() => void fetchUsers()}
              className="inline-flex items-center gap-1 rounded border border-sky-400/20 px-2.5 py-1 text-[11px] text-[#93A6C7] hover:text-white"
            >
              <RefreshCw className={`h-3 w-3 ${loadingUsers ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
          {loadingUsers && users.length === 0 ? (
            <div className="flex items-center gap-2 py-8 text-xs text-[#93A6C7]">
              <Loader2 className="h-4 w-4 animate-spin text-[#00A8FF]" />
              Loading accounts...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-sky-400/15 font-mono-code text-[10px] uppercase text-[#93A6C7]">
                  <tr>
                    <th className="py-2 pr-3">User</th>
                    <th className="py-2 pr-3">Organization</th>
                    <th className="py-2 pr-3">Cases</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-400/10">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    const busy = busyUserId === u.id;
                    return (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-white">
                            {u.fullName}{" "}
                            {isSelf && (
                              <span className="ml-1 rounded bg-[#087CFF]/20 px-1.5 py-0.5 text-[10px] text-[#00A8FF]">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#93A6C7]">{u.email}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-[#93A6C7]">
                          {u.organization || "—"}
                        </td>
                        <td className="py-2.5 pr-3 font-mono-code text-white">
                          {u.ownedMatterCount}
                        </td>
                        <td className="py-2.5 pr-3">
                          <select
                            aria-label={`Role for ${u.email}`}
                            disabled={busy || isSelf}
                            value={u.role}
                            onChange={(e) =>
                              void handleUpdateUser(u.id, {
                                role: e.target.value as UserRole,
                              })
                            }
                            className="rounded border border-sky-400/25 bg-[#02050B] px-2 py-1 text-xs text-white disabled:opacity-50"
                          >
                            <option value="client">client</option>
                            <option value="attorney">attorney</option>
                            <option value="staff">staff</option>
                            <option value="admin">admin</option>
                          </select>
                        </td>
                        <td className="py-2.5 pr-3">
                          <button
                            type="button"
                            disabled={busy || isSelf}
                            onClick={() =>
                              void handleUpdateUser(u.id, { isActive: !u.isActive })
                            }
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold disabled:opacity-50 ${
                              u.isActive
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {u.isActive ? "Active" : "Deactivated"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SECURITY AUDIT LOG */}
      {tab === "security" && (
        <div className="space-y-3 rounded-xl border border-sky-400/20 bg-[#061329] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Security &amp; Oversight Audit Log ({filteredLogs.length})
            </h2>
            <div className="flex items-center gap-2">
              <input
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                placeholder="Filter events..."
                className="rounded-lg border border-sky-400/20 bg-[#02050B] px-3 py-1 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => void fetchLogs()}
                className="inline-flex items-center gap-1 rounded border border-sky-400/20 px-2.5 py-1 text-[11px] text-[#93A6C7] hover:text-white"
              >
                <RefreshCw className={`h-3 w-3 ${loadingLogs ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>

          <div className="max-h-[480px] space-y-2 overflow-y-auto">
            {filteredLogs.map((l) => (
              <div
                key={l.id}
                className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-code text-[11px] font-semibold text-[#00A8FF]">
                    {l.eventType}
                  </span>
                  <span className="font-mono-code text-[10px] text-[#93A6C7]">
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1 text-slate-200">{l.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: PILOT TELEMETRY */}
      {tab === "telemetry" && (
        <PilotDashboard queue={queue} onSelectMatter={onOpenCase} />
      )}

      {/* TAB 5–8: PLACEHOLDER OPS TABS (preserved from lawoffice.tech/main) */}
      {tab === "purchases" && (
        <PlaceholderTab
          title="Purchases"
          badge="Coming Soon · No Live Data"
          icon={CreditCard}
          description="Orders, plans, billing events, and fulfillment checks across individual and business accounts."
          plannedItems={[
            "Order history, plans, and invoice status",
            "Jurisdiction permissibility checks before fulfillment",
            "Payment webhook reconciliation & refunds",
            "CSV export for accounting & ops",
          ]}
          note="Admin-only placeholder view. No payment processor or billing records are connected yet."
        />
      )}

      {tab === "sales" && (
        <PlaceholderTab
          title="Sales Pipeline"
          badge="Coming Soon · No Live Data"
          icon={TrendingUp}
          description="Leads, plan interest, and upgrade tracking. Sales roles will see metadata only — never client matter contents."
          plannedItems={[
            "Lead capture and qualification stages",
            "Upgrade conversion tracking by tier",
            "Strict metadata-only scoping (zero matter access)",
            "Server-enforced sales staff role permissions",
          ]}
          note="Admin-only placeholder view. No CRM or sales records are connected yet."
        />
      )}

      {tab === "support" && (
        <PlaceholderTab
          title="Support"
          badge="Coming Soon · No Live Data"
          icon={Headphones}
          description="Customer service tickets, SLA tracking, and time-boxed, consent-gated support access grants."
          plannedItems={[
            "Ticket queue with SLA timers and priority",
            "Consented temporary grants audited in Security Log",
            "Customer history & onboarding assistance",
            "Server-enforced support staff role permissions",
          ]}
          note="Admin-only placeholder view. No ticketing backend is connected yet."
        />
      )}

      {tab === "network" && (
        <PlaceholderTab
          title="Attorney Network"
          badge="Coming Soon · No Live Data"
          icon={Scale}
          description="Independent licensed-attorney roster, vetting pipeline, jurisdictions, and review-request assignment health."
          plannedItems={[
            "Attorney application & bar-verification vetting",
            "Practice area & jurisdiction coverage matrix",
            "Unassigned review-request SLA monitoring",
            "Conflict-process status tracking",
          ]}
          note="Admin-only placeholder view. No external attorney roster data is connected yet."
        />
      )}

      {/* Matter Access Sharing Modal */}
      {accessMatterId && (
        <div
          className="lot-modal-wrap z-50"
          role="dialog"
          aria-modal="true"
          aria-label="Manage Matter Access"
        >
          <div className="lot-modal max-w-md p-5">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#00A8FF]" />
                <h3 className="text-sm font-semibold text-white">
                  Manage Matter Access
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAccessMatterId(null)}
                className="rounded p-1 text-[#93A6C7] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleGrantAccess} className="mt-3 flex gap-2">
              <input
                type="email"
                required
                value={accessEmail}
                onChange={(e) => setAccessEmail(e.target.value)}
                placeholder="User email to grant access"
                className="flex-1 rounded-lg border border-sky-400/25 bg-[#02050B] px-3 py-1.5 text-xs text-white"
              />
              <select
                value={accessRole}
                onChange={(e) =>
                  setAccessRole(e.target.value as "viewer" | "attorney" | "staff")
                }
                className="rounded-lg border border-sky-400/25 bg-[#02050B] px-2 py-1.5 text-xs text-white"
              >
                <option value="viewer">viewer</option>
                <option value="attorney">attorney</option>
                <option value="staff">staff</option>
              </select>
              <button
                type="submit"
                disabled={accessBusy}
                className="rounded-lg bg-[#087CFF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-50"
              >
                Grant
              </button>
            </form>

            <div className="mt-4 max-h-56 space-y-2 overflow-y-auto">
              {accessMembers.length === 0 ? (
                <p className="text-xs text-[#93A6C7]">No shared users yet.</p>
              ) : (
                accessMembers.map((m) => (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-white">
                        {m.fullName} ({m.accessRole})
                      </p>
                      <p className="text-[11px] text-[#93A6C7]">{m.email}</p>
                    </div>
                    {m.accessRole !== "owner" && (
                      <button
                        type="button"
                        disabled={accessBusy}
                        onClick={() => void handleRevokeAccess(m.userId)}
                        className="text-[11px] text-rose-300 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
