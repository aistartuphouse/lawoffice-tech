"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MonitorSmartphone,
  Settings,
  Trash2,
  Unlink,
  User,
  X,
} from "lucide-react";
import type {
  AttorneyWorkspaceTab,
  CalendarDateScope,
  CalendarDensityMode,
  CalendarViewMode,
  ChatDefaultState,
  LinkedOAuthAccount,
  OAuthProviderId,
  OAuthProviderPublicInfo,
  UserAccount,
  UserPreferences,
} from "@/lib/domain/types";
import { ATTORNEY_TAB_OPTIONS } from "@/lib/auth/preferences";
import { OAuthProviderIcon } from "@/components/auth/OAuthProviderIcon";

interface AccountPortalModalProps {
  open: boolean;
  user: UserAccount;
  onClose: () => void;
  onUserUpdated: (next: UserAccount) => void;
  onSignOut: () => Promise<void>;
}

/** Resize/compress chosen avatar image onto a small square canvas so SQLite storage stays lightweight. */
function resizeAvatarToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const size = 160;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");

        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read selected image file."));
    };
    img.src = objectUrl;
  });
}

function prefsFromUser(user: UserAccount): Required<UserPreferences> {
  const p = user.preferences || {};
  return {
    defaultShowTextLayer: p.defaultShowTextLayer ?? true,
    compactMode: p.compactMode ?? false,
    sidebarPinned: p.sidebarPinned ?? false,
    reducedMotion: p.reducedMotion ?? false,
    defaultAttorneyTab: p.defaultAttorneyTab ?? "packet",
    defaultTimelineOrder: p.defaultTimelineOrder ?? "asc",
    defaultShowUndatedInTimeline: p.defaultShowUndatedInTimeline ?? false,
    defaultChatState: p.defaultChatState ?? "closed",
    defaultDraftVisibility: p.defaultDraftVisibility ?? "shared",
    calendarView: p.calendarView ?? "month",
    calendarWeekStartsOn: p.calendarWeekStartsOn ?? 0,
    calendarDensity: p.calendarDensity ?? "detailed",
    calendarScope: p.calendarScope ?? "all",
    calendarShowCompleted: p.calendarShowCompleted ?? true,
    calendarShowWeekends: p.calendarShowWeekends ?? true,
  };
}

export function AccountPortalModal({
  open,
  user,
  onClose,
  onUserUpdated,
  onSignOut,
}: AccountPortalModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingPrefCountRef = useRef(0);

  const [fullName, setFullName] = useState(user.fullName);
  const [organization, setOrganization] = useState(user.organization || "");
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(
    user.avatarDataUrl || null
  );
  const [prefs, setPrefs] = useState<Required<UserPreferences>>(() =>
    prefsFromUser(user)
  );
  const [prefSaveState, setPrefSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [prefErrorMsg, setPrefErrorMsg] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const [revokingSessions, setRevokingSessions] = useState(false);
  const [sessionMsg, setSessionMsg] = useState<string | null>(null);

  const [oauthProviders, setOauthProviders] = useState<OAuthProviderPublicInfo[]>([]);
  const [linkedOAuth, setLinkedOAuth] = useState<LinkedOAuthAccount[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [unlinkingProvider, setUnlinkingProvider] = useState<OAuthProviderId | null>(null);

  const isStaffRole =
    user.role === "attorney" || user.role === "staff" || user.role === "admin";

  const isProfileDirty = useMemo(() => {
    return (
      fullName !== user.fullName ||
      organization !== (user.organization || "") ||
      (avatarDataUrl ?? null) !== (user.avatarDataUrl ?? null) ||
      currentPassword.length > 0 ||
      newPassword.length > 0 ||
      confirmPassword.length > 0
    );
  }, [
    fullName,
    organization,
    avatarDataUrl,
    currentPassword,
    newPassword,
    confirmPassword,
    user.fullName,
    user.organization,
    user.avatarDataUrl,
  ]);

  useEffect(() => {
    if (!isProfileDirty && confirmDiscardOpen) {
      setConfirmDiscardOpen(false);
    }
  }, [isProfileDirty, confirmDiscardOpen]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingLinks(true);
    fetch("/api/auth/oauth/links")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            providers?: OAuthProviderPublicInfo[];
            linked?: LinkedOAuthAccount[];
          } | null
        ) => {
          if (!active || !data) return;
          setOauthProviders(data.providers || []);
          setLinkedOAuth(data.linked || []);
        }
      )
      .catch(() => {
        // ignore background fetch errors
      })
      .finally(() => {
        if (active) setLoadingLinks(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  function requestClose() {
    if (isProfileDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (isProfileDirty) {
          setConfirmDiscardOpen(true);
        } else {
          onClose();
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, isProfileDirty, onClose]);

  if (!open) return null;

  function updatePreference<K extends keyof UserPreferences>(
    key: K,
    value: UserPreferences[K]
  ) {
    const patch = { [key]: value } as Partial<UserPreferences>;
    setPrefs((prev) => ({ ...prev, ...patch }));
    setPrefErrorMsg(null);
    setPrefSaveState("saving");
    pendingPrefCountRef.current += 1;

    // Mirror sidebar pin locally for immediate hydration
    if (key === "sidebarPinned") {
      try {
        localStorage.setItem("lot-sidebar-pinned", value ? "1" : "0");
      } catch {
        // ignore storage errors
      }
    }

    saveChainRef.current = saveChainRef.current
      .then(async () => {
        const res = await fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preferences: patch }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          user?: UserAccount;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Could not save preference.");
        }
        if (data.user) {
          onUserUpdated(data.user);
        }
      })
      .then(() => {
        pendingPrefCountRef.current = Math.max(0, pendingPrefCountRef.current - 1);
        if (pendingPrefCountRef.current === 0) {
          setPrefSaveState("saved");
        }
      })
      .catch((err) => {
        pendingPrefCountRef.current = Math.max(0, pendingPrefCountRef.current - 1);
        setPrefSaveState("error");
        setPrefErrorMsg(
          err instanceof Error ? err.message : "Could not save preference."
        );
      });
  }

  async function handleUnlinkProvider(provider: OAuthProviderId) {
    setErrorMsg(null);
    setSavedMsg(null);
    setUnlinkingProvider(provider);
    try {
      const res = await fetch("/api/auth/oauth/links", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const data = (await res.json()) as {
        linked?: LinkedOAuthAccount[];
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || "Could not unlink provider.");
        return;
      }
      setLinkedOAuth(data.linked || []);
      setSavedMsg(`Disconnected ${provider} from your account.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to unlink provider.");
    } finally {
      setUnlinkingProvider(null);
    }
  }

  async function handleAvatarPicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await resizeAvatarToDataUrl(file);
      setAvatarDataUrl(dataUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not process profile photo."
      );
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleSaveProfileAndPassword(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSavedMsg(null);

    if (newPassword && newPassword !== confirmPassword) {
      setErrorMsg("New password and confirmation do not match.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          organization: organization.trim() || null,
          avatarDataUrl: avatarDataUrl ?? null,
          ...(newPassword
            ? { currentPassword, newPassword }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not update settings.");
        return;
      }
      if (data.user) onUserUpdated(data.user);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setConfirmDiscardOpen(false);
      setSavedMsg("Profile & security changes saved.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRevokeOtherSessions() {
    setErrorMsg(null);
    setSessionMsg(null);
    setRevokingSessions(true);
    try {
      const res = await fetch("/api/auth/sessions/revoke-others", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        revokedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || "Could not sign out other sessions.");
        return;
      }
      const count = data.revokedCount ?? 0;
      setSessionMsg(
        count > 0
          ? `Signed out ${count} other active session${count === 1 ? "" : "s"}.`
          : "No other active sessions found."
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not sign out other sessions."
      );
    } finally {
      setRevokingSessions(false);
    }
  }

  return (
    <div
      className="lot-modal-wrap z-50"
      role="dialog"
      aria-modal="true"
      aria-label="Account & Workspace Settings"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          requestClose();
        }
      }}
    >
      <div className="ja-modal-in lot-modal max-h-[90vh] max-w-lg overflow-y-auto p-6 text-[#F2F6FF]">
        <div className="flex items-center justify-between border-b border-[rgba(130,170,255,0.14)] pb-3.5">
          <div className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-[#00A8FF]" />
            <div>
              <h2 className="lot-display text-[22px] font-bold uppercase leading-none tracking-[0.03em] text-white">
                Account &amp; Site Settings
              </h2>
              <p className="lot-mono mt-1 text-[10.5px] uppercase tracking-[0.08em] text-[#5F7398]">
                {user.email} · {user.role}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-[#93A6C7] hover:bg-[#081C38] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSaveProfileAndPassword} className="mt-4 space-y-5">
          {/* Custom Profile Picture */}
          <div className="flex items-center gap-4 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            {avatarDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarDataUrl}
                alt={fullName}
                className="h-16 w-16 rounded-full border-2 border-[#00A8FF] object-cover"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-sky-400/35 bg-[#081C38] text-lg font-bold text-[#00A8FF]">
                {fullName
                  .split(/\s+/)
                  .map((p) => p[0] || "")
                  .join("")
                  .slice(0, 2)
                  .toUpperCase() || <User className="h-6 w-6" />}
              </div>
            )}
            <div className="flex-1 space-y-1.5">
              <p className="text-xs font-semibold text-white">
                Custom Profile Picture
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarPicked}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#081C38] px-3 py-1.5 text-xs font-medium text-[#00A8FF] hover:border-[#00A8FF]"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Upload Photo
                </button>
                {avatarDataUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarDataUrl(null)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-950/30 px-2.5 py-1.5 text-xs text-rose-200 hover:bg-rose-900/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Profile Info */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-[#93A6C7]">
                Full Name
              </label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3 py-2 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#93A6C7]">
                Company / Law Firm
              </label>
              <input
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3 py-2 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
              />
            </div>
          </div>

          {/* Auto-Saving Site & Reader Preferences */}
          <div className="space-y-2.5 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
                Site &amp; Reader Preferences
              </p>
              <span className="font-mono-code text-[10px] text-[#93A6C7]" aria-live="polite">
                {prefSaveState === "saving" ? (
                  <span className="inline-flex items-center gap-1 text-[#00A8FF]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Saving...
                  </span>
                ) : prefSaveState === "saved" ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Synced to account
                  </span>
                ) : prefSaveState === "error" ? (
                  <span className="text-rose-300">Sync failed</span>
                ) : (
                  "Auto-saves across devices"
                )}
              </span>
            </div>

            {prefErrorMsg && (
              <p className="rounded border border-rose-500/35 bg-rose-950/40 px-2.5 py-1 text-[11px] text-rose-200">
                {prefErrorMsg}
              </p>
            )}

            <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
              <span>Show side-by-side Text Layer automatically when opening PDFs</span>
              <input
                type="checkbox"
                checked={prefs.defaultShowTextLayer}
                onChange={(e) =>
                  updatePreference("defaultShowTextLayer", e.target.checked)
                }
                className="h-4 w-4 accent-[#087CFF]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
              <span>Compact review density (fit more cards &amp; rows on screen)</span>
              <input
                type="checkbox"
                checked={prefs.compactMode}
                onChange={(e) => updatePreference("compactMode", e.target.checked)}
                className="h-4 w-4 accent-[#087CFF]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
              <span>Pin navigation sidebar open by default</span>
              <input
                type="checkbox"
                checked={prefs.sidebarPinned}
                onChange={(e) =>
                  updatePreference("sidebarPinned", e.target.checked)
                }
                className="h-4 w-4 accent-[#087CFF]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
              <span>Reduce motion &amp; UI animations</span>
              <input
                type="checkbox"
                checked={prefs.reducedMotion}
                onChange={(e) =>
                  updatePreference("reducedMotion", e.target.checked)
                }
                className="h-4 w-4 accent-[#087CFF]"
              />
            </label>
          </div>

          {/* Workspace & Matter Defaults (Auto-saved) */}
          <div className="space-y-3 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            <p className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
              Workspace &amp; Matter Defaults
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pref-landing-tab"
                  className="block text-[11px] font-medium text-[#93A6C7]"
                >
                  Default Matter Tab
                </label>
                <select
                  id="pref-landing-tab"
                  value={prefs.defaultAttorneyTab}
                  onChange={(e) =>
                    updatePreference(
                      "defaultAttorneyTab",
                      e.target.value as AttorneyWorkspaceTab
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  {ATTORNEY_TAB_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pref-timeline-order"
                  className="block text-[11px] font-medium text-[#93A6C7]"
                >
                  Timeline Default Order
                </label>
                <select
                  id="pref-timeline-order"
                  value={prefs.defaultTimelineOrder}
                  onChange={(e) =>
                    updatePreference(
                      "defaultTimelineOrder",
                      e.target.value as "asc" | "desc"
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  <option value="asc">Oldest First</option>
                  <option value="desc">Newest First</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pref-chat-state"
                  className="block text-[11px] font-medium text-[#93A6C7]"
                >
                  Case Assistant Chat Default
                </label>
                <select
                  id="pref-chat-state"
                  value={prefs.defaultChatState}
                  onChange={(e) =>
                    updatePreference(
                      "defaultChatState",
                      e.target.value as ChatDefaultState
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  <option value="closed">Collapsed Bubble</option>
                  <option value="compact">Open (Compact Window)</option>
                  <option value="expanded">Open (Expanded Window)</option>
                </select>
              </div>

              {isStaffRole && (
                <div>
                  <label
                    htmlFor="pref-draft-visibility"
                    className="block text-[11px] font-medium text-[#93A6C7]"
                  >
                    Default New Draft Visibility
                  </label>
                  <select
                    id="pref-draft-visibility"
                    value={prefs.defaultDraftVisibility}
                    onChange={(e) =>
                      updatePreference(
                        "defaultDraftVisibility",
                        e.target.value as "shared" | "attorney_only"
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                  >
                    <option value="shared">Shared with client</option>
                    <option value="attorney_only">Attorney only</option>
                  </select>
                </div>
              )}
            </div>

            <label className="flex items-center justify-between gap-3 pt-1 text-xs text-slate-200">
              <span>Show undated terms &amp; background details on Timeline by default</span>
              <input
                type="checkbox"
                checked={prefs.defaultShowUndatedInTimeline}
                onChange={(e) =>
                  updatePreference("defaultShowUndatedInTimeline", e.target.checked)
                }
                className="h-4 w-4 accent-[#087CFF]"
              />
            </label>
          </div>

          {/* Calendar Defaults (Auto-saved & synced across devices) */}
          <div className="space-y-3 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            <p className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
              Calendar Defaults
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pref-cal-view"
                  className="block text-[11px] font-medium text-[#93A6C7]"
                >
                  Default View
                </label>
                <select
                  id="pref-cal-view"
                  value={prefs.calendarView}
                  onChange={(e) =>
                    updatePreference("calendarView", e.target.value as CalendarViewMode)
                  }
                  className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  <option value="month">Month</option>
                  <option value="week">Week</option>
                  <option value="agenda">Agenda</option>
                  <option value="year">Year</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pref-cal-scope"
                  className="block text-[11px] font-medium text-[#93A6C7]"
                >
                  Default Scope
                </label>
                <select
                  id="pref-cal-scope"
                  value={prefs.calendarScope}
                  onChange={(e) =>
                    updatePreference(
                      "calendarScope",
                      e.target.value as CalendarDateScope
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  <option value="all">All Case Dates</option>
                  <option value="deadlines_only">Deadlines Only</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pref-cal-week-start"
                  className="block text-[11px] font-medium text-[#93A6C7]"
                >
                  Week Starts On
                </label>
                <select
                  id="pref-cal-week-start"
                  value={String(prefs.calendarWeekStartsOn)}
                  onChange={(e) =>
                    updatePreference(
                      "calendarWeekStartsOn",
                      Number(e.target.value) === 1 ? 1 : 0
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  <option value="0">Sunday</option>
                  <option value="1">Monday</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pref-cal-density"
                  className="block text-[11px] font-medium text-[#93A6C7]"
                >
                  Cell Density
                </label>
                <select
                  id="pref-cal-density"
                  value={prefs.calendarDensity}
                  onChange={(e) =>
                    updatePreference(
                      "calendarDensity",
                      e.target.value as CalendarDensityMode
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
                >
                  <option value="detailed">Detailed</option>
                  <option value="compact">Compact</option>
                </select>
              </div>
            </div>

            <div className="grid gap-2 pt-1 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200">
                <span>Show completed items</span>
                <input
                  type="checkbox"
                  checked={prefs.calendarShowCompleted}
                  onChange={(e) =>
                    updatePreference("calendarShowCompleted", e.target.checked)
                  }
                  className="h-4 w-4 accent-[#087CFF]"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200">
                <span>Shade weekends</span>
                <input
                  type="checkbox"
                  checked={prefs.calendarShowWeekends}
                  onChange={(e) =>
                    updatePreference("calendarShowWeekends", e.target.checked)
                  }
                  className="h-4 w-4 accent-[#087CFF]"
                />
              </label>
            </div>
          </div>

          {/* Connected Social / Media Sign-In Providers */}
          <div className="space-y-2.5 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
                <Link2 className="h-3.5 w-3.5" />
                Connected Sign-In Providers
              </p>
              {loadingLinks && (
                <span className="font-mono-code text-[10px] text-[#5F7398]">
                  Loading...
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#93A6C7]">
              Link external accounts at any time to sign in without typing a password.
            </p>
            <div className="space-y-2">
              {oauthProviders.map((provider) => {
                const match = linkedOAuth.find((l) => l.provider === provider.id);
                return (
                  <div
                    key={provider.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-sky-400/15 bg-[#061329]/80 px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <OAuthProviderIcon
                        provider={provider.id}
                        className="h-4 w-4 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white">
                          {provider.name}
                        </p>
                        {match ? (
                          <p className="truncate font-mono-code text-[10px] text-emerald-300">
                            Connected{match.providerEmail ? ` · ${match.providerEmail}` : ""}
                          </p>
                        ) : (
                          <p className="font-mono-code text-[10px] text-[#5F7398]">
                            {provider.configured
                              ? "Not connected"
                              : provider.mockAvailable
                              ? "Dev Mock ready"
                              : "Skeleton (env vars unset)"}
                          </p>
                        )}
                      </div>
                    </div>

                    {match ? (
                      <button
                        type="button"
                        disabled={unlinkingProvider === provider.id}
                        onClick={() => handleUnlinkProvider(provider.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-400/30 bg-rose-950/30 px-2.5 py-1 text-[11px] text-rose-200 hover:bg-rose-900/45 disabled:opacity-50"
                      >
                        <Unlink className="h-3 w-3" />
                        {unlinkingProvider === provider.id ? "Removing..." : "Unlink"}
                      </button>
                    ) : provider.enabled ? (
                      <button
                        type="button"
                        onClick={() => {
                          window.location.assign(
                            `/api/auth/oauth/${provider.id}?intent=link&next=${encodeURIComponent(
                              window.location.pathname || "/portal"
                            )}`
                          );
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-sky-400/30 bg-[#081C38] px-2.5 py-1 text-[11px] font-medium text-[#00A8FF] hover:border-[#00A8FF]"
                      >
                        <Link2 className="h-3 w-3" />
                        Link
                      </button>
                    ) : (
                      <span className="font-mono-code text-[10px] uppercase text-[#5F7398]">
                        Unconfigured
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Password Security & Active Sessions */}
          <div className="space-y-3 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            <p className="flex items-center gap-1.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#93A6C7]">
              <KeyRound className="h-3.5 w-3.5 text-[#00A8FF]" />
              {user.hasPassword === false
                ? "Set Workspace Password (Optional)"
                : "Change Password (Optional)"}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {user.hasPassword !== false && (
                <div className="relative sm:col-span-2">
                  <input
                    type={showCurrentPassword ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    aria-label="Current password"
                    className="w-full rounded-lg border border-sky-400/20 bg-[#061329] py-1.5 pl-3 pr-9 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((v) => !v)}
                    aria-label={
                      showCurrentPassword
                        ? "Hide current password"
                        : "Show current password"
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#93A6C7] hover:text-white"
                  >
                    {showCurrentPassword ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              )}

              <div className="relative">
                <input
                  type={showNewPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (8+ chars)"
                  aria-label="New password"
                  className="w-full rounded-lg border border-sky-400/20 bg-[#061329] py-1.5 pl-3 pr-9 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label={
                    showNewPassword ? "Hide new password" : "Show new password"
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#93A6C7] hover:text-white"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <div className="relative">
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  aria-label="Confirm new password"
                  className="w-full rounded-lg border border-sky-400/20 bg-[#061329] py-1.5 pl-3 pr-9 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={
                    showConfirmPassword
                      ? "Hide confirm password"
                      : "Show confirm password"
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#93A6C7] hover:text-white"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {newPassword && confirmPassword && newPassword !== confirmPassword && (
              <p className="text-[11px] text-rose-300">
                Passwords do not match.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/10 pt-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-[#93A6C7]">
                <MonitorSmartphone className="h-3.5 w-3.5 text-[#00A8FF]" />
                <span>
                  Last signed in:{" "}
                  <strong className="text-slate-200">
                    {user.lastLoginAt
                      ? new Date(user.lastLoginAt).toLocaleString()
                      : "Current session"}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                disabled={revokingSessions}
                onClick={handleRevokeOtherSessions}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 bg-[#081C38] px-2.5 py-1 text-[11px] font-medium text-[#93A6C7] hover:border-[#00A8FF] hover:text-white disabled:opacity-50"
              >
                {revokingSessions ? "Signing out..." : "Sign out other sessions"}
              </button>
            </div>
            {sessionMsg && (
              <p className="flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-1.5 text-[11px] text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {sessionMsg}
              </p>
            )}
          </div>

          {confirmDiscardOpen && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-100">
              <span>You have unsaved profile or password edits.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscardOpen(false)}
                  className="rounded border border-amber-300/30 px-2.5 py-1 text-[11px] text-amber-100 hover:bg-amber-900/40"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded bg-rose-600/80 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-600"
                >
                  Discard &amp; Close
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </p>
          )}
          {savedMsg && (
            <p className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {savedMsg}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sky-400/15 pt-3.5">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-950/30 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/45"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>

            <div className="flex items-center gap-2">
              {isProfileDirty && (
                <span className="font-mono-code text-[10px] uppercase tracking-wider text-amber-300">
                  Unsaved edits
                </span>
              )}
              <button
                type="button"
                onClick={requestClose}
                className="rounded-lg border border-sky-400/20 px-3.5 py-2 text-xs text-[#93A6C7] hover:text-white"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving || !isProfileDirty}
                className="rounded-lg bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Profile"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
