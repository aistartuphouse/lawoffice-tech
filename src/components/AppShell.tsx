"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, RefreshCw } from "lucide-react";
import { AdminToolsMenu } from "@/components/admin/AdminNavigation";
import { emptyCaseList, type UserCaseListState } from "@/components/admin/AdminUserCaseList";
import { EMPTY_DIRECTORY, type UserDirectoryState } from "@/components/admin/AdminUserDirectory";
import { AdminView } from "@/components/admin/AdminView";
import { DeskView } from "@/components/admin/DeskView";
import { CaseDetailsDialog } from "@/components/client/CaseDetailsDialog";
import { HireAttorneyDialog } from "@/components/client/HireAttorneyDialog";
import { dutyOf, isDeskStaff } from "@/lib/auth/duties";
import { getPlan, type PlanId } from "@/lib/billing/plans";
import type { DirectoryState } from "@/components/dashboard/AttorneyClientDirectory";
import { AttorneyDashboardView } from "@/components/dashboard/AttorneyDashboardView";
import { CaseDashboardView, EMPTY_CASE_SEARCH } from "@/components/dashboard/CaseDashboardView";
import { IntakeWizard } from "@/components/intake/IntakeWizard";
import { MessagesPanel, useCaseNotices, useInbox } from "@/components/messages/MessagesPanel";
import { SettingsDialog, type SettingsMessage } from "@/components/settings/SettingsDialog";
import { PortalLink } from "@/components/dashboard/RouteLink";
import { PortalHeader } from "@/components/shell/PortalHeader";
import { SteveWidget } from "@/components/steve/SteveWidget";
import { BalanceLoader } from "@/components/ui/Brand";
import { AttorneyWorkspace } from "@/components/workspace/AttorneyWorkspace";
import { ClientWorkspace } from "@/components/workspace/ClientWorkspace";
import { ADMIN_TOOLS, adminHref, parseAdminRoute, type AdminRoute } from "@/lib/admin/directory";
import type { SteveNotice } from "@/lib/assistant/guidance";
import { buildCaseAlerts, buildClientAlerts, buildShareAlerts, isNewAlert, withNotices, type CaseAlert } from "@/lib/attorney/alerts";
import {
  attorneyHref,
  buildClientDirectory,
  caseListRoute,
  parseAttorneyRoute,
  type AttorneyRoute,
} from "@/lib/attorney/practice";
import type { CaseCommand, NewCaseCommand } from "@/lib/client/case-command";
import { formatUpdated } from "@/lib/client/case-overview";
import { endSentence } from "@/lib/domain/sentence";
import type {
  MatterQueueItem,
  MatterWorkspace,
  UserAccount,
  UserPreferences,
} from "@/lib/domain/types";

interface AppShellProps {
  user: UserAccount;
}

/**
 * Everything behind sign-in. Every screen lives in the page address, so the
 * browser's back and forward buttons, reloads and copied links all work.
 */
export function AppShell({ user }: AppShellProps) {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<UserAccount>(user);
  const isClient = currentUser.role === "client";
  /** Support and billing staff help clients without opening cases. */
  const atDesk = isDeskStaff(currentUser);
  const isAttorneyTheme = currentUser.role === "attorney" || currentUser.role === "staff";

  const searchParams = useSearchParams();
  const adminRoute = currentUser.role === "admin" ? parseAdminRoute(searchParams) : null;
  const caseRoute = adminRoute ? null : parseAttorneyRoute(searchParams);
  const route = adminRoute ?? caseRoute!;
  const mode =
    route.view === "case"
      ? "case"
      : route.view === "new"
        ? "intake"
        : adminRoute
          ? "admin"
          : "dashboard";
  // Opens over whatever is on screen, and still has an address of its own.
  const settingsOpen = Boolean(searchParams.get("settings"));
  const openCaseId = mode === "case" && route.view === "case" ? route.matterId : undefined;

  const [queue, setQueue] = useState<MatterQueueItem[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [workspace, setWorkspace] = useState<MatterWorkspace | null>(null);
  const [failedCaseId, setFailedCaseId] = useState<string>();
  const [shellError, setShellError] = useState<{ message: string; retry: () => void } | null>(null);
  const [notice, setNotice] = useState<{ matterId?: string; text: string }>();

  const [userDirectory, setUserDirectory] = useState<UserDirectoryState>(EMPTY_DIRECTORY);
  const [userCaseList, setUserCaseList] = useState<UserCaseListState>();
  const [directory, setDirectory] = useState<DirectoryState>({ query: "", page: 1, scrollY: 0 });
  const [caseList, setCaseList] = useState(EMPTY_CASE_SEARCH);
  /** The list the open case was reached from. */
  const [caseFrom, setCaseFrom] = useState<string>();

  const [connectionMessage, setConnectionMessage] = useState<SettingsMessage>();

  const { inbox, failed: inboxFailed, reload: reloadInbox } = useInbox();
  const [messagesOpen, setMessagesOpen] = useState(false);
  // Looked up on the dashboard and each time Messages opens, not on every case.
  const waiting = useCaseNotices(isAttorneyTheme && !atDesk && (mode === "dashboard" || messagesOpen));
  const alerts = useMemo(() => {
    const shared = buildShareAlerts(inbox?.shareRequests ?? []);
    if (isClient) return [...shared, ...buildClientAlerts(queue)];
    return isAttorneyTheme ? withNotices([...shared, ...buildCaseAlerts(queue)], waiting.notices) : shared;
  }, [isClient, isAttorneyTheme, queue, inbox?.shareRequests, waiting.notices]);
  const alertsNote = waiting.failed
    ? "Reviews and red flags couldn't be loaded. Open a case to see them."
    : waiting.notChecked > 0
      ? `Reviews and red flags cover your 25 most recent cases. Open the other ${waiting.notChecked} to see theirs.`
      : undefined;
  const seenAlerts = currentUser.preferences?.seenAlerts;
  const newAlerts = alerts.filter((a) => isNewAlert(a, seenAlerts)).length;
  const [hiring, setHiring] = useState<PlanId | true | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [command, setCommand] = useState<CaseCommand | null>(null);
  /** What to show once the case it belongs to has loaded. */
  const pending = useRef<{ matterId: string; command: NewCaseCommand | "ask"; question?: string } | null>(null);
  const commandId = useRef(0);
  /** Everything still open on this person's cases, as Steve last heard it. */
  const [steveRequest, setSteveRequest] = useState<{ refId?: string; ask?: string } | null>(null);

  const saveUserPreferences = useCallback(async (patch: Partial<UserPreferences>) => {
    setCurrentUser((prev) => ({ ...prev, preferences: { ...(prev.preferences || {}), ...patch } }));
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: patch }),
      });
      const data = (await res.json().catch(() => ({}))) as { user?: UserAccount };
      if (res.ok && data.user) setCurrentUser(data.user);
      return res.ok;
    } catch {
      return false;
    }
  }, []);

  /* ---------- Moving between screens ---------- */

  /** Settings were opened from a screen here, so closing goes back to it. */
  const settingsPushed = useRef(false);
  const openSettings = useCallback(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("settings")) return;
    url.searchParams.set("settings", "1");
    settingsPushed.current = true;
    window.history.pushState(null, "", url);
  }, []);
  useEffect(() => {
    if (!settingsOpen) settingsPushed.current = false;
  }, [settingsOpen]);
  const closeSettings = useCallback(() => {
    setConnectionMessage(undefined);
    if (settingsPushed.current) {
      settingsPushed.current = false;
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("settings");
    window.history.replaceState(null, "", url);
  }, []);

  const go = useCallback((href: string) => {
    const from = window.location.pathname + window.location.search;
    const params = new URLSearchParams(window.location.search);
    const target = new URL(href, window.location.origin).searchParams;
    if (target.get("settings")) return openSettings();
    const isList = !["matter", "new"].some((k) => params.get(k));
    if (target.get("matter") && isList) setCaseFrom(from);
    setShellError(null);
    setNotice((n) => (n?.matterId && n.matterId === target.get("matter") ? n : undefined));
    if (href === from) return;
    window.history.pushState(null, "", href);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [openSettings]);
  const navigate = useCallback((next: AttorneyRoute) => go(attorneyHref(next)), [go]);
  const navigateAdmin = useCallback((next: AdminRoute) => go(adminHref(next)), [go]);
  const openMatter = (id: string) => navigate({ view: "case", matterId: id });

  /** Asks a case to show something, opening the case first if needed. */
  function runInCase(matterId: string, next: NewCaseCommand | "ask", question?: string) {
    if (workspace?.matter.id === matterId && openCaseId === matterId) {
      if (next === "ask") setSteveRequest({ refId: question });
      else setCommand({ ...next, id: ++commandId.current } as CaseCommand);
      return;
    }
    pending.current = { matterId, command: next, question };
    openMatter(matterId);
  }

  function openAlert({ matterId, opens, notice: found }: CaseAlert) {
    setMessagesOpen(false);
    if (found) followNotice(found);
    else if (opens === "questions") runInCase(matterId, "ask");
    else if (opens === "sharing") runInCase(matterId, { kind: "sharing" });
    else openMatter(matterId);
  }

  function followNotice(n: SteveNotice) {
    const { target, refId } = n.action;
    if (target === "messages") {
      if (n.matterId !== openCaseId) openMatter(n.matterId);
      setMessagesOpen(true);
    } else if (target === "question") runInCase(n.matterId, "ask", refId);
    else if (target === "review") runInCase(n.matterId, { kind: "review", refId });
    // A file picker can only follow a click directly, so another case opens on the request.
    else if (target === "upload" && n.matterId === openCaseId) {
      runInCase(n.matterId, { kind: "upload", refId });
    } else if (target === "case") openMatter(n.matterId);
    else runInCase(n.matterId, { kind: "timeline", refId });
  }

  /* ---------- Results of leaving the site and coming back ---------- */

  useEffect(() => {
    const url = new URL(window.location.href);
    const linked = url.searchParams.get("oauthLinked");
    const failed = url.searchParams.get("oauthError");
    const billing = url.searchParams.get("billing");
    // A plan chosen on the public pricing page.
    const plan = getPlan(url.searchParams.get("hire"));
    if (url.searchParams.has("hire")) {
      url.searchParams.delete("hire");
      window.history.replaceState(null, "", url);
      if (plan && user.role === "client") setHiring(plan.id);
    }
    if (!linked && !failed && !billing) return;
    for (const key of ["oauthLinked", "oauthError", "billing"]) url.searchParams.delete(key);
    // Anyone can write a link with a result in it, so never show its own words.
    if (billing) {
      setNotice({
        matterId: url.searchParams.get("matter") ?? undefined,
        text:
          billing === "success"
            ? "Thank you. Your plan appears in Account Settings once the payment is confirmed."
            : "The payment was not completed. You have not been charged.",
      });
    } else {
      url.search = "?settings=1";
      setConnectionMessage(
        !failed
          ? { tone: "good", text: "Your account is connected. You can sign in with it from now on." }
          : /already linked/i.test(failed)
            ? { tone: "bad", text: "That account is already connected to a different LawOffice.tech login." }
            : /cancelled/i.test(failed)
              ? { tone: "bad", text: "Connecting was cancelled. Nothing changed." }
              : { tone: "bad", text: "We couldn't connect that account. Please try again." }
      );
    }
    window.history.replaceState(null, "", url);
  }, []);

  /* ---------- Loading ---------- */

  const loadMatterWorkspace = useCallback(
    async (id: string, isCurrent: () => boolean = () => true): Promise<boolean> => {
      setShellError(null);
      try {
        const res = await fetch(`/api/matters/${id}`);
        if (res.status === 401) {
          router.push("/login");
          return false;
        }
        const data = await res.json().catch(() => ({}));
        if (!isCurrent()) return false;
        if (!res.ok) {
          console.error(`[AppShell] Failed loading matter ${id} (${res.status}):`, data);
          setShellError({
            message: "We couldn't open this case. Please try again.",
            retry: () => void loadMatterWorkspace(id),
          });
          return false;
        }
        if (data.workspace) {
          setWorkspace(data.workspace);
        }
        return Boolean(data.workspace);
      } catch (err) {
        if (!isCurrent()) return false;
        console.error(`[AppShell] Failed loading matter ${id}:`, err);
        setShellError({
          message: "We couldn't open this case. Please try again.",
          retry: () => void loadMatterWorkspace(id),
        });
        return false;
      }
    },
    [router]
  );

  const refreshQueue = useCallback(async () => {
    setLoadingQueue(true);
    setShellError(null);
    try {
      const res = await fetch("/api/matters");
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`status ${res.status}`);
      setQueue(data.matters || []);
    } catch (err) {
      console.error("[AppShell] Failed loading matters:", err);
      setShellError({
        message: "We couldn't load your cases. Please try again.",
        retry: () => void refreshQueue(),
      });
    } finally {
      setLoadingQueue(false);
    }
  }, [router]);

  useEffect(() => {
    if (!openCaseId) return;
    let current = true;
    setFailedCaseId(undefined);
    setCommand(null);
    void loadMatterWorkspace(openCaseId, () => current).then((loaded) => {
      if (!current) return;
      if (!loaded) setFailedCaseId(openCaseId);
      const next = pending.current;
      pending.current = null;
      if (!loaded || next?.matterId !== openCaseId) return;
      if (next.command === "ask") setSteveRequest({ refId: next.question });
      else setCommand({ ...next.command, id: ++commandId.current } as CaseCommand);
    });
    return () => {
      current = false;
    };
  }, [openCaseId, loadMatterWorkspace]);

  // Administrators reach people through the directory, which loads its own
  // pages. The list of every case is only fetched for the screens that show it.
  const needsQueue =
    (!adminRoute && !atDesk) ||
    (adminRoute?.view === "tool" && ["cases", "mine", "telemetry"].includes(adminRoute.tool));
  useEffect(() => {
    if (needsQueue) void refreshQueue();
  }, [needsQueue, refreshQueue]);

  const updateQueueQuietly = useCallback(async () => {
    try {
      const res = await fetch("/api/matters", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.matters)) setQueue(data.matters);
    } catch {
      // The list on screen stays; the next update tries again.
    }
  }, []);

  const anyQueueRunning = queue.some((q) => Boolean(q.analysisJob?.running));
  useEffect(() => {
    if (!anyQueueRunning || !needsQueue) return;
    const timer = setInterval(() => void updateQueueQuietly(), 4000);
    return () => clearInterval(timer);
  }, [anyQueueRunning, needsQueue, updateQueueQuietly]);

  // Work inside a case changes its name, status and people, so the lists are
  // brought up to date on the way out.
  useEffect(() => {
    if (!openCaseId || adminRoute) return;
    return () => void updateQueueQuietly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCaseId, updateQueueQuietly]);

  async function handleDeleteCase(matterId: string, fromItsPage = false) {
    setShellError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      if (fromItsPage) {
        go("/portal");
        setNotice({ text: "Case deleted." });
      }
      await refreshQueue();
      void reloadInbox();
    } catch (err) {
      console.error(`[AppShell] Delete matter ${matterId} failed:`, err);
      setShellError({
        message: "This case wasn't removed. Please try again.",
        retry: () => void handleDeleteCase(matterId, fromItsPage),
      });
    }
  }

  async function handleSignOut() {
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      window.location.assign("/login");
    } catch {
      setShellError({
        message: "You are still signed in. Please try again.",
        retry: () => void handleSignOut(),
      });
    }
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

  /* ---------- Header ---------- */

  const dashboardName = adminRoute
    ? "Admin Dashboard"
    : atDesk
      ? dutyOf(currentUser) === "billing"
        ? "Billing"
        : "Client Support"
      : isAttorneyTheme
      ? "Attorney Dashboard"
      : "Client Dashboard";
  const home = { href: "/portal", go: () => go("/portal") };
  const openCase = openCaseId && workspace?.matter.id === openCaseId ? workspace : null;

  const attorneyClients = useMemo(
    () => (isAttorneyTheme ? buildClientDirectory(queue) : undefined),
    [isAttorneyTheme, queue]
  );
  // Moving between screens doesn't load a new page, so the browser's title is kept up here.
  const screenName =
    mode === "case"
      ? (openCase?.matter.title ?? "Case")
      : mode === "intake"
        ? "Start New Case"
        : adminRoute?.view === "tool"
          ? (ADMIN_TOOLS.find((t) => t.id === adminRoute.tool)?.label ?? dashboardName)
          : adminRoute?.view === "user"
            ? "User Profile"
            : adminRoute || atDesk
              ? dashboardName
              : caseRoute?.view === "clients"
                ? "My Clients"
                : caseRoute?.view === "client"
                  ? (attorneyClients?.find((c) => c.id === caseRoute.clientId)?.fullName ?? "Client")
                  : "My Cases";
  useLayoutEffect(() => {
    const title = `${screenName} | lawoffice.tech`;
    const keep = () => {
      if (document.title !== title) document.title = title;
    };
    keep();
    // The page's own title can arrive after this screen does, and would replace it.
    const observer = new MutationObserver(keep);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [screenName]);

  const back = (() => {
    if (adminRoute) {
      const from = parseAdminRoute(new URL(caseFrom ?? "/portal?tool=cases", "http://x").searchParams);
      const to: AdminRoute =
        adminRoute.view === "case" && adminRoute.userId
          ? { view: "user", userId: adminRoute.userId }
          : from;
      const label =
        to.view === "user"
          ? "User's cases"
          : to.view === "tool"
            ? (ADMIN_TOOLS.find((t) => t.id === to.tool)?.label ?? "All Cases")
            : "Admin Dashboard";
      return { href: adminHref(to), label };
    }
    if (isClient) return { href: "/portal", label: "My Cases" };
    const from = caseFrom
      ? parseAttorneyRoute(new URL(caseFrom, "http://x").searchParams)
      : undefined;
    const to = caseListRoute(
      queue.find((q) => q.matter.id === openCaseId),
      from
    );
    return {
      href: attorneyHref(to),
      label: to.view === "client" ? "Client's cases" : "My Cases",
    };
  })();
  const goBack = () => go(back.href);
  const backLink = (
    <PortalLink href={back.href} onFollow={goBack} className="sh-back">
      <ArrowLeft aria-hidden="true" />
      {back.label}
    </PortalLink>
  );

  const newCaseHref = adminRoute
    ? adminHref({ view: "new", userId: adminRoute.view === "user" ? adminRoute.userId : undefined })
    : attorneyHref({
        view: "new",
        clientId: isAttorneyTheme && caseRoute?.view === "client" ? caseRoute.clientId : undefined,
      });
  const theme =
    adminRoute && mode !== "case"
      ? "lot-theme-admin"
      : isAttorneyTheme
        ? "lot-theme-attorney"
        : "lot-theme-client";
  const prefs = currentUser.preferences;

  function renderCase() {
    if (openCase) {
      return isClient ? (
        <ClientWorkspace
          workspace={openCase}
          back={backLink}
          currentUserId={currentUser.id}
          onWorkspaceUpdated={handleWorkspaceUpdated}
          command={command}
          onAskSteve={(refId, ask) => setSteveRequest({ refId, ask })}
          preferences={prefs}
          onUpdatePreferences={saveUserPreferences}
        />
      ) : (
        <AttorneyWorkspace
          workspace={openCase}
          back={backLink}
          userRole={currentUser.role}
          currentUserId={currentUser.id}
          onWorkspaceUpdated={handleWorkspaceUpdated}
          command={command}
          onAskSteve={(refId, ask) => setSteveRequest({ refId, ask })}
          onSharingChanged={() => void reloadInbox()}
          preferences={prefs}
          onUpdatePreferences={saveUserPreferences}
          onDelete={
            currentUser.role === "admin" || openCase.matter.ownerUserId === currentUser.id
              ? () => handleDeleteCase(openCase.matter.id, true)
              : undefined
          }
        />
      );
    }
    if (failedCaseId === openCaseId) {
      return (
        <div className="at-state" role="alert">
          <h1>Case unavailable</h1>
          <p>This case may have been removed, or you may not have access to it.</p>
          <button type="button" onClick={goBack} className="lot-btn lot-btn-primary at-btn">
            Back to {back.label}
          </button>
        </div>
      );
    }
    return (
      <div className="at-state sh-opening" role="status">
        <BalanceLoader size={52} />
        <p>Opening the case…</p>
      </div>
    );
  }

  return (
    <div
      className={`lot-scope lot-shell cp-shell at-shell sh-shell ${theme}${
        prefs?.compactMode ? " lot-compact" : ""
      }${prefs?.reducedMotion ? " lot-reduced-motion" : ""} lot-look-${prefs?.theme ?? "midnight"}`}
    >
      <a href="#main" className="sh-skip">
        Skip to content
      </a>
      <PortalHeader
        user={currentUser}
        dashboardName={dashboardName}
        home={home}
        openCase={
          mode === "case"
            ? {
                title: openCase?.matter.title ?? "Case",
                updated: openCase && isClient ? formatUpdated(openCase.matter.updatedAt) : undefined,
                onRename: openCase ? () => setRenaming(true) : undefined,
              }
            : undefined
        }
        unread={(inbox?.unread ?? 0) + newAlerts}
        onOpenMessages={() => setMessagesOpen(true)}
        newCase={
          mode === "case" || mode === "intake" || atDesk
            ? undefined
            : { href: newCaseHref, go: () => go(newCaseHref) }
        }
        extra={
          adminRoute && mode !== "case" ? (
            <AdminToolsMenu
              current={adminRoute}
              isOwner={Boolean(currentUser.isSuperAdmin)}
              onNavigate={navigateAdmin} />
          ) : undefined
        }
        onOpenAccount={openSettings}
        onSignOut={() => void handleSignOut()}
      />

      <main id="main" tabIndex={-1} className="sh-main">
        {shellError && failedCaseId !== openCaseId && (
          <div role="alert" className="cp-notice bad">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>{shellError.message}</span>
            <button type="button" onClick={shellError.retry}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Try again
            </button>
          </div>
        )}
        {notice && (!notice.matterId || notice.matterId === openCaseId) && (
          <div role="status" className="at-notice">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(undefined)} className="at-link">
              Dismiss
            </button>
          </div>
        )}

        <div
          key={
            mode === "case"
              ? `case-${openCaseId}`
              : mode === "admin"
                ? adminHref(adminRoute!)
                : caseRoute?.view === "client" && mode === "dashboard"
                  ? `client-${caseRoute.clientId}`
                  : `${mode}-${route.view}`
          }
          className="lot-view-enter"
        >
          {mode === "case" && renderCase()}

          {mode === "admin" && adminRoute && (
            <AdminView
              currentUser={currentUser}
              route={adminRoute}
              queue={queue}
              loadingQueue={loadingQueue}
              directory={userDirectory}
              onDirectoryChange={setUserDirectory}
              caseList={
                adminRoute.view === "user" && userCaseList?.userId !== adminRoute.userId
                  ? emptyCaseList(adminRoute.userId)
                  : (userCaseList ?? emptyCaseList(""))
              }
              onCaseListChange={setUserCaseList}
              onNavigate={navigateAdmin}
              onDeleteCase={handleDeleteCase}
            />
          )}

          {mode === "dashboard" &&
            (isClient ? (
              <CaseDashboardView
                user={currentUser}
                queue={queue}
                loading={loadingQueue}
                loadFailed={Boolean(shellError)}
                onNavigate={navigate}
                onDeleteCase={handleDeleteCase}
                onUpdatePreferences={saveUserPreferences}
              />
            ) : atDesk ? (
              <DeskView user={currentUser} />
            ) : (
              <AttorneyDashboardView
                user={currentUser}
                route={caseRoute!}
                queue={queue}
                loading={loadingQueue}
                loadFailed={Boolean(shellError)}
                search={caseList}
                onSearch={setCaseList}
                directory={directory}
                onDirectoryChange={setDirectory}
                onNavigate={navigate}
                onDeleteCase={handleDeleteCase}
                onSharingChanged={() => void refreshQueue()}
                onUpdatePreferences={saveUserPreferences}
              />
            ))}

          {mode === "intake" && route.view === "new" && (
            <IntakeWizard
              user={currentUser}
              clients={attorneyClients}
              initialClientId={isAttorneyTheme && caseRoute?.view === "new" ? caseRoute.clientId : undefined}
              initialParticipantId={adminRoute?.view === "new" ? adminRoute.userId : undefined}
              onBackToDashboard={() => {
                if (adminRoute?.view === "new" && adminRoute.userId) {
                  navigateAdmin({ view: "user", userId: adminRoute.userId });
                } else if (caseRoute?.view === "new" && caseRoute.clientId) {
                  navigate({ view: "client", clientId: caseRoute.clientId });
                } else go("/portal");
              }}
              onOpenAttorneyReview={async (newId, created) => {
                if (adminRoute) {
                  const names = created.participants.map((p) => p.fullName);
                  const startedFrom = adminRoute.view === "new" ? adminRoute.userId : undefined;
                  const stillOnCase =
                    startedFrom === currentUser.id ||
                    created.participants.some((p) => p.id === startedFrom);
                  setCaseFrom(undefined);
                  navigateAdmin({
                    view: "case",
                    matterId: newId,
                    userId: stillOnCase ? startedFrom : undefined,
                  });
                  setNotice({
                    matterId: newId,
                    text:
                      names.length === 0
                        ? "Case created. Only you can open it until you add people to it."
                        : `Case created. ${new Intl.ListFormat("en").format(names)} can open it now.`,
                  });
                  return;
                }
                await refreshQueue();
                setCaseFrom(undefined);
                openMatter(newId);
                if (isAttorneyTheme) {
                  setNotice({
                    matterId: newId,
                    text: created.linkedClient
                      ? `Case created and added to ${created.linkedClient.fullName}'s cases.`
                      : `Case created for ${endSentence(created.clientName)} It has no client account yet. An alert in Messages will remind you to share it with them.`,
                  });
                }
              }}
            />
          )}
        </div>
      </main>

      {!atDesk && <SteveWidget
        role={currentUser.role}
        openCase={
          openCase
            ? {
                id: openCase.matter.id,
                title: openCase.matter.title,
                updatedAt: `${openCase.matter.updatedAt}|${openCase.workItems?.map((w) => w.status).join()}|${openCase.deadlines?.filter((d) => d.completed).length ?? 0}`,
              }
            : undefined
        }
        request={steveRequest}
        signIn={`${user.id}|${user.lastLoginAt ?? user.createdAt}`}
        quiet={settingsOpen || mode === "intake"}
        reserved={prefs?.steveQuiet}
        reviewing={Boolean(openCase?.analysisJob?.running)}
        onNotice={followNotice}
        onInspectAnchor={(anchor) => openCaseId && runInCase(openCaseId, { kind: "evidence", anchor })}
        onOpenFile={(docId) => openCaseId && runInCase(openCaseId, { kind: "document", docId })}
        onUpload={(refId) => openCaseId && runInCase(openCaseId, { kind: "upload", refId })}
        onOpenPart={(part) => {
          if (part === "details") setRenaming(true);
          else if (openCaseId) runInCase(openCaseId, part);
        }}
        onHireAttorney={isClient ? () => setHiring(true) : undefined}
        onOpenMessages={() => setMessagesOpen(true)}
        onFollowLink={go}
        onWorkspaceUpdated={handleWorkspaceUpdated}
      />}

      {settingsOpen && (
        <SettingsDialog
          user={currentUser}
          connectionMessage={connectionMessage}
          onClose={closeSettings}
          onUserUpdated={setCurrentUser}
          onUpdatePreferences={saveUserPreferences}
        />
      )}
      {messagesOpen && (
        <MessagesPanel
          user={currentUser}
          alerts={alerts}
          seenAlerts={seenAlerts}
          alertsNote={alertsNote}
          onAlertsSeen={() => {
            // Only what is still true is remembered, so the list never grows old.
            if (newAlerts > 0) void saveUserPreferences({ seenAlerts: alerts.map((a) => a.id) });
          }}
          onOpenCase={(matterId) => {
            setMessagesOpen(false);
            openMatter(matterId);
          }}
          onOpenAlert={openAlert}
          inbox={inbox}
          inboxFailed={inboxFailed}
          onInboxChanged={reloadInbox}
          openCase={
            openCase
              ? {
                  id: openCase.matter.id,
                  title: openCase.matter.title,
                  files: openCase.documents.map((d) => ({ id: d.id, name: d.filename })),
                }
              : undefined
          }
          onOpenFile={(matterId, docId) => {
            setMessagesOpen(false);
            runInCase(matterId, { kind: "document", docId });
          }}
          onClose={() => setMessagesOpen(false)}
        />
      )}
      {hiring && (
        <HireAttorneyDialog
          matterId={openCaseId}
          initialPlan={hiring === true ? undefined : hiring}
          onClose={() => setHiring(null)}
        />
      )}
      {renaming && openCase && (
        <CaseDetailsDialog
          matter={openCase.matter}
          counsel={!isClient}
          onSaved={handleWorkspaceUpdated}
          onClose={() => setRenaming(false)}
        />
      )}
    </div>
  );
}
