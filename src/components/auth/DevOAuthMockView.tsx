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
    <div className="min-h-screen bg-[#02050B] text-[#F2F6FF]">
      <header className="border-b border-[rgba(130,170,255,0.14)] bg-[#02050B]/90 backdrop-blur-md">
        <div className="mx-auto flex h-[64px] max-w-4xl items-center justify-between px-6">
          <Link href="/">
            <BrandLockup size="md" />
          </Link>
          <span className="font-mono-code rounded border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-[10.5px] uppercase tracking-[0.14em] text-amber-300">
            Dev OAuth Simulator
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-[rgba(130,170,255,0.22)] bg-[#061329] p-6 shadow-2xl sm:p-8">
          <div className="flex items-start gap-3 border-b border-[rgba(130,170,255,0.14)] pb-4">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <p className="font-mono-code text-[11px] uppercase tracking-[0.16em] text-[#00A8FF]">
                Local Mock Identity Provider · {providerName}
              </p>
              <h1 className="font-display mt-1 text-2xl font-bold uppercase tracking-wide text-white">
                {intent === "link"
                  ? `Authorize ${providerName} Account Link`
                  : `Continue with ${providerName}`}
              </h1>
              <p className="mt-1 text-xs text-[#93A6C7]">
                Test the full OAuth callback, state cookie check, account creation, and linking without real {providerName} credentials. Disabled automatically in production.
              </p>
            </div>
          </div>

          <div className="mt-5">
            <p className="font-mono-code text-[10.5px] uppercase tracking-[0.14em] text-[#93A6C7]">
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
                  className="ja-btn rounded border border-[rgba(130,170,255,0.25)] bg-[#081C38] px-3 py-1.5 text-xs text-[#F2F6FF] hover:border-[#00A8FF]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="mt-5 space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-[#93A6C7]">
                Simulated Full Name
              </label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded border border-[rgba(130,170,255,0.25)] bg-[#02050B] px-3.5 py-2 text-sm text-white focus:border-[#00A8FF] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#93A6C7]">
                Simulated Provider Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded border border-[rgba(130,170,255,0.25)] bg-[#02050B] px-3.5 py-2 text-sm text-white focus:border-[#00A8FF] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#93A6C7]">
                Provider Subject ID (unique per {providerName} user)
              </label>
              <input
                value={providerUserId}
                onChange={(e) => setProviderUserId(e.target.value)}
                className="font-mono-code mt-1 w-full rounded border border-[rgba(130,170,255,0.25)] bg-[#02050B] px-3.5 py-2 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2.5 pt-1 text-xs text-[#F2F6FF]">
              <input
                type="checkbox"
                checked={emailVerified}
                onChange={(e) => setEmailVerified(e.target.checked)}
                className="h-4 w-4 accent-[#087CFF]"
              />
              <span>
                Provider asserts <code className="font-mono-code text-[#00A8FF]">email_verified = true</code>
              </span>
            </label>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(130,170,255,0.14)] pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitDecision(true)}
              className="ja-btn inline-flex items-center gap-1.5 rounded border border-rose-400/35 bg-rose-950/30 px-4 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/45 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Simulate Cancel / Deny
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => submitDecision(false)}
              className="ja-btn inline-flex items-center gap-2 rounded bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white shadow-lg disabled:opacity-50"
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
