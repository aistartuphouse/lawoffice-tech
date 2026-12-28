"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ShieldAlert, UserCheck, XCircle } from "lucide-react";
import type { OAuthProviderId } from "@/lib/domain/types";
import { BrandLockup } from "@/components/ui/PortalPrimitives";

interface DevOAuthMockViewProps {
  provider: OAuthProviderId;
  providerName: string;
  state: string;
  intent: "login" | "link";
}

const PRESET_PERSONAS = [
  {
    label: "New Client Account",
    fullName: "Alex Mercer",
    email: "alex.mercer@example.com",
    providerUserId: "sub-alex-1001",
    emailVerified: true,
  },
  {
    label: "Demo Client (Dana Lin)",
    fullName: "Dana Lin",
    email: "client@cascadia.example",
    providerUserId: "sub-dana-2002",
    emailVerified: true,
  },
  {
    label: "Unverified Email Test",
    fullName: "Unverified User",
    email: "unverified@example.com",
    providerUserId: "sub-unverified-3003",
    emailVerified: false,
  },
];

export function DevOAuthMockView({
  provider,
  providerName,
  state,
  intent,
}: DevOAuthMockViewProps) {
  const [fullName, setFullName] = useState(PRESET_PERSONAS[0].fullName);
  const [email, setEmail] = useState(PRESET_PERSONAS[0].email);
  const [providerUserId, setProviderUserId] = useState(
    `${provider}-${PRESET_PERSONAS[0].providerUserId}`
  );
  const [emailVerified, setEmailVerified] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function submitDecision(deny = false) {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/oauth/mock-approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          state,
          fullName,
          email,
          providerUserId,
          emailVerified,
          deny,
        }),
      });
      const data = (await res.json()) as { redirectTo?: string; error?: string };
      if (!res.ok || !data.redirectTo) {
        setErrorMsg(data.error || "Mock authorization failed.");
        setSubmitting(false);
        return;
      }
      window.location.assign(data.redirectTo);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error.");
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--ja-bg0)] text-[var(--ja-ink)]">
      <header className="border-b border-[var(--ja-line)] bg-[var(--ja-bg0)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-[64px] max-w-4xl items-center justify-between px-6">
          <Link href="/">
            <BrandLockup size="md" />
          </Link>
          <span className="font-mono-code rounded border border-[var(--ja-warn)]/40 bg-[var(--ja-warn)]/10 px-2.5 py-1 text-[10.5px] uppercase tracking-[0.14em] text-[var(--ja-warn)]">
            Dev OAuth Simulator
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-[var(--ja-line-strong)] bg-[var(--ja-bg1)] p-6 shadow-2xl sm:p-8">
          <div className="flex items-start gap-3 border-b border-[var(--ja-line)] pb-4">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ja-warn)]" />
            <div>
              <p className="font-mono-code text-[11px] uppercase tracking-[0.16em] text-[var(--ja-cyan)]">
                Local Mock Identity Provider · {providerName}
              </p>
              <h1 className="font-display mt-1 text-2xl font-bold uppercase tracking-wide text-[var(--ja-ink)]">
                {intent === "link"
                  ? `Authorize ${providerName} Account Link`
                  : `Continue with ${providerName}`}
              </h1>
              <p className="mt-1 text-xs text-[var(--ja-muted)]">
                Test the full OAuth callback, state cookie check, account creation, and linking without real {providerName} credentials. Disabled automatically in production.
              </p>
            </div>
          </div>

          <div className="mt-5">
            <p className="font-mono-code text-[10.5px] uppercase tracking-[0.14em] text-[var(--ja-muted)]">
              Quick Test Personas
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {PRESET_PERSONAS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setFullName(preset.fullName);
                    setEmail(preset.email);
                    setProviderUserId(`${provider}-${preset.providerUserId}`);
                    setEmailVerified(preset.emailVerified);
                  }}
                  className="ja-btn rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] px-3 py-1.5 text-xs text-[var(--ja-ink)] hover:border-[var(--ja-cyan)]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--ja-bad)]/40 bg-[var(--ja-bad)]/10 px-3.5 py-2.5 text-xs text-[var(--ja-bad)]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--ja-bad)]" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="mt-5 space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--ja-muted)]">
                Simulated Full Name
              </label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg0)] px-3.5 py-2 text-sm text-[var(--ja-ink)] focus:border-[var(--ja-cyan)] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--ja-muted)]">
                Simulated Provider Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg0)] px-3.5 py-2 text-sm text-[var(--ja-ink)] focus:border-[var(--ja-cyan)] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--ja-muted)]">
                Provider Subject ID (unique per {providerName} user)
              </label>
              <input
                value={providerUserId}
                onChange={(e) => setProviderUserId(e.target.value)}
                className="font-mono-code mt-1 w-full rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg0)] px-3.5 py-2 text-xs text-[var(--ja-ink)] focus:border-[var(--ja-cyan)] focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2.5 pt-1 text-xs text-[var(--ja-ink)]">
              <input
                type="checkbox"
                checked={emailVerified}
                onChange={(e) => setEmailVerified(e.target.checked)}
                className="h-4 w-4 accent-[var(--ja-blue)]"
              />
              <span>
                Provider asserts <code className="font-mono-code text-[var(--ja-cyan)]">email_verified = true</code>
              </span>
            </label>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ja-line)] pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitDecision(true)}
              className="ja-btn inline-flex items-center gap-1.5 rounded border border-[var(--ja-bad)]/35 bg-[var(--ja-bad)]/10 px-4 py-2 text-xs font-medium text-[var(--ja-bad)] hover:bg-rose-900/45 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Simulate Cancel / Deny
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => submitDecision(false)}
              className="ja-btn inline-flex items-center gap-2 rounded bg-gradient-to-r from-[var(--ja-blue)] to-[var(--ja-cyan)] px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--ja-ink)] shadow-lg disabled:opacity-50"
            >
              {intent === "link" ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <UserCheck className="h-4 w-4" />
              )}
              Approve &amp; Return to App
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
