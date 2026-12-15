"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  KeyRound,
  Loader2,
  Lock,
  Scale,
  ShieldCheck,
  UserPlus,
} from "lucide-react";

type AuthMode = "login" | "register";

interface AuthScreenProps {
  nextPath?: string;
}

export function AuthScreen({ nextPath = "/portal" }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [organization, setOrganization] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { email, password }
          : { email, password, fullName, organization };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(
          data.error || `Authentication failed (HTTP ${res.status}).`
        );
        setSubmitting(false);
        return;
      }
      // Full browser navigation ensures the new HttpOnly session cookie is sent
      // cleanly and bypasses any cached unauthenticated /portal -> /login redirect.
      window.location.assign(nextPath);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error.");
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#02050B] px-4 py-10 text-[#F2F6FF]">
      <div className="mx-auto w-full max-w-5xl">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          {/* Left column: Calm, trustworthy overview */}
          <div className="space-y-6 lg:col-span-6">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#087CFF] to-[#00A8FF] text-white shadow-lg">
                <Scale className="h-6 w-6" />
              </div>
              <div>
                <h1 className="font-display text-3xl font-extrabold uppercase tracking-wide text-white">
                  Justice Amplified
                </h1>
                <p className="font-mono-code text-[11px] uppercase tracking-[0.2em] text-[#C9A45C]">
                  LawOffice.Tech · Pinnacle Collective Workspace
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-2xl font-semibold leading-snug text-white">
                A friendly place to organize your case files &amp; prepare evidence together.
              </h2>
              <p className="text-sm leading-relaxed text-[#93A6C7]">
                Sign in to check on your cases or start a new one. Just upload whatever files or folders you have—our workspace sorts, checks, and links everything neatly so your legal team can review it in minutes.
              </p>
            </div>

            <div className="space-y-2.5 rounded-xl border border-sky-400/15 bg-[#061329]/80 p-4 text-xs text-[#93A6C7]">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  <strong className="text-white">Evidence Before Assertion:</strong> Every extracted fact, timeline entry, and figure links directly back to its original uploaded file and page.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#00A8FF]" />
                <span>
                  <strong className="text-white">Matter-Scoped Access Control:</strong> Passwords are salted and scrypt-hashed; cross-matter access is blocked and logged.
                </span>
              </div>
            </div>
          </div>

          {/* Right column: Sign In / Register Card */}
          <div className="lg:col-span-6">
            <div className="rounded-2xl border border-sky-400/25 bg-[#061329] p-6 shadow-2xl sm:p-8">
              <div className="flex rounded-lg border border-sky-400/20 bg-[#02050B] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setErrorMsg(null);
                  }}
                  className={`ja-btn flex flex-1 items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold ${
                    mode === "login"
                      ? "bg-[#087CFF] text-white"
                      : "text-[#93A6C7] hover:text-white"
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setErrorMsg(null);
                  }}
                  className={`ja-btn flex flex-1 items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold ${
                    mode === "register"
                      ? "bg-[#087CFF] text-white"
                      : "text-[#93A6C7] hover:text-white"
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Create Account
                </button>
              </div>

              {errorMsg && (
                <div className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                {mode === "register" && (
                  <>
                    <div>
                      <label
                        htmlFor="auth-fullname"
                        className="block text-xs font-medium text-[#93A6C7]"
                      >
                        Full Name *
                      </label>
                      <input
                        id="auth-fullname"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Jordan Rivera"
                        className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-org"
                        className="block text-xs font-medium text-[#93A6C7]"
                      >
                        Company / Organization (Optional)
                      </label>
                      <input
                        id="auth-org"
                        value={organization}
                        onChange={(e) => setOrganization(e.target.value)}
                        placeholder="e.g. Acme LLC"
                        className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-[#93A6C7]"
                  >
                    Email Address *
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-[#93A6C7]"
                  >
                    Password *{" "}
                    {mode === "register" && (
                      <span className="text-[11px] text-slate-400">
                        (minimum 8 characters)
                      </span>
                    )}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={mode === "register" ? 8 : 1}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="ja-btn inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-5 py-2.5 text-sm font-semibold text-white shadow-lg hover:opacity-95 disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {mode === "login" ? "Signing In..." : "Creating Account..."}
                    </>
                  ) : (
                    <>
                      {mode === "login" ? "Sign In to Workspace" : "Create Account & Enter"}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>

                <p className="pt-1 text-center text-[11px] leading-relaxed text-[#93A6C7]">
                  Creating an account or uploading documents organizes records for review and{" "}
                  <strong className="text-white">
                    does not establish an attorney-client relationship
                  </strong>{" "}
                  until an attorney formally accepts engagement.
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/15 pt-3 text-xs text-[#93A6C7]">
                  <Link href="/" className="hover:text-[#00A8FF]">
                    &larr; Back to JusticeAmplified.com
                  </Link>
                  <Link href="/start" className="text-[#00A8FF] hover:underline">
                    Guided Case Intake &rarr;
                  </Link>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
