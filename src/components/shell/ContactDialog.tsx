"use client";

import React, { useEffect, useState } from "react";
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
  const [sent, setSent] = useState<"sent" | "saved" | null>(null);
  /** The signed-in person. The server uses their account, so it isn't typed here. */
  const [person, setPerson] = useState<{ name: string; email: string } | null>(null);
  useEffect(() => {
    let current = true;
    fetch("/api/support", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { person?: { name: string; email: string } } | null) => {
        if (current && data?.person) setPerson(data.person);
      })
      .catch(() => null);
    return () => {
      current = false;
    };
  }, []);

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
      const data = (await res.json().catch(() => ({}))) as { error?: string; delivery?: string };
      if (res.ok) setSent(data.delivery === "sent" ? "sent" : "saved");
      else {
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
          <p>
            {sent === "sent"
              ? "Thank you. Your message was emailed to our support team, and we will answer by email."
              : `Thank you. Your message is saved for our support team. The email copy didn't go out, so write to ${contact.email} if it is pressing.`}
          </p>
          <button type="button" onClick={onClose} className="lot-btn lot-btn-primary at-btn">
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="sh-form">
          <div className="sh-form-row">
            <label>
              Your name
              <input
                key={person?.email}
                name="name"
                autoComplete="name"
                required
                maxLength={160}
                defaultValue={person?.name}
                readOnly={Boolean(person)}
                className="lot-input"
              />
            </label>
            <label>
              Email
              <input
                key={person?.email}
                defaultValue={person?.email}
                readOnly={Boolean(person)}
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
          {person && <p className="cp-quiet">Sent from your account. You can change your name and email in Account Settings.</p>}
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
