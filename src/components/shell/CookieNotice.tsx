"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Cookie } from "lucide-react";
import { Leaves } from "@/components/ui/Leaves";
import { CALENDAR_STORAGE_KEY, readCookieChoice, type CookieChoice } from "@/lib/cookie-choice";

const OPEN_EVENT = "lot:cookies";

/** Opens the notice again, to change an earlier choice. */
export function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
    >
      Cookie Settings
    </button>
  );
}

/** Asks once, in the corner. The page works the same while it waits. */
export function CookieNotice() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<CookieChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const boxRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const choice = readCookieChoice(document.cookie);
    setCurrent(choice);
    setOpen(!choice);
    const show = () => {
      setCurrent(readCookieChoice(document.cookie));
      setFailed(false);
      setOpen(true);
      requestAnimationFrame(() => boxRef.current?.focus());
    };
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  async function choose(choice: CookieChoice) {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/cookies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      if (choice === "needed") {
        try {
          localStorage.removeItem(CALENDAR_STORAGE_KEY);
        } catch {
          // Storage is switched off in this browser, so nothing is kept there.
        }
      }
      setOpen(false);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  if (!open) return null;
  return (
    <section
      ref={boxRef}
      tabIndex={-1}
      aria-labelledby="ck-title"
      data-testid="cookie-notice"
      className="lot-scope ck-notice"
    >
      <Leaves like="fade" />
      <h2 id="ck-title">
        <Cookie aria-hidden="true" />
        Cookies
      </h2>
      <p>
        We use cookies to keep the site working and, with your permission, to make it more
        convenient.
      </p>
      {current && (
        <p className="ck-current">
          You {current === "all" ? "accepted" : "declined"} optional cookies.
        </p>
      )}
      {failed && (
        <p role="alert" className="ad-inline-error">
          Your choice wasn&apos;t saved. Please try again.
        </p>
      )}
      <div>
        <button type="button" disabled={busy} onClick={() => void choose("needed")} className="lot-btn at-btn">
          Decline
        </button>
        <button type="button" disabled={busy} onClick={() => void choose("all")} className="lot-btn at-btn">
          Accept
        </button>
      </div>
      <Link href="/legal#cookies">Cookie Policy</Link>
    </section>
  );
}
