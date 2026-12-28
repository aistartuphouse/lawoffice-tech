"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Briefcase,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  CreditCard,
  FilePlus2,
  FileText,
  FolderOpen,
  Headphones,
  LayoutDashboard,
  Loader2,
  MessageSquare,
  Pin,
  PinOff,
  RefreshCw,
  Scale,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import type {
  MatterQueueItem,
  MatterWorkspace,
  UserAccount,
  UserPreferences,
} from "@/lib/domain/types";
import { AdminView, type AdminTab } from "@/components/admin/AdminView";
import { AttorneyDashboardView } from "@/components/dashboard/AttorneyDashboardView";
import { ClientDashboardView } from "@/components/dashboard/ClientDashboardView";
import { IntakeWizard } from "@/components/intake/IntakeWizard";
import {
  AttorneyWorkspace,
  type AttorneyTab,
} from "@/components/workspace/AttorneyWorkspace";
import {
  ClientWorkspace,
  type ClientTab,
} from "@/components/workspace/ClientWorkspace";
import { AccountPortalModal } from "@/components/settings/AccountPortalModal";
import {
  ClientSettingsModal,
  type SettingsMessage,
} from "@/components/client/ClientSettingsModal";
import { BrandLockup } from "@/components/ui/PortalPrimitives";
import { ClientTopbar } from "@/components/client/ClientTopbar";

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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(
    () => user.preferences?.sidebarPinned ?? false
  );
  const [matterMenuOpen, setMatterMenuOpen] = useState(false);
  const matterMenuRef = useRef<HTMLDivElement>(null);

  const saveUserPreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      setCurrentUser((prev) => ({
        ...prev,
        preferences: { ...(prev.preferences || {}), ...patch },
      }));
      try {
        const res = await fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preferences: patch }),
        });
        if (res.ok) {
          const data = (await res.json()) as { user?: UserAccount };
          if (data.user) {
            setCurrentUser(data.user);
          }
        }
      } catch {
        // ignore transient network errors; local state stays responsive
      }
    },
    []
  );

  useEffect(() => {
    if (!matterMenuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (!matterMenuRef.current?.contains(e.target as Node)) {
        setMatterMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMatterMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [matterMenuOpen]);

  // Restore user's pin preference: prefer synced account setting, fallback to localStorage
  useEffect(() => {
    if (currentUser.preferences?.sidebarPinned !== undefined) {
      setSidebarPinned(currentUser.preferences.sidebarPinned);
      return;
    }
    try {
      if (localStorage.getItem("lot-sidebar-pinned") === "1") {
        setSidebarPinned(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [currentUser.preferences?.sidebarPinned]);

  function togglePin() {
    const next = !sidebarPinned;
    setSidebarPinned(next);
    try {
      localStorage.setItem("lot-sidebar-pinned", next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    void saveUserPreferences({ sidebarPinned: next });
  }

  const [mode, setMode] = useState<AppMode>(
    initialMatterId ? "attorney" : user.role === "admin" ? "admin" : "dashboard"
  );
  const [returnMode, setReturnMode] = useState<"admin" | "dashboard">(
    user.role === "admin" ? "admin" : "dashboard"
  );

  // Controlled sidebar tabs matching lawoffice-tech/main
  const [adminTab, setAdminTab] = useState<AdminTab>("cases");
  const [clientTab, setClientTab] = useState<ClientTab>("dashboard");
  const [attorneyTab, setAttorneyTab] = useState<AttorneyTab>(
    user.preferences?.defaultAttorneyTab ?? "packet"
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

  // Clients get the simplified shell: a slim top bar and no sidebar.
  const isClient = currentUser.role === "client";

  // Connecting a social sign-in leaves the site and returns here with the
  // result in the address, so reopen settings to show how it went.
  const [connectionMessage, setConnectionMessage] = useState<SettingsMessage>();
  useEffect(() => {
    if (!isClient) return;
    const url = new URL(window.location.href);
    const linked = url.searchParams.get("oauthLinked");
    const failed = url.searchParams.get("oauthError");
    if (!linked && !failed) return;
    url.searchParams.delete("oauthLinked");
    url.searchParams.delete("oauthError");
    window.history.replaceState(null, "", url);
    // Anyone can write a link with an error in it, so never show its own words.
    setConnectionMessage(
      !failed
        ? { tone: "good", text: "Your account is connected. You can sign in with it from now on." }
        : /already linked/i.test(failed)
        ? { tone: "bad", text: "That account is already connected to a different LawOffice.tech login." }
        : /cancelled/i.test(failed)
        ? { tone: "bad", text: "Connecting was cancelled. Nothing changed." }
        : { tone: "bad", text: "We couldn't connect that account. Please try again." }
    );
    setAccountOpen(true);
  }, [isClient]);
  const isAttorneyTheme =
    currentUser.role === "attorney" || currentUser.role === "staff";
  const themeClass =
    currentUser.role === "admin" && mode === "admin"
      ? "lot-theme-admin"
      : isAttorneyTheme
      ? "lot-theme-attorney"
      : "lot-theme-client";

  const loadMatterWorkspace = useCallback(
    async (id: string): Promise<boolean> => {
      setLoadingWorkspace(true);
      setShellError(null);
      try {
        const res = await fetch(`/api/matters/${id}`);
        if (res.status === 401) {
          router.push("/login");
          return false;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          console.error(`[AppShell] Failed loading matter ${id} (${res.status}):`, data);
          setShellError({
            message: "Something went wrong while loading this task. Please try again.",
            retry: () => void loadMatterWorkspace(id),
          });
          return false;
        }
        if (data.workspace) {
          setWorkspace(data.workspace);
          setActiveMatterId(id);
        }
        return Boolean(data.workspace);
      } catch (err) {
        console.error(`[AppShell] Failed loading matter ${id}:`, err);
        setShellError({
          message: "Something went wrong while loading this task. Please try again.",
          retry: () => void loadMatterWorkspace(id),
        });
        return false;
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
    [activeMatterId, currentUser.role, loadMatterWorkspace, router]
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

  async function openMatter(id: string, backTo: "admin" | "dashboard") {
    setReturnMode(backTo);
    setSidebarOpen(false);
    if (isClient) {
      // Only leave the current screen once the case is here: switching early
      // would show a different case under the name the client just clicked.
      if (!(await loadMatterWorkspace(id))) {
        setShellError({
          message: "We couldn't open that case. Please try again.",
          retry: () => void openMatter(id, backTo),
        });
        return;
      }
      setClientTab("dashboard");
      setMode("attorney");
      window.scrollTo({ top: 0 });
      return;
    }
    setClientTab("dashboard");
    setAttorneyTab(currentUser.preferences?.defaultAttorneyTab ?? "packet");
    await loadMatterWorkspace(id);
    setMode("attorney");
  }

  // Dynamic counts for open workspace sidebar items
  const wsCounts = workspace
    ? {
        docs: workspace.documents.length,
        dated: workspace.facts.filter((f) => Boolean(f.eventDate)).length,
        evidence: workspace.facts.filter(
          (f) => f.verificationStatus !== "attorney_rejected"
        ).length,
        issues:
          workspace.elements.length +
          workspace.contradictions.filter((c) => !c.resolved).length,
        questions: workspace.questions.filter((q) => q.status === "pending").length,
        tasks: (workspace.deadlines || []).filter((d) => !d.completed).length,
        drafts: workspace.drafts?.length || 0,
      }
    : null;

  function navSec(label: string) {
    return (
      <div className="lot-nav-sec" aria-hidden="true">
        <span className="lot-nav-sec-text">{label}</span>
      </div>
    );
  }

  function navBtn(
    id: string,
    label: string,
    active: boolean,
    onClick: () => void,
    options?: { icon?: React.ReactNode; count?: number | string }
  ) {
    return (
      <button
        key={id}
        type="button"
        title={label}
        aria-label={label}
        aria-pressed={active}
        onClick={(e) => {
          onClick();
          setSidebarOpen(false);
          e.currentTarget.blur();
        }}
        className={`lot-nav-item${active ? " active" : ""}`}
      >
        <span className="flex h-4 w-4 shrink-0 items-center justify-center opacity-85">
          {options?.icon || <Briefcase className="h-3.5 w-3.5" />}
        </span>
        <span className="lot-nav-label">{label}</span>
        {options?.count !== undefined && (
          <span className="lot-n">{options.count}</span>
        )}
      </button>
    );
  }

  function renderSidebar() {
    if (mode === "attorney" && workspace && wsCounts) {
      // Attorney / Staff / Admin case view — merged from lawoffice-tech/main/attorney/index.html
      return (
        <>
          {navBtn(
            "back-matters",
            returnMode === "admin" ? "All Cases (Admin)" : "All Matters",
            false,
            () => setMode(returnMode),
            { icon: <ArrowLeft className="h-3.5 w-3.5" /> }
          )}

          {navSec("Casework")}
          {navBtn("packet", "Case Packet", attorneyTab === "packet", () => setAttorneyTab("packet"), {
            icon: <Briefcase className="h-3.5 w-3.5" />,
          })}
          {navBtn("issues", "Issue Spotting", attorneyTab === "issues", () => setAttorneyTab("issues"), {
            icon: <ShieldAlert className="h-3.5 w-3.5" />,
            count: wsCounts.issues,
          })}
          {navBtn("timeline", "Timeline", attorneyTab === "timeline", () => setAttorneyTab("timeline"), {
            icon: <Clock className="h-3.5 w-3.5" />,
            count: wsCounts.dated,
          })}
          {navBtn("documents", "Documents", attorneyTab === "documents", () => setAttorneyTab("documents"), {
            icon: <FolderOpen className="h-3.5 w-3.5" />,
            count: wsCounts.docs,
          })}
          {navBtn("tasks", "Tasks & Deadlines", attorneyTab === "tasks", () => setAttorneyTab("tasks"), {
            icon: <CalendarClock className="h-3.5 w-3.5" />,
            count: wsCounts.tasks,
          })}
          {navBtn("drafts", "Drafts", attorneyTab === "drafts", () => setAttorneyTab("drafts"), {
            icon: <Scale className="h-3.5 w-3.5" />,
            count: wsCounts.drafts,
          })}

          {navSec("Firm & AI")}
          {navBtn("ai", "AI Workspace", attorneyTab === "ai", () => setAttorneyTab("ai"), {
            icon: <Bot className="h-3.5 w-3.5" />,
          })}
          {navBtn("messages", "Messages", attorneyTab === "messages", () => setAttorneyTab("messages"), {
            icon: <MessageSquare className="h-3.5 w-3.5" />,
            count: wsCounts.questions || undefined,
          })}
        </>
      );
    }

    if (mode === "admin" && currentUser.role === "admin") {
      return (
        <>
          {navSec("Operations")}
          {navBtn("cases", "All Cases", adminTab === "cases", () => setAdminTab("cases"), {
            icon: <FolderOpen className="h-3.5 w-3.5" />,
            count: queue.length,
          })}
          {navBtn("users", "Users & Roles", adminTab === "users", () => setAdminTab("users"), {
            icon: <Users className="h-3.5 w-3.5" />,
          })}

          {navSec("Revenue")}
          {navBtn("purchases", "Purchases", adminTab === "purchases", () => setAdminTab("purchases"), {
            icon: <CreditCard className="h-3.5 w-3.5" />,
          })}
          {navBtn("sales", "Sales Pipeline", adminTab === "sales", () => setAdminTab("sales"), {
            icon: <TrendingUp className="h-3.5 w-3.5" />,
          })}

          {navSec("Service")}
          {navBtn("support", "Support", adminTab === "support", () => setAdminTab("support"), {
            icon: <Headphones className="h-3.5 w-3.5" />,
          })}
          {navBtn("network", "Attorney Network", adminTab === "network", () => setAdminTab("network"), {
            icon: <Scale className="h-3.5 w-3.5" />,
          })}

          {navSec("Governance")}
          {navBtn("security", "Security Audit Log", adminTab === "security", () => setAdminTab("security"), {
            icon: <ShieldCheck className="h-3.5 w-3.5" />,
          })}
          {navBtn("telemetry", "Pilot Telemetry", adminTab === "telemetry", () => setAdminTab("telemetry"), {
            icon: <Activity className="h-3.5 w-3.5" />,
          })}
        </>
      );
    }

    // Default Dashboard / Intake sidebar
    return (
      <>
        {navSec(isAttorneyTheme ? "Practice" : "Workspace")}
        {navBtn("dashboard", "Dashboard", mode === "dashboard", () => setMode("dashboard"), {
          icon: <LayoutDashboard className="h-3.5 w-3.5" />,
          count:
            currentUser.role === "admin"
              ? queue.filter((q) => q.matter.ownerUserId === currentUser.id).length
              : queue.length,
        })}
        {navBtn("intake", "New Case", mode === "intake", () => {
          setReturnMode("dashboard");
          setMode("intake");
        }, {
          icon: <FilePlus2 className="h-3.5 w-3.5" />,
        })}

        {queue.length > 0 && (
          <>
            {navSec("Recent Matters")}
            {queue.slice(0, 5).map((q) =>
              navBtn(
                `matter-${q.matter.id}`,
                q.matter.title,
                activeMatterId === q.matter.id && mode === "attorney",
                () =>
                  void openMatter(
                    q.matter.id,
                    currentUser.role === "admin" ? "admin" : "dashboard"
                  ),
                { icon: <Briefcase className="h-3.5 w-3.5" /> }
              )
            )}
          </>
        )}

        {navSec("Account")}
        {navBtn("settings", "Account & Settings", false, () => setAccountOpen(true), {
          icon: <Settings className="h-3.5 w-3.5" />,
        })}
      </>
    );
  }

  // Clients can't change this any more, so an old choice must not stick.
  const isCompactMode = !isClient && Boolean(currentUser.preferences?.compactMode);
  const isReducedMotion = Boolean(currentUser.preferences?.reducedMotion);

  return (
    <div
      className={`lot-scope lot-shell ${themeClass}${isClient ? " cp-shell" : ""}${
        sidebarPinned && !isClient ? " sidebar-pinned" : ""
      }${isCompactMode ? " lot-compact" : ""}${
        isReducedMotion ? " lot-reduced-motion" : ""
      }`}
    >
      {isClient ? (
        <ClientTopbar
          user={currentUser}
          initials={getInitials(currentUser.fullName)}
          showBackToCases={mode !== "dashboard"}
          messages={
            mode === "attorney" && workspace && wsCounts
              ? {
                  unanswered: wsCounts.questions,
                  active: clientTab === "messages",
                  onOpen: () => setClientTab("messages"),
                }
              : undefined
          }
          onGoToCases={() => setMode("dashboard")}
          onOpenAccount={() => setAccountOpen(true)}
          onSignOut={() => void handleSignOut()}
        />
      ) : (
        <>
      {/* Sticky 58px frosted topbar */}
      <header className="lot-topbar">
        <button
          type="button"
          className="lot-menu-btn"
          aria-label="Toggle navigation"
          onClick={() => setSidebarOpen((p) => !p)}
        >
          <span />
          <span />
          <span />
        </button>

        <button
          type="button"
          onClick={() => {
            setMode(currentUser.role === "admin" ? "admin" : "dashboard");
            setSidebarOpen(false);
          }}
          className="lot-brand"
          title="Go to dashboard"
        >
          <BrandLockup size="md" />
        </button>

        {isAttorneyTheme && <span className="lot-role-tag pro">PRO</span>}
        {currentUser.role === "admin" && (
          <span className="lot-role-tag admin">ADMIN</span>
        )}

        <div className="ml-auto flex items-center gap-2.5">
          {queue.length > 1 && mode === "attorney" && (
            <div ref={matterMenuRef} className="relative hidden sm:block">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={matterMenuOpen}
                aria-label="Switch active matter"
                onClick={() => setMatterMenuOpen((v) => !v)}
                className="lot-matter-select inline-flex items-center gap-2 hover:border-[#00A8FF]"
              >
                <span className="max-w-[230px] truncate">
                  {queue.find((q) => q.matter.id === activeMatterId)?.matter.title ||
                    "Switch matter"}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[#93A6C7] transition-transform duration-200 ${
                    matterMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {matterMenuOpen && (
                <div
                  role="menu"
                  aria-label="Switch active matter"
                  className="ja-dropdown-in absolute right-0 z-50 mt-1.5 w-72 max-h-80 overflow-y-auto rounded-xl border border-sky-400/30 bg-[#061329] p-1.5 shadow-2xl"
                >
                  {queue.map((q) => {
                    const isCurrent = q.matter.id === activeMatterId;
                    return (
                      <button
                        key={q.matter.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMatterMenuOpen(false);
                          void openMatter(q.matter.id, returnMode);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-[#081C38] ${
                          isCurrent ? "font-semibold text-[#00A8FF]" : "text-slate-200"
                        }`}
                      >
                        <span className="truncate">{q.matter.title}</span>
                        {isCurrent && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#00A8FF]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {currentUser.role === "admin" && (
            <div
              role="group"
              aria-label="Admin workspace mode"
              className="inline-flex rounded-md border border-[rgba(130,170,255,0.22)] bg-[#061329] p-0.5"
            >
              <button
                type="button"
                onClick={() => {
                  setReturnMode("admin");
                  setMode("admin");
                }}
                className={`lot-mono inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10px] uppercase tracking-[0.08em] transition-colors ${
                  mode === "admin"
                    ? "bg-[#087CFF] text-white"
                    : "text-[#93A6C7] hover:text-white"
                }`}
              >
                <Shield className="h-3 w-3" />
                <span className="hidden sm:inline">Admin View</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setReturnMode("dashboard");
                  setMode("dashboard");
                }}
                className={`lot-mono rounded px-2.5 py-1 text-[10px] uppercase tracking-[0.08em] transition-colors ${
                  mode !== "admin"
                    ? "bg-[#C9A45C] text-[#02050B]"
                    : "text-[#93A6C7] hover:text-white"
                }`}
              >
                <span className="hidden sm:inline">My Workspace</span>
                <span className="sm:hidden">Cases</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            aria-label="Open account and site settings"
            title={currentUser.fullName}
            data-testid="account-portal-trigger"
            className="lot-user-chip"
          >
            <span className="hidden max-w-[140px] truncate text-[12.5px] md:inline">
              {currentUser.fullName}
            </span>
            <span className={`lot-avatar${isAttorneyTheme ? " gold" : ""}`}>
              {currentUser.avatarDataUrl ? (
                <img
                  src={currentUser.avatarDataUrl}
                  alt={currentUser.fullName}
                  className="h-full w-full object-cover"
                />
              ) : (
                getInitials(currentUser.fullName)
              )}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Drawer Backdrop */}
      {sidebarOpen && (
        <div
          className="lot-sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Icon-Rail Sidebar (auto-expands on hover, pinnable) */}
      <nav
        className={`lot-sidebar${sidebarOpen ? " open" : ""}${
          sidebarPinned ? " pinned" : ""
        }`}
        aria-label="Workspace navigation"
      >
        <button
          type="button"
          onClick={(e) => {
            togglePin();
            e.currentTarget.blur();
          }}
          aria-pressed={sidebarPinned}
          aria-label={sidebarPinned ? "Unpin sidebar" : "Pin sidebar"}
          title={sidebarPinned ? "Unpin sidebar (collapse to icons)" : "Pin sidebar open"}
          className={`lot-pin-btn${sidebarPinned ? " active" : ""}`}
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            {sidebarPinned ? (
              <PinOff className="h-3.5 w-3.5" />
            ) : (
              <Pin className="h-3.5 w-3.5" />
            )}
          </span>
          <span className="lot-pin-label whitespace-nowrap">
            {sidebarPinned ? "Unpin Sidebar" : "Pin Sidebar"}
          </span>
        </button>

        {renderSidebar()}
      </nav>
        </>
      )}

      {/* Main Content + Footer Column */}
      <div className="lot-content-col">
      <main className="lot-main flex-1">
        <div
          key={
            // Client tabs share state (open document, highlighted quote, chat),
            // so changing tab must not remount the workspace.
            isClient
              ? mode === "attorney"
                ? `case-${activeMatterId || "none"}`
                : mode
              : `${mode}-${adminTab}-${clientTab}-${attorneyTab}-${activeMatterId || "none"}`
          }
          className="lot-view-enter"
        >
        {shellError && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(255,107,107,0.4)] bg-[rgba(255,107,107,0.08)] px-4 py-2.5 text-[12.5px] text-[#FF6B6B]"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {shellError.message}
            </span>
            <button
              type="button"
              onClick={shellError.retry}
              className="lot-btn lot-btn-sm lot-btn-danger"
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
            activeTab={adminTab}
            onTabChange={setAdminTab}
            hideInlineTabs
            onStartNewCase={() => {
              setReturnMode("admin");
              setMode("intake");
            }}
            onOpenCase={(id) => void openMatter(id, "admin")}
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
              loadFailed={Boolean(shellError)}
              onStartNewCase={() => {
                setReturnMode("dashboard");
                setMode("intake");
              }}
              onOpenCase={(id) => openMatter(id, "dashboard")}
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
              onOpenCase={(id) => void openMatter(id, "dashboard")}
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
              <div className="lot-panel flex items-center justify-center p-16 text-[13.5px] text-[#93A6C7]">
                <Loader2 className="mr-2.5 h-4 w-4 animate-spin text-[#00A8FF]" />
                {isClient ? "Opening your case..." : "Loading source-linked matter workspace..."}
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
                    cases={queue.map((q) => ({
                      id: q.matter.id,
                      title: q.matter.title,
                    }))}
                    switchingCase={loadingWorkspace}
                    onSwitchCase={(id) => void openMatter(id, "dashboard")}
                    activeTab={clientTab}
                    onTabChange={setClientTab}
                    onWorkspaceUpdated={handleWorkspaceUpdated}
                    preferences={currentUser.preferences}
                    onUpdatePreferences={saveUserPreferences}
                  />
                ) : (
                  <AttorneyWorkspace
                    workspace={workspace}
                    userRole={currentUser.role}
                    currentUserId={currentUser.id}
                    isAdminOversight={isAdminOversight}
                    ownerLabel={ownerLabel}
                    activeTab={attorneyTab}
                    onTabChange={setAttorneyTab}
                    hideInlineTabs
                    onWorkspaceUpdated={handleWorkspaceUpdated}
                    onBackToDashboard={() => setMode(returnMode)}
                    defaultShowTextLayer={
                      currentUser.preferences?.defaultShowTextLayer ?? true
                    }
                    compactMode={currentUser.preferences?.compactMode ?? false}
                    preferences={currentUser.preferences}
                    onUpdatePreferences={saveUserPreferences}
                  />
                );
              })()
            ) : (
              <div className="lot-empty-card">
                <div className="big">No matter selected</div>
                <p>Start a new case to upload files and folders into a private workspace.</p>
                <button
                  type="button"
                  onClick={() => setMode("intake")}
                  className="lot-btn lot-btn-primary mt-5"
                >
                  Start New Case
                </button>
              </div>
            )}
          </div>
        )}
        </div>
      </main>

      <footer className="lot-footer">
        <span>
          {currentUser.role === "admin"
            ? "Internal operations console. Cross-account actions are recorded in the audit log."
            : isAttorneyTheme
            ? "Independent attorneys. Engagements under your own terms and conflicts process."
            : "Technology and legal-information tools, not legal advice."}
        </span>
        <span className="flex items-center gap-3">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          {currentUser.role !== "admin" && (
            <Link href="/#legal">Disclosures</Link>
          )}
          <Link href="/">lawoffice.tech</Link>
        </span>
      </footer>
      </div>

      {accountOpen &&
        (isClient ? (
          <ClientSettingsModal
            user={currentUser}
            connectionMessage={connectionMessage}
            onClose={() => {
              setAccountOpen(false);
              setConnectionMessage(undefined);
            }}
            onUserUpdated={setCurrentUser}
          />
        ) : (
          <AccountPortalModal
            open
            user={currentUser}
            onClose={() => setAccountOpen(false)}
            onUserUpdated={(updated) => setCurrentUser(updated)}
            onSignOut={handleSignOut}
          />
        ))}
    </div>
  );
}
