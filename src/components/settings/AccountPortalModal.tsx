"use client";

import React, { useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  KeyRound,
  LogOut,
  Settings,
  Trash2,
  User,
  X,
} from "lucide-react";
import type { UserAccount, UserPreferences } from "@/lib/domain/types";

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

export function AccountPortalModal({
  open,
  user,
  onClose,
  onUserUpdated,
  onSignOut,
}: AccountPortalModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState(user.fullName);
  const [organization, setOrganization] = useState(user.organization || "");
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(
    user.avatarDataUrl || null
  );
  const [defaultShowTextLayer, setDefaultShowTextLayer] = useState<boolean>(
    user.preferences?.defaultShowTextLayer ?? true
  );
  const [compactMode, setCompactMode] = useState<boolean>(
    user.preferences?.compactMode ?? false
  );
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  if (!open) return null;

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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const prefs: UserPreferences = {
        defaultShowTextLayer,
        compactMode,
      };
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          organization: organization.trim() || null,
          avatarDataUrl: avatarDataUrl ?? null,
          preferences: prefs,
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
      setSavedMsg("Account & workspace settings saved.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Account & Workspace Settings"
    >
      <div className="ja-modal-in max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-sky-400/25 bg-[#061329] p-6 text-[#F2F6FF] shadow-2xl">
        <div className="flex items-center justify-between border-b border-sky-400/15 pb-3.5">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-[#00A8FF]" />
            <div>
              <h2 className="text-base font-bold text-white">
                Account &amp; Site Settings
              </h2>
              <p className="text-[11px] text-[#93A6C7]">
                {user.email} · {user.role.toUpperCase()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-[#93A6C7] hover:bg-[#081C38] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-5">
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

          {/* Site Display Preferences */}
          <div className="space-y-2.5 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            <p className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
              Site &amp; Reader Preferences
            </p>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
              <span>Show side-by-side Text Layer automatically when opening PDFs</span>
              <input
                type="checkbox"
                checked={defaultShowTextLayer}
                onChange={(e) => setDefaultShowTextLayer(e.target.checked)}
                className="h-4 w-4 accent-[#087CFF]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
              <span>Compact review density (fit more evidence cards on screen)</span>
              <input
                type="checkbox"
                checked={compactMode}
                onChange={(e) => setCompactMode(e.target.checked)}
                className="h-4 w-4 accent-[#087CFF]"
              />
            </label>
          </div>

          {/* Password Security */}
          <div className="space-y-2.5 rounded-xl border border-sky-400/15 bg-[#02050B]/70 p-3.5">
            <p className="flex items-center gap-1.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#93A6C7]">
              <KeyRound className="h-3.5 w-3.5 text-[#00A8FF]" />
              Change Password (Optional)
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="rounded-lg border border-sky-400/20 bg-[#061329] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (8+ chars)"
                className="rounded-lg border border-sky-400/20 bg-[#061329] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
              />
            </div>
          </div>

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
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-sky-400/20 px-3.5 py-2 text-xs text-[#93A6C7] hover:text-white"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
