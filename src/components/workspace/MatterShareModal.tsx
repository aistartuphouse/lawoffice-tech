"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Trash2, UserPlus, X } from "lucide-react";
import type { UserRole } from "@/lib/domain/types";

interface ShareMember {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accessRole: string;
  grantedAt: string;
}

interface MatterShareModalProps {
  matterId: string;
  matterTitle: string;
  defaultEmail?: string;
  onClose: () => void;
}

export function MatterShareModal({
  matterId,
  matterTitle,
  defaultEmail = "",
  onClose,
}: MatterShareModalProps) {
  const [members, setMembers] = useState<ShareMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState(defaultEmail);
  const [accessRole, setAccessRole] = useState<"viewer" | "attorney" | "staff">(
    "viewer"
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/matters/${matterId}/access`, {
          cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled) {
          if (!res.ok) {
            setError(data.error || "Unable to load shared members.");
          } else {
            setMembers(Array.isArray(data.members) ? data.members : []);
          }
        }
      } catch {
        if (!cancelled) setError("Could not reach server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [matterId]);

  async function handleGrant(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}/access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), accessRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not grant access.");
        return;
      }
      setMembers(Array.isArray(data.members) ? data.members : []);
      setEmail("");
    } catch {
      setError("Could not reach server.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(userId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}/access`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not revoke access.");
        return;
      }
      setMembers(Array.isArray(data.members) ? data.members : []);
    } catch {
      setError("Could not reach server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share Case Access"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ja-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="ja-modal-in w-full max-w-md rounded-2xl border border-sky-400/25 bg-[#061329] p-5 text-[#F2F6FF] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-sky-400/15 pb-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <UserPlus className="h-4 w-4 text-[#00A8FF]" />
              Share Case with Client or Team
            </h3>
            <p className="ja-wrap mt-0.5 text-[11px] text-[#93A6C7]">
              {matterTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded p-1 text-[#93A6C7] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-[#93A6C7]">
          Clients invited as <strong className="text-white">Client (viewer)</strong> see the Client View (no attorney strategy, internal notes, or private drafts).
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleGrant} className="mt-3 flex flex-wrap gap-2">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Registered account email..."
            className="min-w-[180px] flex-1 rounded-lg border border-sky-400/25 bg-[#02050B] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
          />
          <select
            aria-label="Access role"
            value={accessRole}
            onChange={(e) =>
              setAccessRole(e.target.value as "viewer" | "attorney" | "staff")
            }
            className="rounded-lg border border-sky-400/25 bg-[#02050B] px-2 py-1.5 text-xs text-white"
          >
            <option value="viewer">Client (viewer)</option>
            <option value="attorney">Co-counsel (attorney)</option>
            <option value="staff">Staff</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="ja-btn rounded-lg bg-[#087CFF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-50"
          >
            {busy ? "Saving..." : "Invite"}
          </button>
        </form>

        <div className="mt-4 max-h-56 space-y-2 overflow-y-auto">
          {loading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-[#93A6C7]">
              <Loader2 className="h-4 w-4 animate-spin text-[#00A8FF]" />
              Loading shared access...
            </div>
          ) : members.length === 0 ? (
            <p className="text-xs text-[#93A6C7]">
              Only the case owner currently has access.
            </p>
          ) : (
            members.map((m) => (
              <div
                key={m.userId}
                className="flex items-center justify-between gap-2 rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-white">
                    {m.fullName}{" "}
                    <span className="ml-1 rounded bg-sky-500/20 px-1.5 py-0.5 font-mono-code text-[10px] text-[#00A8FF]">
                      {m.accessRole === "viewer" ? "client" : m.accessRole}
                    </span>
                  </p>
                  <p className="truncate text-[11px] text-[#93A6C7]">{m.email}</p>
                </div>
                {m.accessRole !== "owner" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRevoke(m.userId)}
                    title="Revoke access"
                    className="inline-flex items-center gap-1 rounded border border-rose-400/30 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/15 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    Revoke
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
