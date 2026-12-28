"use client";

import React, { useState } from "react";
import { CheckCircle2, Mail, Phone } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import type { SiteContact } from "@/lib/config/site";

const TOPICS = ["My account", "My case", "Billing", "Hiring an attorney", "Something else"];

export function ContactDialog({
  contact,
  onClose,
}: {
  contact: SiteContact;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      if (res.ok) setSent(true);
      else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "Your message wasn't sent. Please try again.");
      }
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <Dialog title="Contact us" busy={busy} onClose={onClose}>
      <ul className="sh-contact-ways">
        <li>
          <Mail aria-hidden="true" />
          <a href={`mailto:${contact.email}`}>{contact.email}</a>
        </li>
        {contact.phone && (
          <li>
            <Phone aria-hidden="true" />
            <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}>{contact.phone}</a>
          </li>
        )}
      </ul>
      {sent ? (
        <div role="status" className="sh-sent">
          <CheckCircle2 aria-hidden="true" />
          <p>Thank you. Your message reached our support team, and we will answer by email.</p>
          <button type="button" onClick={onClose} className="lot-btn lot-btn-primary at-btn">
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="sh-form">
          <div className="sh-form-row">
            <label>
              Your name
              <input name="name" autoComplete="name" required maxLength={160} className="lot-input" />
            </label>
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                className="lot-input"
              />
            </label>
          </div>
          <label>
            What is it about?
            <select name="topic" className="lot-input">
              {TOPICS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Message
            <textarea name="message" rows={5} required maxLength={5000} className="lot-input" />
          </label>
          <p className="cp-quiet">
            Please leave out confidential details about a case. Use Messages inside your case for
            those.
          </p>
          {error && (
            <p role="alert" className="ad-inline-error">
              {error}
            </p>
          )}
          <div className="ad-dialog-actions">
            <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
              {busy ? "Sending…" : "Send message"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
