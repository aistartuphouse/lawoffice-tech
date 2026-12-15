"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ChevronDown,
  Loader2,
  RefreshCw,
  Scale,
  Settings,
  Shield,
} from "lucide-react";
import type {
  MatterQueueItem,
  MatterWorkspace,
  UserAccount,
} from "@/lib/domain/types";
import { AdminView } from "@/components/admin/AdminView";
import { AttorneyDashboardView } from "@/components/dashboard/AttorneyDashboardView";
import { ClientDashboardView } from "@/components/dashboard/ClientDashboardView";
import { IntakeWizard } from "@/components/intake/IntakeWizard";
import { AttorneyWorkspace } from "@/components/workspace/AttorneyWorkspace";
import { ClientWorkspace } from "@/components/workspace/ClientWorkspace";
import { AccountPortalModal } from "@/components/settings/AccountPortalModal";

type AppMode = "dashboard" | "attorney" | "intake" | "admin";

interface AppShellProps {
  user: UserAccount;
  initialMatterId?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function AppShell({ user, initialMatterId }: AppShellProps) {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<UserAccount>(user);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mode, setMode] = useState<AppMode>(
    initialMatterId ? "attorney" : user.role === "admin" ? "admin" : "dashboard"
  );
  const [returnMode, setReturnMode] = useState<"admin" | "dashboard">(
    user.role === "admin" ? "admin" : "dashboard"
  );
  const [queue, setQueue] = useState<MatterQueueItem[]>([]);
  const [activeMatterId, setActiveMatterId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<MatterWorkspace | null>(null);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [shellError, setShellError] = useState<{
    message: string;
    retry: () => void;
  } | null>(null);

  const loadMatterWorkspace = useCallback(
    async (id: string) => {
      setLoadingWorkspace(true);
      setShellError(null);
      try {
        const res = await fetch(`/api/matters/${id}`);
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          console.error(`[AppShell] Failed loading matter ${id} (${res.status}):`, data);
          setShellError({
            message: "Something went wrong while loading this task. Please try again.",
            retry: () => void loadMatterWorkspace(id),
          });
          return;
        }
        if (data.workspace) {
          setWorkspace(data.workspace);
          setActiveMatterId(id);
        }
      } catch (err) {
        console.error(`[AppShell] Failed loading matter ${id}:`, err);
        setShellError({
          message: "Something went wrong while loading this task. Please try again.",
          retry: () => void loadMatterWorkspace(id),
        });
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [router]
  );

  const refreshQueue = useCallback(
    async (selectId?: string) => {
      setLoadingQueue(true);
      setShellError(null);
      try {
        const res = await fetch("/api/matters");
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          console.error(`[AppShell] Failed loading matters (${res.status}):`, data);
          setShellError({
            message: "Something went wrong while loading your cases. Please try again.",
            retry: () => void refreshQueue(selectId),
          });
          return;
        }
        const items: MatterQueueItem[] = data.matters || [];
        setQueue(items);
        const targetId = selectId || activeMatterId || items[0]?.matter.id;
        if (targetId && items.some((i) => i.matter.id === targetId)) {
          await loadMatterWorkspace(targetId);
        } else {
          setWorkspace(null);
          setActiveMatterId(null);
          if (selectId) {
            setMode(currentUser.role === "admin" ? "admin" : "dashboard");
          }
        }
      } catch (err) {
        console.error("[AppShell] Failed loading matters:", err);
        setShellError({
          message: "Something went wrong while loading your cases. Please try again.",
          retry: () => void refreshQueue(selectId),
        });
      } finally {
        setLoadingQueue(false);
      }
    },
    [activeMatterId, loadMatterWorkspace, router]
  );

  useEffect(() => {
    refreshQueue(initialMatterId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const anyQueueRunning = queue.some((q) => Boolean(q.analysisJob?.running));
  useEffect(() => {
    if (!anyQueueRunning) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/matters", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.matters)) setQueue(data.matters);
      } catch {
        // retry next tick
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [anyQueueRunning]);

  async function handleDeleteCase(matterId: string) {
    setShellError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}`, { method: "DELETE" });
      if (res.ok) {
        await refreshQueue(
          activeMatterId === matterId ? undefined : activeMatterId || undefined
        );
      } else {
        const data = await res.json().catch(() => ({}));
        console.error(`[AppShell] Delete matter ${matterId} failed (${res.status}):`, data);
        setShellError({
          message: "Something went wrong while removing this case. Please try again.",
          retry: () => void handleDeleteCase(matterId),
        });
      }
    } catch (err) {
      console.error(`[AppShell] Delete matter ${matterId} failed:`, err);
      setShellError({
        message: "Something went wrong while removing this case. Please try again.",
        retry: () => void handleDeleteCase(matterId),
      });
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  function handleWorkspaceUpdated(nextWs: MatterWorkspace) {
    setWorkspace(nextWs);
    setQueue((prev) =>
      prev.map((q) =>
        q.matter.id === nextWs.matter.id
          ? {
              ...q,
              matter: nextWs.matter,
              metrics: nextWs.metrics,
              totalAttorneyReviewMs: nextWs.timings
                .filter((t) => t.stage === "attorney_review")
                .reduce((acc, t) => acc + t.durationMs, 0),
            }
          : q
      )
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#02050B] text-[#F2F6FF]">
      {/* Sticky Executive Brand Navigation */}
      <header className="sticky top-0 z-40 border-b border-sky-400/15 bg-[#02050B]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setMode(currentUser.role === "admin" ? "admin" : "dashboard")}
            className="flex items-center gap-3 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#087CFF] to-[#00A8FF] text-white shadow-md">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-2xl font-extrabold uppercase tracking-wide text-white">
                  Justice Amplified
                </span>
                <span className="hidden rounded border border-[#C9A45C]/40 bg-[#C9A45C]/10 px-2 py-0.5 font-mono-code text-[10px] uppercase tracking-wider text-[#C9A45C] sm:inline-block">
                  LawOffice.Tech
                </span>
              </div>
              <p className="text-[11px] text-[#93A6C7]">
                Friendly, source-linked case files &amp; guided review
              </p>
            </div>
          </button>

          {/* User & Account Settings Portal Trigger */}
          <div className="flex flex-wrap items-center gap-2">
            {currentUser.role === "admin" && (
              <div
                role="group"
                aria-label="Admin workspace mode"
                className="inline-flex rounded-lg border border-sky-400/25 bg-[#061329] p-0.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setReturnMode("admin");
                    setMode("admin");
                  }}
                  className={`ja-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                    mode === "admin"
                      ? "bg-[#C9A45C] text-[#02050B]"
                      : "text-[#93A6C7] hover:text-white"
                  }`}
                >
                  <Shield className="h-3 w-3" />
                  Admin View
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReturnMode("dashboard");
                    setMode("dashboard");
                  }}
                  className={`ja-btn rounded-md px-2.5 py-1 font-semibold ${
                    mode === "dashboard"
                      ? "bg-[#087CFF] text-white"
                      : "text-[#93A6C7] hover:text-white"
                  }`}
                >
                  My Workspace
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label="Open account and site settings"
              title={currentUser.fullName}
              data-testid="account-portal-trigger"
              className="ja-btn flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-[#061329] py-1 pl-1 pr-2 text-left text-xs hover:border-[#00A8FF] hover:bg-[#081C38]"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-sky-400/35 bg-gradient-to-br from-[#087CFF]/40 to-[#00A8FF]/30 text-[11px] font-bold text-white">
                {currentUser.avatarDataUrl ? (
                  <img
                    src={currentUser.avatarDataUrl}
                    alt={currentUser.fullName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{getInitials(currentUser.fullName)}</span>
                )}
              </div>
              <ChevronDown className="h-3.5 w-3.5 text-[#93A6C7]" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        {shellError && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-100"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
              {shellError.message}
            </span>
            <button
              type="button"
              onClick={shellError.retry}
              className="inline-flex items-center gap-1 rounded border border-rose-300/40 bg-rose-900/60 px-2.5 py-1 font-semibold text-white hover:bg-rose-800/70"
            >
              <RefreshCw className="h-3 w-3" />
              Retry Task
            </button>
          </div>
        )}
        {mode === "admin" && currentUser.role === "admin" && (
          <AdminView
            currentUser={currentUser}
            queue={queue}
            loadingQueue={loadingQueue}
            onStartNewCase={() => {
              setReturnMode("admin");
              setMode("intake");
            }}
            onOpenCase={async (id) => {
              setReturnMode("admin");
              await loadMatterWorkspace(id);
              setMode("attorney");
            }}
            onDeleteCase={handleDeleteCase}
            onRefreshQueue={() => refreshQueue()}
          />
        )}

        {mode === "dashboard" &&
          (currentUser.role === "client" ? (
            <ClientDashboardView
              user={currentUser}
              queue={queue}
              loading={loadingQueue}
              onStartNewCase={() => {
                setReturnMode("dashboard");
                setMode("intake");
              }}
              onOpenCase={async (id) => {
                setReturnMode("dashboard");
                await loadMatterWorkspace(id);
                setMode("attorney");
              }}
              onDeleteCase={handleDeleteCase}
            />
          ) : (
            <AttorneyDashboardView
              user={currentUser}
              queue={
                currentUser.role === "admin"
                  ? queue.filter((q) => q.matter.ownerUserId === currentUser.id)
                  : queue
              }
              loading={loadingQueue}
              onStartNewCase={() => {
                setReturnMode("dashboard");
                setMode("intake");
              }}
              onOpenCase={async (id) => {
                setReturnMode("dashboard");
                await loadMatterWorkspace(id);
                setMode("attorney");
              }}
              onDeleteCase={handleDeleteCase}
            />
          ))}

        {mode === "intake" && (
          <IntakeWizard
            user={currentUser}
            onBackToDashboard={() => setMode(returnMode)}
            onOpenAttorneyReview={async (newId) => {
              await refreshQueue(newId);
              setMode("attorney");
            }}
          />
        )}

        {mode === "attorney" && (
          <div>
            {loadingWorkspace && !workspace ? (
              <div className="flex items-center justify-center rounded-xl border border-sky-400/20 bg-[#061329] p-16 text-sm text-[#93A6C7]">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#00A8FF]" />
                Loading source-linked matter workspace...
              </div>
            ) : workspace ? (
              (() => {
                const queueEntry = queue.find(
                  (q) => q.matter.id === workspace.matter.id
                );
                const isAdminOversight =
                  currentUser.role === "admin" &&
                  workspace.matter.ownerUserId !== currentUser.id;
                const ownerLabel = queueEntry?.owner
                  ? `${queueEntry.owner.fullName} (${queueEntry.owner.email})`
                  : workspace.matter.ownerUserId || "Unassigned";
                return currentUser.role === "client" ? (
                  <ClientWorkspace
                    workspace={workspace}
                    currentUserId={currentUser.id}
                    onWorkspaceUpdated={handleWorkspaceUpdated}
                    onBackToDashboard={() => setMode(returnMode)}
                    defaultShowTextLayer={
                      currentUser.preferences?.defaultShowTextLayer ?? true
                    }
                    compactMode={currentUser.preferences?.compactMode ?? false}
                  />
                ) : (
                  <AttorneyWorkspace
                    workspace={workspace}
                    userRole={currentUser.role}
                    currentUserId={currentUser.id}
                    isAdminOversight={isAdminOversight}
                    ownerLabel={ownerLabel}
                    onWorkspaceUpdated={handleWorkspaceUpdated}
                    onBackToDashboard={() => setMode(returnMode)}
                    defaultShowTextLayer={
                      currentUser.preferences?.defaultShowTextLayer ?? true
                    }
                    compactMode={currentUser.preferences?.compactMode ?? false}
                  />
                );
              })()
            ) : (
              <div className="rounded-xl border border-sky-400/20 bg-[#061329] p-12 text-center text-sm text-[#93A6C7]">
                No matters selected. Go to{" "}
                <button
                  type="button"
                  onClick={() => setMode("intake")}
                  className="text-[#00A8FF] underline"
                >
                  New Case
                </button>{" "}
                to upload files and folders.
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-sky-400/15 bg-[#02050B]/95">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 text-[11px] text-[#93A6C7] sm:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-white">Justice Amplified</span>
            <span className="hidden text-sky-400/40 sm:inline">·</span>
            <span className="font-mono-code text-[10px] uppercase tracking-wider text-[#C9A45C]">
              LawOffice.Tech
            </span>
            <span className="hidden text-sky-400/40 md:inline">·</span>
            <span>
              Built to make case prep easier — always double-check key quotes against your original files before filing.
            </span>
          </div>
          <div className="flex items-center gap-3">
            {currentUser.organization && (
              <span className="hidden text-[#93A6C7] sm:inline">
                {currentUser.organization}
              </span>
            )}
            <Link
              href="/"
              className="ja-btn inline-flex items-center gap-1 rounded px-2 py-1 text-[#93A6C7] hover:bg-[#081C38] hover:text-white"
            >
              JusticeAmplified.com
            </Link>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="ja-btn inline-flex items-center gap-1 rounded px-2 py-1 text-[#00A8FF] hover:bg-[#081C38]"
            >
              <Settings className="h-3 w-3" />
              Account &amp; Settings
            </button>
          </div>
        </div>
      </footer>

      {/* Mounted only while open, so each open starts from the saved values
          rather than edits left over from a cancelled session. */}
      {accountOpen && (
        <AccountPortalModal
          open
          user={currentUser}
          onClose={() => setAccountOpen(false)}
          onUserUpdated={(updated) => setCurrentUser(updated)}
          onSignOut={handleSignOut}
        />
      )}
    </div>
  );
}
