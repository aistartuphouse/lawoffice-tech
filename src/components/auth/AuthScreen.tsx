"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import type { OAuthProviderPublicInfo } from "@/lib/domain/types";
import { BrandLockup } from "@/components/ui/PortalPrimitives";
import { OAuthProviderIcon } from "./OAuthProviderIcon";
import "./auth.css";

type AuthMode = "login" | "register";

interface AuthScreenProps {
  nextPath?: string;
  providers?: OAuthProviderPublicInfo[];
  initialError?: string;
}

const DEFAULT_SKELETON_PROVIDERS: OAuthProviderPublicInfo[] = [
  {
    id: "google",
    name: "Google",
    configured: false,
    mockAvailable: false,
    enabled: false,
    envHint: "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET",
  },
  {
    id: "microsoft",
    name: "Microsoft",
    configured: false,
    mockAvailable: false,
    enabled: false,
    envHint: "MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET",
  },
  {
    id: "apple",
    name: "Apple",
    configured: false,
    mockAvailable: false,
    enabled: false,
    envHint: "APPLE_CLIENT_ID / APPLE_CLIENT_SECRET",
  },
  {
    id: "github",
    name: "GitHub",
    configured: false,
    mockAvailable: false,
    enabled: false,
    envHint: "GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET",
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    configured: false,
    mockAvailable: false,
    enabled: false,
    envHint: "LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET",
  },
];

export function AuthScreen({
  nextPath = "/portal",
  providers = DEFAULT_SKELETON_PROVIDERS,
  initialError,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [organization, setOrganization] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [oauthRedirecting, setOauthRedirecting] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError || null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const googleProvider = providers.find((p) => p.id === "google");
  const secondaryProviders = providers.filter((p) => p.id !== "google");
  const anyMockAvailable = providers.some(
    (p) => p.mockAvailable && !p.configured
  );

  function handleOAuthClick(provider: OAuthProviderPublicInfo) {
    setErrorMsg(null);
    setInfoMsg(null);

    if (!provider.enabled) {
      setInfoMsg(
        `${provider.name} OAuth is currently in skeleton mode. Add ${provider.envHint} to your environment, or set ENABLE_DEV_OAUTH_MOCK=true locally to test the full flow without external credentials.`
      );
      return;
    }

    setOauthRedirecting(provider.id);
    window.location.assign(
      `/api/auth/oauth/${provider.id}?next=${encodeURIComponent(nextPath)}`
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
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
    <div className="lot-auth">
      <div className="lot-auth-beam" aria-hidden="true" />
      <div className="lot-auth-grid" aria-hidden="true" />

      {/* Top Navigation matching MarketingLanding & StartIntakeFunnel */}
      <header className="sticky top-0 z-30 border-b border-[rgba(130,170,255,0.14)] bg-[#02050B]/80 backdrop-blur-md">
        <div className="mx-auto flex h-[68px] max-w-[1200px] items-center justify-between gap-4 px-6 md:px-12">
          <Link href="/" aria-label="lawoffice.tech home">
            <BrandLockup size="md" />
          </Link>

          <nav className="flex items-center gap-3 sm:gap-5" aria-label="Auth Navigation">
            <Link
              href="/"
              className="font-mono-code text-[11.5px] uppercase tracking-[0.12em] text-[#93A6C7] transition-colors hover:text-[#00A8FF]"
            >
              Back to Site
            </Link>
            <Link
              href="/start"
              className="ja-btn font-mono-code inline-flex items-center gap-2 rounded border border-[rgba(130,170,255,0.28)] bg-[#081C38]/55 px-4 py-2 text-[11px] uppercase tracking-[0.12em] text-[#F2F6FF] hover:border-[#00A8FF] hover:text-[#00A8FF]"
            >
              <Compass className="h-3.5 w-3.5 text-[#00A8FF]" />
              Guided Intake
            </Link>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1200px] flex-1 items-center px-6 py-10 md:px-12 lg:py-14">
        <div className="grid w-full items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left column: Matches marketing hero grammar */}
          <div className="space-y-7 lg:col-span-6">
            <div className="space-y-4">
              <div className="lot-auth-eyebrow">
                Client &amp; Counsel Workspace
              </div>
              <h1 className="font-display text-5xl font-extrabold uppercase leading-[0.94] tracking-[0.005em] text-[#F2F6FF] sm:text-6xl">
                Organize Your Record.
                <span className="block bg-gradient-to-r from-[#087CFF] to-[#00A8FF] bg-clip-text text-transparent">
                  Verify Every Claim.
                </span>
              </h1>
              <p className="max-w-[52ch] text-base font-light leading-relaxed text-[#93A6C7]">
                Access your active legal matters, evidence packets, deadline calendars, and attorney collaboration tools. Upload folders or raw documents—every extracted fact anchors straight back to its source page.
              </p>
            </div>

            <div className="grid gap-3.5">
              <div className="rounded-lg border border-[rgba(130,170,255,0.16)] bg-[#061329]/75 p-4">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-emerald-400/25 bg-emerald-500/10 text-[#2BD9A0]">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-mono-code text-[11px] uppercase tracking-[0.14em] text-[#2BD9A0]">
                      Evidence Before Assertion
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#93A6C7]">
                      Every timeline item, contradiction check, and drafted brief cites its underlying uploaded document and page.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[rgba(130,170,255,0.16)] bg-[#061329]/75 p-4">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#C9A45C]/30 bg-[#C9A45C]/10 text-[#C9A45C]">
                    <Lock className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-mono-code text-[11px] uppercase tracking-[0.14em] text-[#C9A45C]">
                      Matter-Scoped Access Control
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#93A6C7]">
                      Sessions use salted scrypt hashing or verified OAuth identities with strict cross-matter isolation and full security audit logging.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#93A6C7]">
              <span className="font-mono-code text-[11px] uppercase tracking-[0.12em] text-[#5F7398]">
                First time here?
              </span>
              <Link
                href="/start"
                className="inline-flex items-center gap-1.5 font-medium text-[#00A8FF] hover:underline"
              >
                Start with our 2-minute guided case intake
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {/* Right column: Sign In / Create Account Card */}
          <div className="lg:col-span-6">
            <div className="lot-auth-card p-6 sm:p-8">
              <div className="mb-5">
                <div key={mode} className="lot-auth-tab-panel">
                  <p className="font-mono-code text-[10.5px] uppercase tracking-[0.18em] text-[#00A8FF]">
                    {mode === "login" ? "Workspace Access" : "Client Onboarding"}
                  </p>
                  <h2 className="font-display mt-1 text-2xl font-bold uppercase tracking-wide text-white">
                    {mode === "login"
                      ? "Sign In to Your Account"
                      : "Create Client Account"}
                  </h2>
                </div>
              </div>

              {/* Animated Mode Switcher */}
              <div className="lot-auth-tabs rounded-md border border-[rgba(130,170,255,0.2)] bg-[#02050B]/90 p-1">
                <div
                  className="lot-auth-tab-thumb"
                  data-mode={mode}
                  aria-hidden="true"
                />
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`font-mono-code relative z-10 flex items-center justify-center gap-1.5 rounded py-2 text-[11.5px] font-medium uppercase tracking-[0.1em] transition-colors duration-200 ${
                    mode === "login"
                      ? "text-white"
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
                    setInfoMsg(null);
                  }}
                  className={`font-mono-code relative z-10 flex items-center justify-center gap-1.5 rounded py-2 text-[11.5px] font-medium uppercase tracking-[0.1em] transition-colors duration-200 ${
                    mode === "register"
                      ? "text-white"
                      : "text-[#93A6C7] hover:text-white"
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Create Account
                </button>
              </div>

              {errorMsg && (
                <div className="mt-4 flex items-start gap-2.5 rounded-md border border-rose-500/40 bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="mt-4 flex items-start gap-2.5 rounded-md border border-[#00A8FF]/35 bg-[#081C38]/85 px-3.5 py-2.5 text-xs text-[#F2F6FF]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#00A8FF]" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {/* Social / Media Provider Skeleton */}
              <div className="mt-5 space-y-2.5">
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-[rgba(130,170,255,0.14)]" />
                  <span className="font-mono-code text-[10px] uppercase tracking-[0.16em] text-[#5F7398]">
                    Log In With
                  </span>
                  <div className="h-px flex-1 bg-[rgba(130,170,255,0.14)]" />
                </div>

                {anyMockAvailable && (
                  <div className="flex justify-center">
                    <span className="font-mono-code rounded border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[9.5px] uppercase tracking-[0.12em] text-amber-300">
                      Dev Mock Active
                    </span>
                  </div>
                )}

                {googleProvider && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={oauthRedirecting !== null}
                      onClick={() => handleOAuthClick(googleProvider)}
                      className={`ja-btn flex w-full items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors sm:w-[calc(50%-0.25rem)] ${
                        googleProvider.enabled
                          ? "border-[rgba(130,170,255,0.24)] bg-[#02050B]/85 text-[#F2F6FF] hover:border-[#00A8FF] hover:bg-[#081C38]"
                          : "border-[rgba(130,170,255,0.14)] bg-[#02050B]/50 text-[#93A6C7] hover:border-[rgba(130,170,255,0.28)] hover:text-white"
                      }`}
                    >
                      {oauthRedirecting === "google" ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00A8FF]" />
                      ) : (
                        <OAuthProviderIcon
                          provider="google"
                          className="h-3.5 w-3.5 shrink-0"
                        />
                      )}
                      <span className="truncate">Continue with Google</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {secondaryProviders.map((provider) => (
                    <button
                      key={provider.id}
                      type="button"
                      disabled={oauthRedirecting !== null}
                      onClick={() => handleOAuthClick(provider)}
                      className={`ja-btn flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                        provider.enabled
                          ? "border-[rgba(130,170,255,0.24)] bg-[#02050B]/85 text-[#F2F6FF] hover:border-[#00A8FF] hover:bg-[#081C38]"
                          : "border-[rgba(130,170,255,0.14)] bg-[#02050B]/50 text-[#93A6C7] hover:border-[rgba(130,170,255,0.28)] hover:text-white"
                      }`}
                    >
                      {oauthRedirecting === provider.id ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00A8FF]" />
                      ) : (
                        <OAuthProviderIcon
                          provider={provider.id}
                          className="h-3.5 w-3.5 shrink-0"
                        />
                      )}
                      <span className="truncate">
                        Continue with {provider.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Divider */}
              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-[rgba(130,170,255,0.14)]" />
                <span className="font-mono-code text-[10px] uppercase tracking-[0.16em] text-[#5F7398]">
                  Or with Email
                </span>
                <div className="h-px flex-1 bg-[rgba(130,170,255,0.14)]" />
              </div>

              <form onSubmit={handleSubmit}>
                <div
                  className="lot-auth-register-fields"
                  data-open={mode === "register" ? "true" : "false"}
                  aria-hidden={mode !== "register"}
                >
                  <div>
                    <div className="grid gap-3.5 pb-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="auth-fullname"
                          className="block text-xs font-medium text-[#93A6C7]"
                        >
                          Full Name *
                        </label>
                        <input
                          id="auth-fullname"
                          required={mode === "register"}
                          disabled={mode !== "register"}
                          tabIndex={mode === "register" ? 0 : -1}
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="e.g. Jordan Rivera"
                          className="mt-1.5 w-full rounded-md border border-[rgba(130,170,255,0.24)] bg-[#02050B]/90 px-3.5 py-2.5 text-sm text-white placeholder:text-[#5F7398] focus:border-[#00A8FF] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="auth-org"
                          className="block text-xs font-medium text-[#93A6C7]"
                        >
                          Company / Org (Optional)
                        </label>
                        <input
                          id="auth-org"
                          disabled={mode !== "register"}
                          tabIndex={mode === "register" ? 0 : -1}
                          value={organization}
                          onChange={(e) => setOrganization(e.target.value)}
                          placeholder="e.g. Acme LLC"
                          className="mt-1.5 w-full rounded-md border border-[rgba(130,170,255,0.24)] bg-[#02050B]/90 px-3.5 py-2.5 text-sm text-white placeholder:text-[#5F7398] focus:border-[#00A8FF] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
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
                      className="mt-1.5 w-full rounded-md border border-[rgba(130,170,255,0.24)] bg-[#02050B]/90 px-3.5 py-2.5 text-sm text-white placeholder:text-[#5F7398] focus:border-[#00A8FF] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-[#93A6C7]"
                    >
                      Password *{" "}
                      {mode === "register" && (
                        <span className="text-[11px] text-[#5F7398]">
                          (minimum 8 characters)
                        </span>
                      )}
                    </label>
                    <div className="relative mt-1.5">
                      <input
                        id="auth-password"
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={mode === "register" ? 8 : 1}
                        autoComplete={
                          mode === "login" ? "current-password" : "new-password"
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full rounded-md border border-[rgba(130,170,255,0.24)] bg-[#02050B]/90 py-2.5 pl-3.5 pr-11 text-sm text-white placeholder:text-[#5F7398] focus:border-[#00A8FF] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-[#93A6C7] transition-colors hover:bg-[#081C38] hover:text-[#00A8FF]"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || oauthRedirecting !== null}
                    className="ja-btn font-mono-code inline-flex w-full items-center justify-center gap-2 rounded-md bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-5 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-white shadow-[0_10px_30px_-8px_rgba(8,124,255,0.45)] hover:opacity-95 disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {mode === "login" ? "Signing In..." : "Creating Account..."}
                      </>
                    ) : (
                      <>
                        {mode === "login"
                          ? "Sign In to Workspace"
                          : "Create Account & Enter"}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  <p className="pt-1 text-center text-[11px] leading-relaxed text-[#93A6C7]">
                    Creating an account or uploading documents organizes records for review and{" "}
                    <strong className="font-semibold text-white">
                      does not establish an attorney-client relationship
                    </strong>{" "}
                    until an attorney formally accepts engagement.
                  </p>
                </div>
              </form>
            </div>
          </div>
        </div>
      </main>

      {/* Footer matching MarketingLanding & AppShell */}
      <footer className="relative z-10 border-t border-[rgba(130,170,255,0.14)] bg-[#02050B]/80">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-6 py-4 text-[11.5px] text-[#5F7398] md:px-12">
          <span className="font-mono-code uppercase tracking-[0.08em]">
            lawoffice.tech · Pinnacle Collective
          </span>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/#legal-terms" className="text-[#93A6C7] hover:text-[#00A8FF]">
              Terms
            </Link>
            <Link href="/#legal-privacy" className="text-[#93A6C7] hover:text-[#00A8FF]">
              Privacy
            </Link>
            <Link href="/start" className="text-[#93A6C7] hover:text-[#00A8FF]">
              Guided Case Intake &rarr;
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
