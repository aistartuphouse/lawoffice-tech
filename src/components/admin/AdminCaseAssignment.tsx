"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ClientSearchBar } from "@/components/dashboard/ClientSearchBar";
import {
  ASSIGNABLE_ACCESS,
  relationshipLabel,
  ROLE_LABEL,
  type AdminUserProfile,
  type AssignableAccess,
  type CaseRelationship,
  type UserCase,
  type UserCasePage,
} from "@/lib/admin/directory";
import { caseReference } from "@/lib/client/case-overview";
import type { UserRole } from "@/lib/domain/types";
import { Dialog } from "@/components/ui/Dialog";
import { sendAdminChange, useAdminFetch, useSettledUrl } from "./useAdminFetch";

/* ---------- Add one user to a case that already exists ---------- */

interface AssignCaseDialogProps {
  profile: AdminUserProfile;
  onClose: () => void;
  onAssigned: (message: string) => void;
}

export function AssignCaseDialog({
  profile,
  onClose,
  onAssigned,
}: AssignCaseDialogProps) {
  const accessChoices = ASSIGNABLE_ACCESS[profile.role];
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<UserCase>();
  const [access, setAccess] = useState<AssignableAccess>(accessChoices[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = query.trim();
  const params = new URLSearchParams({ relationship: "none" });
  if (search) params.set("search", search);
  const { data, status, reload } = useAdminFetch<UserCasePage>(
    useSettledUrl(
      `/api/admin/users/${encodeURIComponent(profile.id)}/matters?${params}`,
      search
    )
  );

  async function assign(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError(null);
    const failed = await sendAdminChange("/api/admin/access", "POST", {
      matterId: selected.id,
      userId: profile.id,
      accessRole: access,
    });
    setBusy(false);
    if (failed) setError(failed);
    else onAssigned(`${profile.fullName} was added to ${selected.title}.`);
  }

  return (
    <Dialog
      title="Assign existing case"
      subtitle={`Add ${profile.fullName} to a case they are not part of yet`}
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={assign}>
        <ClientSearchBar
          value={query}
          placeholder="Search all cases"
          onChange={setQuery}
        />
        {!data ? (
          status === "loading" ? (
            <p className="ad-dialog-text" role="status">
              <Loader2 className="inline h-4 w-4 animate-spin" aria-hidden="true" />{" "}
              Loading cases…
            </p>
          ) : (
            <p role="alert" className="ad-inline-error">
              We couldn&apos;t load cases.{" "}
              <button type="button" onClick={() => void reload()} className="at-link">
                Try again
              </button>
            </p>
          )
        ) : data.cases.length === 0 ? (
          <p className="ad-dialog-text">
            {search
              ? "We couldn't find another case matching that search."
              : `${profile.fullName} is already part of every case.`}
          </p>
        ) : (
          <fieldset className="ad-case-choices" aria-busy={status === "loading"}>
            <legend className="sr-only">Case</legend>
            {data.cases.map((c) => (
              <label key={c.id}>
                <input
                  type="radio"
                  name="admin-assign-case"
                  checked={selected?.id === c.id}
                  onChange={() => setSelected(c)}
                />
                <span>
                  <strong>{c.title}</strong>
                  {caseReference(c)} · {c.clientName}
                </span>
              </label>
            ))}
            {data.total > data.cases.length && (
              <p>
                Showing {data.cases.length} of {data.total} cases. Search to find the
                others.
              </p>
            )}
          </fieldset>
        )}

        {selected && (
          <div className="ad-review">
            {accessChoices.length > 1 ? (
              <label className="ad-filter">
                <span>Access</span>
                <select
                  value={access}
                  onChange={(e) => setAccess(e.target.value as AssignableAccess)}
                  className="lot-input"
                >
                  {accessChoices.map((choice) => (
                    <option key={choice} value={choice}>
                      {relationshipLabel(choice, profile.role)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <p>
              {profile.fullName} will see <strong>{selected.title}</strong> right
              away
              {profile.role === "client"
                ? ", without private notes or strategy."
                : "."}
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        <div className="ad-dialog-actions">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="lot-btn lot-btn-ghost at-btn"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !selected}
            className="lot-btn lot-btn-primary at-btn"
          >
            {busy ? "Assigning…" : "Assign case"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- Everyone with access to one case ---------- */

interface AccessMember {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accessRole: string;
}

interface CaseAccessDialogProps {
  matterId: string;
  matterTitle: string;
  onClose: () => void;
}

export function CaseAccessDialog({
  matterId,
  matterTitle,
  onClose,
}: CaseAccessDialogProps) {
  const [members, setMembers] = useState<AccessMember[]>();
  const [email, setEmail] = useState("");
  const [accessRole, setAccessRole] = useState<AssignableAccess>("viewer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = useCallback(
    async (method: "GET" | "POST" | "DELETE", body?: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(
          method === "GET"
            ? `/api/admin/access?matterId=${encodeURIComponent(matterId)}`
            : "/api/admin/access",
          {
            method,
            cache: "no-store",
            ...(body && {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ matterId, ...body }),
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || "Unable to update access. Please try again.");
          return false;
        }
        setMembers(Array.isArray(data.members) ? data.members : []);
        return true;
      } catch {
        setError("Could not reach the server. Please try again.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [matterId]
  );

  useEffect(() => {
    void request("GET");
  }, [request]);

  return (
    <Dialog title="Manage case access" subtitle={matterTitle} onClose={onClose}>
      <form
        className="ad-grant"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await request("POST", { email: email.trim(), accessRole })) setEmail("");
        }}
      >
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email of the account to add"
          aria-label="Email of the account to add"
          className="lot-input"
        />
        <select
          aria-label="Access level"
          value={accessRole}
          onChange={(e) => setAccessRole(e.target.value as AssignableAccess)}
          className="lot-input"
        >
          <option value="viewer">Client or view only</option>
          <option value="attorney">Attorney</option>
          <option value="staff">Staff</option>
        </select>
        <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
          Grant
        </button>
      </form>
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}{" "}
          {!members && (
            <button type="button" onClick={() => void request("GET")} className="at-link">
              Try again
            </button>
          )}
        </p>
      )}
      {!members ? (
        busy && (
          <p className="ad-dialog-text" role="status">
            <Loader2 className="inline h-4 w-4 animate-spin" aria-hidden="true" />{" "}
            Loading access…
          </p>
        )
      ) : members.length === 0 ? (
        <p className="ad-dialog-text">Nobody has been given access to this case.</p>
      ) : (
        <ul className="ad-members">
          {members.map((m) => (
            <li key={m.userId}>
              <div>
                <strong>{m.fullName}</strong>
                <span>
                  {m.email} · {ROLE_LABEL[m.role]}
                </span>
              </div>
              <span>{relationshipLabel(m.accessRole as CaseRelationship, m.role)}</span>
              {m.accessRole !== "owner" && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Revoke ${m.fullName}'s access`}
                  onClick={() => void request("DELETE", { userId: m.userId })}
                  className="lot-btn lot-btn-sm lot-btn-danger"
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
