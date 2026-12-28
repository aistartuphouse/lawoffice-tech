"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import type { OAuthProviderPublicInfo } from "@/lib/domain/types";
import { openContact } from "@/components/shell/SiteFooter";
import { GoldRule } from "@/components/ui/Brand";
import { BrandLockup } from "@/components/ui/PortalPrimitives";
import { OAuthProviderIcon } from "./OAuthProviderIcon";
import "./auth.css";

type AuthMode = "login" | "register";

interface AuthScreenProps {
  nextPath?: string;
  providers?: OAuthProviderPublicInfo[];
  initialError?: string;
  /** How this person signed in last time, when they let us remember it. */
  lastUsed?: string;
}

export function AuthScreen({
  nextPath = "/portal",
  providers = [],
  initialError,
  lastUsed,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [organization, setOrganization] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError || null);

  // Visitors are offered only sign-ins that work. While developing, the ones still
  // missing their keys are shown too and say what they need. A retired one stays
  // reachable for people who already use it.
  const offered = providers.filter((p) => (p.enabled || p.setupHint) && !p.retired);
  const retired = providers.filter((p) => p.enabled && p.retired);
  const registering = mode === "register";

  function changeMode(next: AuthMode) {
    setMode(next);
    setError(null);
  }

  function continueWith(provider: OAuthProviderPublicInfo) {
    if (provider.setupHint) {
      setError(provider.setupHint);
      return;
    }
    setError(null);
    setBusy(provider.id);
    window.location.assign(
      `/api/auth/oauth/${provider.id}?next=${encodeURIComponent(nextPath)}`
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy("email");
    try {
      const res = await fetch(registering ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          registering ? { email, password, fullName, organization } : { email, password }
        ),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(
          data.error ||
            (registering
              ? "We couldn't create your account. Please try again."
              : "We couldn't sign you in. Please try again.")
        );
        setBusy(null);
        return;
      }
      // Full browser navigation ensures the new HttpOnly session cookie is sent
      // cleanly and bypasses any cached unauthenticated /portal -> /login redirect.
      window.location.assign(nextPath);
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
      setBusy(null);
    }
  }

  return (
    <div className="lot-scope lot-auth">
      <header className="lg-bar">
        <Link href="/" aria-label="lawoffice.tech home">
          <BrandLockup size="md" />
        </Link>
      </header>

      <main className="lot-auth-main">
        <div>
          <h1>{registering ? "Create your account" : "Sign in"}</h1>
          <GoldRule />
        </div>

        <div className="lot-auth-modes">
          <button type="button" aria-pressed={!registering} onClick={() => changeMode("login")}>
            Sign In
          </button>
          <button type="button" aria-pressed={registering} onClick={() => changeMode("register")}>
            Create Account
          </button>
        </div>

        {error && (
          <p role="alert" className="cp-notice bad">
            {error}
          </p>
        )}

        {offered.length > 0 && (
          <div className="lot-auth-social">
            {offered.map((provider) => (
              <button
                key={provider.id}
                type="button"
                disabled={busy !== null}
                onClick={() => continueWith(provider)}
              >
                {busy === provider.id ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <OAuthProviderIcon provider={provider.id} className="h-5 w-5" />
                )}
                Continue with {provider.name}
                {lastUsed === provider.id && <small>Last used</small>}
              </button>
            ))}
            <p>
              <span>{lastUsed === "email" ? "or use your email, like last time" : "or use your email"}</span>
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="sh-form">
          {registering && (
            <>
              <label htmlFor="auth-fullname">
                Full name
                <input
                  id="auth-fullname"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="lot-input"
                />
              </label>
              <label htmlFor="auth-org">
                Company, if this is for a business
                <input
                  id="auth-org"
                  autoComplete="organization"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  className="lot-input"
                />
              </label>
            </>
          )}
          <label htmlFor="auth-email">
            Email
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="lot-input"
            />
          </label>
          <div className="lot-auth-password">
            <label htmlFor="auth-password">
              {registering ? "Password, at least 8 characters" : "Password"}
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={registering ? 8 : 1}
                autoComplete={registering ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="lot-input"
              />
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
          <button type="submit" disabled={busy !== null} className="lot-btn lot-btn-primary at-btn">
            {busy === "email" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {registering ? "Create My Account" : "Sign In to My Account"}
          </button>
        </form>

        {registering ? (
          <p className="lot-auth-note">
            By creating an account you agree to our{" "}
            <Link href="/legal">Terms &amp; Privacy Policy</Link>. An account does not create an
            attorney-client relationship.
          </p>
        ) : (
          <>
            <details className="lot-auth-note">
              <summary>Trouble signing in?</summary>
              <p>
                If you forgot your password,{" "}
                <button type="button" onClick={openContact}>
                  contact us
                </button>{" "}
                and we will help you get back in.
              </p>
              {retired.map((provider) => (
                <p key={provider.id}>
                  If you have always signed in with {provider.name},{" "}
                  <button type="button" disabled={busy !== null} onClick={() => continueWith(provider)}>
                    continue with {provider.name}
                  </button>
                  , then set a password in Account Settings.
                </p>
              ))}
            </details>
            <Link href="/start" className="lot-auth-start">
              New here? Start your case
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </>
        )}
      </main>
    </div>
  );
}
