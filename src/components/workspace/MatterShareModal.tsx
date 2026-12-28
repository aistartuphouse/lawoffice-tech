"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { relationshipLabel, type AssignableAccess, type CaseRelationship } from "@/lib/admin/directory";
import type { ShareRequest, UserRole } from "@/lib/domain/types";

interface ShareMember {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accessRole: string;
}

interface MatterShareModalProps {
  matterId: string;
  matterTitle: string;
  /** Filled in for the person who usually comes next, unless they are already on the case. */
  defaultEmail?: string;
  /** A client's request was approved or declined. */
  onRequestsChanged?: () => void;
  onClose: () => void;
}

/** Without a name, no attorney account uses that address yet. */
type WaitingRequest = ShareRequest & { attorneyName?: string };

const ACCESS: Record<AssignableAccess, [string, string]> = {
  viewer: ["Client", "They see the client's view, without strategy, internal notes or private drafts."],
  attorney: ["Attorney", "They see everything on this case and can add or remove people."],
  staff: ["Staff", "They see everything on this case, including internal notes."],
};

/** Who can open this case, who a client asked to add, and adding someone. */
export function MatterShareModal({
  matterId,
  matterTitle,
  defaultEmail = "",
  onRequestsChanged,
  onClose,
}: MatterShareModalProps) {
  const [members, setMembers] = useState<ShareMember[]>();
  const [requests, setRequests] = useState<WaitingRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [accessRole, setAccessRole] = useState<AssignableAccess>("viewer");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [access, waiting] = await Promise.all(
        ["access", "share-requests"].map((path) =>
          fetch(`/api/matters/${matterId}/${path}`, { cache: "no-store" })
        )
      );
      const data = await access.json().catch(() => ({}));
      if (!access.ok) {
        setError(data.error || "We couldn't load who is on this case.");
        return;
      }
      const people = (data.members ?? []) as ShareMember[];
      setMembers(people);
      if (!people.some((m) => m.email.toLowerCase() === defaultEmail.toLowerCase())) {
        setEmail((typed) => typed || defaultEmail);
      }
      if (waiting.ok) setRequests((await waiting.json()).requests);
    } catch {
      setError("We couldn't reach the server. Please try again.");
    }
  }, [matterId, defaultEmail]);

  useEffect(() => void load(), [load]);

  async function change(
    path: "access" | "share-requests",
    method: "POST" | "PATCH" | "DELETE",
    body: Record<string, unknown>
  ): Promise<boolean> {
    setBusy(true);
    setError(null);
    let ok = false;
    try {
      const res = await fetch(`/api/matters/${matterId}/${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      ok = res.ok;
      if (!ok) setError(data.error || "That wasn't saved. Please try again.");
      else {
        if (Array.isArray(data.members)) setMembers(data.members);
        if (Array.isArray(data.requests)) setRequests(data.requests);
      }
    } catch {
      setError("We couldn't reach the server. Please try again.");
    }
    setBusy(false);
    return ok;
  }

  async function decide(requestId: string, decision: "approved" | "declined") {
    if (await change("share-requests", "PATCH", { requestId, decision })) onRequestsChanged?.();
  }

  return (
    <Dialog title="People on this case" subtitle={matterTitle} busy={busy} onClose={onClose}>
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}{" "}
          {!members && (
            <button type="button" onClick={() => void load()} className="at-link">
              Try again
            </button>
          )}
        </p>
      )}

      {requests.length > 0 && (
        <section className="shr-list" aria-labelledby="shr-waiting">
          <h3 id="shr-waiting">Waiting for your approval</h3>
          <ul>
            {requests.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.attorneyName ?? r.attorneyEmail}</strong>
                  {r.attorneyName && <span>{r.attorneyEmail}</span>}
                  <span>Requested by {r.requestedByName}</span>
                  {r.note && <q>{r.note}</q>}
                  {!r.attorneyName && (
                    <span className="shr-warn">
                      No attorney account uses this email. They need one before you can approve.
                    </span>
                  )}
                </div>
                <div className="shr-actions">
                  <button
                    type="button"
                    disabled={busy || !r.attorneyName}
                    onClick={() => void decide(r.id, "approved")}
                    className="lot-btn lot-btn-primary at-btn"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void decide(r.id, "declined")}
                    className="lot-btn lot-btn-ghost at-btn"
                  >
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <p>
            Once approved, the attorney can see everything on this case, including internal notes,
            and can add or remove people.
          </p>
        </section>
      )}

      <section className="shr-list" aria-labelledby="shr-people">
        <h3 id="shr-people">Who can open it</h3>
        {!members ? (
          !error && (
            <p role="status">
              <Loader2 className="inline h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
            </p>
          )
        ) : members.length === 0 ? (
          <p>Nobody has been added to this case yet.</p>
        ) : (
          <ul>
            {members.map((m) => (
              <li key={m.userId}>
                <div>
                  <strong>{m.fullName}</strong>
                  <span>
                    {m.email} · {relationshipLabel(m.accessRole as CaseRelationship, m.role)}
                  </span>
                </div>
                {m.accessRole !== "owner" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void change("access", "DELETE", { userId: m.userId })}
                    className="cp-link"
                    aria-label={`Remove ${m.fullName}`}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="shr-list" aria-labelledby="shr-add">
        <h3 id="shr-add">Add someone</h3>
        <form
          className="sh-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await change("access", "POST", { email: email.trim(), accessRole })) setEmail("");
          }}
        >
          <div className="sh-form-row">
            <label>
              Email of their account
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="off"
                className="lot-input"
              />
            </label>
            <label>
              Add them as
              <select
                value={accessRole}
                onChange={(e) => setAccessRole(e.target.value as AssignableAccess)}
                className="lot-input"
              >
                {Object.entries(ACCESS).map(([id, [label]]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>{ACCESS[accessRole][1]}</small>
          <div className="ad-dialog-actions">
            <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
              {busy ? "Saving…" : "Add to case"}
            </button>
          </div>
        </form>
      </section>
    </Dialog>
  );
}
