"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, X } from "lucide-react";
import type {
  LinkedOAuthAccount,
  OAuthProviderId,
  OAuthProviderPublicInfo,
  UserAccount,
} from "@/lib/domain/types";
import { OAuthProviderIcon } from "@/components/auth/OAuthProviderIcon";

export interface SettingsMessage {
  tone: "good" | "bad";
  text: string;
}

interface ClientSettingsModalProps {
  user: UserAccount;
  /** Result of connecting a sign-in account, shown when the provider sends them back. */
  connectionMessage?: SettingsMessage;
  onClose: () => void;
  onUserUpdated: (next: UserAccount) => void;
}

const NO_CONNECTION = "Could not reach the server. Check your connection and try again.";

function detailsFrom(user: UserAccount) {
  return {
    fullName: user.fullName,
    email: user.email,
    phone: user.phone ?? "",
    address: user.address ?? "",
  };
}

async function patchAccount(
  body: Record<string, string | null>
): Promise<{ user?: UserAccount; error?: string }> {
  try {
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.user) return { user: data.user };
    return { error: data.error || "Could not save your changes. Please try again." };
  } catch {
    return { error: NO_CONNECTION };
  }
}

function Message({ message }: { message: SettingsMessage | null }) {
  if (!message) return null;
  const Icon = message.tone === "good" ? CheckCircle2 : AlertTriangle;
  return (
    <p
      role={message.tone === "good" ? "status" : "alert"}
      className={`cp-notice ${message.tone}`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span>{message.text}</span>
    </p>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="cp-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function ClientSettingsModal({
  user,
  connectionMessage,
  onClose,
  onUserUpdated,
}: ClientSettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hasPassword = user.hasPassword !== false;

  const [details, setDetails] = useState(() => detailsFrom(user));
  const [emailPassword, setEmailPassword] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsMessage, setDetailsMessage] = useState<SettingsMessage | null>(null);

  const [providers, setProviders] = useState<OAuthProviderPublicInfo[] | null>(null);
  const [linked, setLinked] = useState<LinkedOAuthAccount[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [removing, setRemoving] = useState<OAuthProviderId | null>(null);
  const [linkMessage, setLinkMessage] = useState<SettingsMessage | null>(
    connectionMessage ?? null
  );

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<SettingsMessage | null>(null);

  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const saved = detailsFrom(user);
  const emailChanged =
    details.email.trim().toLowerCase() !== saved.email.toLowerCase();
  const detailsDirty =
    emailChanged ||
    details.fullName !== saved.fullName ||
    details.phone !== saved.phone ||
    details.address !== saved.address;
  const dirty =
    detailsDirty || Boolean(currentPassword || newPassword || confirmPassword);

  // showModal keeps focus inside and makes the page behind it inert. Closing in
  // a layout effect runs before removal, so focus returns to where it was.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      dialog?.close();
    };
  }, []);

  function loadConnections() {
    setLoadFailed(false);
    fetch("/api/auth/oauth/links")
      .then((res) => {
        if (!res.ok) throw new Error("links unavailable");
        return res.json();
      })
      .then((data) => {
        setProviders(data.providers ?? []);
        setLinked(data.linked ?? []);
      })
      .catch(() => setLoadFailed(true));
  }
  useEffect(loadConnections, []);

  function requestClose() {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function setDetail(key: keyof typeof details, value: string) {
    setDetails((d) => ({ ...d, [key]: value }));
    setDetailsMessage(null);
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setSavingDetails(true);
    setDetailsMessage(null);
    const result = await patchAccount({
      fullName: details.fullName,
      phone: details.phone.trim() || null,
      address: details.address.trim() || null,
      ...(emailChanged && {
        email: details.email,
        ...(hasPassword && { currentPassword: emailPassword }),
      }),
    });
    setSavingDetails(false);
    if (!result.user) {
      setDetailsMessage({ tone: "bad", text: result.error! });
      return;
    }
    onUserUpdated(result.user);
    setDetails(detailsFrom(result.user));
    setEmailPassword("");
    setConfirmDiscard(false);
    setDetailsMessage({
      tone: "good",
      text: emailChanged
        ? `Saved. Use ${result.user.email} the next time you sign in.`
        : "Your details are saved.",
    });
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ tone: "bad", text: "The new passwords don't match." });
      return;
    }
    setSavingPassword(true);
    setPasswordMessage(null);
    const result = await patchAccount({ currentPassword, newPassword });
    setSavingPassword(false);
    if (!result.user) {
      setPasswordMessage({ tone: "bad", text: result.error! });
      return;
    }
    onUserUpdated(result.user);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setConfirmDiscard(false);
    setPasswordMessage({
      tone: "good",
      text: "Password saved. Any other devices have been signed out.",
    });
  }

  async function disconnect(provider: OAuthProviderPublicInfo) {
    setRemoving(provider.id);
    setLinkMessage(null);
    try {
      const res = await fetch("/api/auth/oauth/links", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: provider.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setLinked(data.linked ?? []);
        setLinkMessage({ tone: "good", text: `${provider.name} is disconnected.` });
      } else {
        setLinkMessage({
          tone: "bad",
          text: data.error || `Could not disconnect ${provider.name}. Please try again.`,
        });
      }
    } catch {
      setLinkMessage({ tone: "bad", text: NO_CONNECTION });
    }
    setRemoving(null);
  }

  // Only offer what works: accounts already connected, and providers that are set up.
  const shownProviders = (providers ?? []).filter(
    (p) => p.enabled || linked.some((l) => l.provider === p.id)
  );
  const passwordType = showPasswords ? "text" : "password";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="cp-settings-title"
      className="lot-modal cp-settings"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        requestClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="cp-settings-body">
        <header className="cp-settings-head">
          <h2 id="cp-settings-title">Account Settings</h2>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close settings"
            className="cp-icon-btn"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {confirmDiscard && dirty && (
          <div role="alert" className="cp-notice warn">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>You have changes that aren&rsquo;t saved.</span>
            <button type="button" onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </button>
            <button type="button" onClick={onClose}>
              Discard
            </button>
          </div>
        )}

        <form onSubmit={saveDetails} aria-labelledby="cp-settings-details">
          <h3 id="cp-settings-details">Your details</h3>
          <div className="cp-field-grid">
            <Field id="cp-name" label="Account name">
              <input
                id="cp-name"
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                value={details.fullName}
                onChange={(e) => setDetail("fullName", e.target.value)}
                className="lot-input"
              />
            </Field>
            <Field id="cp-phone" label="Phone number">
              <input
                id="cp-phone"
                type="tel"
                maxLength={40}
                autoComplete="tel"
                value={details.phone}
                onChange={(e) => setDetail("phone", e.target.value)}
                className="lot-input"
              />
            </Field>
            <Field id="cp-email" label="Email" hint="You sign in with this address.">
              <input
                id="cp-email"
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                aria-describedby="cp-email-hint"
                value={details.email}
                onChange={(e) => setDetail("email", e.target.value)}
                className="lot-input"
              />
            </Field>
            {emailChanged && hasPassword && (
              <Field
                id="cp-email-password"
                label="Current password"
                hint="Needed to change your email."
              >
                <input
                  id="cp-email-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  aria-describedby="cp-email-password-hint"
                  value={emailPassword}
                  onChange={(e) => setEmailPassword(e.target.value)}
                  className="lot-input"
                />
              </Field>
            )}
            <Field id="cp-address" label="Address">
              <textarea
                id="cp-address"
                rows={3}
                maxLength={300}
                autoComplete="street-address"
                value={details.address}
                onChange={(e) => setDetail("address", e.target.value)}
                className="lot-input"
              />
            </Field>
          </div>
          <Message message={detailsMessage} />
          <button
            type="submit"
            disabled={savingDetails || !detailsDirty}
            className="lot-btn lot-btn-primary cp-btn-lg"
          >
            {savingDetails ? "Saving..." : "Save details"}
          </button>
        </form>

        <section aria-labelledby="cp-settings-links">
          <h3 id="cp-settings-links">Social sign-in</h3>
          <p className="cp-quiet">
            Connect an account to sign in without typing your password.
          </p>
          <Message message={linkMessage} />
          {loadFailed ? (
            <p className="cp-quiet">
              Could not load your connections.{" "}
              <button type="button" onClick={loadConnections} className="cp-link">
                Try again
              </button>
            </p>
          ) : !providers ? (
            <p role="status" className="cp-quiet">
              Loading your connections...
            </p>
          ) : shownProviders.length === 0 ? (
            <p className="cp-quiet cp-empty-note">
              Social sign-in isn&rsquo;t available on this site yet.
            </p>
          ) : (
            <ul className="cp-connections">
              {shownProviders.map((provider) => {
                const account = linked.find((l) => l.provider === provider.id);
                return (
                  <li key={provider.id}>
                    <OAuthProviderIcon
                      provider={provider.id}
                      className="h-5 w-5 shrink-0"
                    />
                    <div>
                      <strong>{provider.name}</strong>
                      <span className={account ? "good" : undefined}>
                        {account
                          ? account.providerEmail
                            ? `Connected as ${account.providerEmail}`
                            : "Connected"
                          : "Not connected"}
                      </span>
                    </div>
                    {account ? (
                      <button
                        type="button"
                        disabled={removing !== null}
                        onClick={() => void disconnect(provider)}
                        aria-label={`Disconnect ${provider.name}`}
                        className="lot-btn lot-btn-ghost lot-btn-sm"
                      >
                        {removing === provider.id && (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        )}
                        Disconnect
                      </button>
                    ) : (
                      <button
                        type="button"
                        // Connecting leaves the page, which would lose unsaved edits.
                        onClick={() =>
                          dirty
                            ? setLinkMessage({
                                tone: "bad",
                                text: "Save or undo your other changes first.",
                              })
                            : window.location.assign(
                                `/api/auth/oauth/${provider.id}?intent=link&next=/portal`
                              )
                        }
                        aria-label={`Connect ${provider.name}`}
                        className="lot-btn lot-btn-ghost lot-btn-sm"
                      >
                        Connect
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <form onSubmit={savePassword} aria-labelledby="cp-settings-password">
          <h3 id="cp-settings-password">
            {hasPassword ? "Change password" : "Set a password"}
          </h3>
          {/* Lets password managers match the new password to the account. */}
          <input
            type="text"
            autoComplete="username"
            value={user.email}
            readOnly
            hidden
          />
          <div className="cp-field-grid">
            {hasPassword && (
              <Field id="cp-current-password" label="Current password">
                <input
                  id="cp-current-password"
                  type={passwordType}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="lot-input"
                />
              </Field>
            )}
            <Field
              id="cp-new-password"
              label="New password"
              hint="At least 8 characters."
            >
              <input
                id="cp-new-password"
                type={passwordType}
                required
                minLength={8}
                maxLength={256}
                autoComplete="new-password"
                aria-describedby="cp-new-password-hint"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="lot-input"
              />
            </Field>
            <Field id="cp-confirm-password" label="Confirm new password">
              <input
                id="cp-confirm-password"
                type={passwordType}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="lot-input"
              />
            </Field>
          </div>
          <label className="cp-check">
            <input
              type="checkbox"
              checked={showPasswords}
              onChange={(e) => setShowPasswords(e.target.checked)}
            />
            Show passwords
          </label>
          <Message message={passwordMessage} />
          <button
            type="submit"
            disabled={savingPassword || !newPassword || !confirmPassword}
            className="lot-btn lot-btn-primary cp-btn-lg"
          >
            {savingPassword
              ? "Saving..."
              : hasPassword
              ? "Change password"
              : "Set password"}
          </button>
        </form>
      </div>
    </dialog>
  );
}
