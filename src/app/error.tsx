"use client";

import { useEffect } from "react";
import { openContact } from "@/components/shell/SiteFooter";

/** Shown when a page stops working. The details go to the log, never to the reader. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[page]", error);
  }, [error]);

  return (
    <main className="lot-scope er-page">
      <h1>This page didn&apos;t load</h1>
      <p>Nothing you saved was lost. Try again, or go back to your dashboard.</p>
      <div>
        <button type="button" onClick={() => retry()} className="lot-btn lot-btn-primary at-btn">
          Try Again
        </button>
        {/* A full load clears whatever went wrong. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/portal" className="lot-btn lot-btn-ghost at-btn">
          Go to My Dashboard
        </a>
        <button type="button" onClick={openContact} className="cp-link">
          Contact us
        </button>
      </div>
    </main>
  );
}
