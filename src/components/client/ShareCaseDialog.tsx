"use client";

import React, { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import type { ShareRequest } from "@/lib/domain/types";

type OwnRequest = ShareRequest & { ended?: boolean };

const STATUS: Record<ShareRequest["status"], [string, string]> = {
  pending: ["Waiting for approval", "warn"],
  approved: ["Approved", "ok"],
  declined: ["Not approved", ""],
  cancelled: ["Taken back", ""],
};

/** A client asks for an attorney to see the case. The legal team decides. */
export function ShareCaseDialog({ matterId, onClose }: { matterId: string; onClose: () => void }) {
  const [requests, setRequests] = useState<OwnRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const url = `/api/matters/${matterId}/share-requests`;

  useEffect(() => {
    let current = true;
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`status ${res.status}`);
        const data = (await res.json()) as { requests: OwnRequest[] };
        if (current) setRequests(data.requests);
      })
      .catch(() => current && setError("We couldn't load your earlier requests."));
    return () => {
      current = false;
    };
  }, [url]);

  async function change(method: "POST" | "PATCH", body: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    setSent(false);
    let ok = false;
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { requests?: OwnRequest[]; error?: string };
      ok = res.ok && Boolean(data.requests);
      if (ok) setRequests(data.requests!);
      else setError(data.error || "That didn't work. Please try again.");
    } catch {
      setError("We couldn't reach the server. Please try again.");
    }
    setBusy(false);
    return ok;
  }

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await change("POST", Object.fromEntries(new FormData(form)))) {
      form.reset();
      setSent(true);
    }
  }

  return (
    <Dialog
      title="Share with an attorney"
      subtitle="Your legal team checks each request. The attorney can open your case only after they approve it."
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={send} className="sh-form">
        <label>
          Attorney&apos;s email address
          <input name="email" type="email" required maxLength={254} autoComplete="off" className="lot-input" />
        </label>
        <label>
          Why do you want to share it? (optional)
          <textarea name="note" rows={3} maxLength={1000} className="lot-input" />
        </label>
        <p className="cp-quiet">
          If approved, they can see your files, the facts and the messages on this case. Sharing does
          not hire them.
        </p>
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        {sent && (
          <p role="status" className="shr-sent">
            Your request was sent to your legal team. You will see their answer in Messages.
          </p>
        )}
        <div className="ad-dialog-actions">
          <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
            {busy ? "Sending…" : "Send request"}
          </button>
        </div>
      </form>
      {requests.length > 0 && (
        <section className="shr-list" aria-labelledby="shr-title">
          <h3 id="shr-title">Your requests</h3>
          <ul>
            {requests.map((r) => {
              const [label, tone] = r.ended ? ["Access ended", ""] : STATUS[r.status];
              return (
                <li key={r.id}>
                  <div>
                    <strong>{r.attorneyEmail}</strong>
                    <span className={`cp-status ${tone}`}>
                      <i aria-hidden="true" />
                      {label}
                    </span>
                  </div>
                  {r.status === "pending" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void change("PATCH", { requestId: r.id, decision: "cancelled" })}
                      className="cp-link"
                      aria-label={`Take back the request for ${r.attorneyEmail}`}
                    >
                      Take back
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </Dialog>
  );
}
