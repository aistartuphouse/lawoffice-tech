"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { openContact } from "@/components/shell/SiteFooter";
import { GoldRule } from "@/components/ui/Brand";
import { BrandLockup } from "@/components/ui/PortalPrimitives";
import { PasswordField } from "./PasswordField";
import "./auth.css";

/** The sheet every sign-in page sits on. */
export function AuthSheet({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="lot-scope lot-auth">
      <header className="lg-bar">
        <Link href="/" aria-label="lawoffice.tech home">
          <BrandLockup size="md" />
        </Link>
      </header>
      <main className="lot-auth-main">
        <div>
          <h1>{title}</h1>
          <GoldRule />
        </div>
        {children}
      </main>
    </div>
  );
}

const ContactLink = () => (
  <button type="button" onClick={openContact}>
    contact us
  </button>
);

async function send(url: string, body: unknown): Promise<{ delivery?: string; error?: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { delivery?: string; error?: string };
    return res.ok ? { delivery: data.delivery } : { error: data.error || "That didn't work. Please try again." };
  } catch {
    return { error: "We couldn't reach the server. Check your connection and try again." };
  }
}

export function ForgotPassword({ email: typed, onBack }: { email: string; onBack: () => void }) {
  const [email, setEmail] = useState(typed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<string>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send("/api/auth/password/forgot", { email });
    setBusy(false);
    if (result.error) setError(result.error);
    else setDelivery(result.delivery);
  }

  return (
    <AuthSheet title="Reset your password">
      {error && (
        <p role="alert" className="cp-notice bad">
          {error}
        </p>
      )}
      {delivery === "on" ? (
        <p role="status" className="lot-auth-note">
          If an account uses {email}, a link to choose a new password is on its way. It works for an hour. If
          nothing arrives, check your spam folder or <ContactLink />.
        </p>
      ) : delivery ? (
        <p role="status" className="lot-auth-note">
          We can&apos;t email reset links right now. Please <ContactLink /> and we will help you get back in.
        </p>
      ) : (
        <form onSubmit={submit} className="sh-form">
          <p className="lot-auth-note">Enter the email you sign in with and we will send you a link.</p>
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
          <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Email Me a Link
          </button>
        </form>
      )}
      <BackToSignIn onBack={onBack} />
    </AuthSheet>
  );
}

/** Never shows or confirms an address: that would tell a stranger who has an account. */
export function ForgotEmail({ onBack }: { onBack: () => void }) {
  return (
    <AuthSheet title="Find your email">
      <ul className="lot-auth-tips">
        <li>Search your inboxes for messages from LawOffice.tech. The address they came to is the one you use.</li>
        <li>If you signed up with Google, Apple or another service, use that button to sign in.</li>
        <li>
          If you&apos;re still stuck, <ContactLink /> with your name and phone number. We will check it&apos;s you before
          we help.
        </li>
      </ul>
      <BackToSignIn onBack={onBack} />
    </AuthSheet>
  );
}

function BackToSignIn({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className="lot-auth-start">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to sign in
    </button>
  );
}

/** Where the emailed link leads. */
export function ResetPassword() {
  const token = useRef("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!window.location.hash) return;
    token.current = window.location.hash.slice(1);
    // Not left behind in the address bar or the history.
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send("/api/auth/password/reset", { token: token.current, password });
    setBusy(false);
    if (result.error) setError(result.error);
    else setDone(true);
  }

  return (
    <AuthSheet title={done ? "Password changed" : "Choose a new password"}>
      {error && (
        <p role="alert" className="cp-notice bad">
          {error}
        </p>
      )}
      {done ? (
        <p role="status" className="lot-auth-note">
          You were signed out everywhere. Sign in with your new password.
        </p>
      ) : (
        <form onSubmit={submit} className="sh-form">
          <PasswordField isNew value={password} onChange={setPassword} />
          <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save New Password
          </button>
        </form>
      )}
      <Link href="/login" className="lot-auth-start">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {done ? "Go to sign in" : "Back to sign in"}
      </Link>
    </AuthSheet>
  );
}
