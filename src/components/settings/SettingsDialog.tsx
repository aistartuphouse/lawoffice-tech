"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import type {
  LinkedOAuthAccount,
  OAuthProviderId,
  OAuthProviderPublicInfo,
  UserAccount,
  UserPreferences,
} from "@/lib/domain/types";
import { Dialog } from "@/components/ui/Dialog";
import { HireAttorneyDialog } from "@/components/client/HireAttorneyDialog";
import { ATTORNEY_TAB_OPTIONS, THEMES } from "@/lib/auth/preferences";
import { ENGAGEMENT_NOTE, PRICING_NOTE, formatPlanPrice, type AccountLevel, type PlanTerms } from "@/lib/billing/plans";
import { resizeAvatar } from "@/lib/client/avatar";
import {
  addressProblem,
  EMPTY_ADDRESS,
  formatAddress,
  parseAddress,
  US_STATES,
  type PostalAddress,
} from "@/lib/text/address";
import { formatDay } from "@/lib/client/case-overview";
import { formatTimestampDay } from "@/lib/attorney/practice";
import { OAuthProviderIcon } from "@/components/auth/OAuthProviderIcon";

export interface SettingsMessage {
  tone: "good" | "bad";
  text: string;
}

interface SettingsDialogProps {
  user: UserAccount;
  /** Result of connecting a sign-in account, shown when the provider sends them back. */
  connectionMessage?: SettingsMessage;
  onClose: () => void;
  onUserUpdated: (next: UserAccount) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<boolean>;
}

const NO_CONNECTION = "Could not reach the server. Check your connection and try again.";

function detailsFrom(user: UserAccount) {
  return {
    fullName: user.fullName,
    organization: user.organization ?? "",
    email: user.email,
    phone: user.phone ?? "",
    address: parseAddress(user.address) ?? EMPTY_ADDRESS,
  };
}

async function patchAccount(
  body: Record<string, string | PostalAddress | null>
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
  wide = false,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  /** Takes the whole row. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`cp-field${wide ? " wide" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

/** One settings window for everyone, whatever their role. */
export function SettingsDialog({
  user,
  connectionMessage,
  onClose,
  onUserUpdated,
  onUpdatePreferences,
}: SettingsDialogProps) {
  const hasPassword = user.hasPassword !== false;
  const isPractice = user.role !== "client";

  const [leaving, setLeaving] = useState(false);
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

  const saved = detailsFrom(user);
  const emailChanged =
    details.email.trim().toLowerCase() !== saved.email.toLowerCase();
  const detailsDirty =
    emailChanged ||
    details.fullName !== saved.fullName ||
    details.organization !== saved.organization ||
    details.phone !== saved.phone ||
    formatAddress(details.address) !== formatAddress(saved.address);
  const dirty =
    detailsDirty || Boolean(currentPassword || newPassword || confirmPassword);

  // Leaving the site by accident shouldn't lose what was typed.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // A new connection result can arrive while the page is already open.
  useEffect(() => {
    if (connectionMessage) setLinkMessage(connectionMessage);
  }, [connectionMessage]);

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

  function setDetail(key: Exclude<keyof typeof details, "address">, value: string) {
    setDetails((d) => ({ ...d, [key]: value }));
    setDetailsMessage(null);
  }
  function setAddress(key: keyof PostalAddress, value: string) {
    setDetails((d) => ({ ...d, address: { ...d.address, [key]: value } }));
    setDetailsMessage(null);
  }
  /** An address saved before it had separate fields. */
  const olderAddress = parseAddress(user.address) ? undefined : user.address;
  const addressNeeded = formatAddress(details.address) !== "";

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    const problem = addressProblem(details.address);
    if (problem) {
      setDetailsMessage({ tone: "bad", text: problem });
      return;
    }
    setSavingDetails(true);
    setDetailsMessage(null);
    const result = await patchAccount({
      fullName: details.fullName,
      organization: details.organization.trim() || null,
      phone: details.phone.trim() || null,
      // An older address stays as it is until a new one is entered.
      ...((addressNeeded || !olderAddress) && { address: addressNeeded ? details.address : null }),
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
    (p) => (p.enabled && !p.retired) || linked.some((l) => l.provider === p.id)
  );
  const passwordType = showPasswords ? "text" : "password";

  return (
    <Dialog
      title="Account Settings"
      className="set-dialog"
      busy={savingDetails || savingPassword}
      onClose={() => (dirty ? setLeaving(true) : onClose())}
    >
      {leaving && dirty && (
        <Dialog title="Leave without saving?" onClose={() => setLeaving(false)}>
          <p className="ad-dialog-text">Your changes haven&apos;t been saved.</p>
          <div className="ad-dialog-actions">
            <button type="button" onClick={() => setLeaving(false)} className="lot-btn lot-btn-ghost at-btn">
              Keep editing
            </button>
            <button type="button" onClick={onClose} className="lot-btn lot-btn-primary at-btn">
              Leave
            </button>
          </div>
        </Dialog>
      )}
      <div className="set-page">
        <form onSubmit={saveDetails} aria-labelledby="cp-settings-details">
          <h3 id="cp-settings-details">Your details</h3>
          <AvatarField user={user} onUserUpdated={onUserUpdated} />
          <div className="cp-field-grid">
            <Field id="cp-name" label="Name">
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
            <Field
              id="cp-company"
              label={isPractice ? "Law firm or company" : "Company (if this is for a business)"}
            >
              <input
                id="cp-company"
                maxLength={160}
                autoComplete="organization"
                value={details.organization}
                onChange={(e) => setDetail("organization", e.target.value)}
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
          </div>
          <fieldset className="set-address">
            <legend>Address</legend>
            {olderAddress && (
              <p className="cp-quiet">
                On file: {olderAddress.replace(/\n/g, ", ")}. Enter it again below to update it.
              </p>
            )}
            <div className="cp-field-grid">
              <Field id="cp-address-1" label="Street address, line 1" wide>
                <input
                  id="cp-address-1"
                  maxLength={100}
                  required={addressNeeded}
                  autoComplete="address-line1"
                  value={details.address.line1}
                  onChange={(e) => setAddress("line1", e.target.value)}
                  className="lot-input"
                />
              </Field>
              <Field id="cp-address-2" label="Street address, line 2 (optional)" wide>
                <input
                  id="cp-address-2"
                  maxLength={100}
                  autoComplete="address-line2"
                  value={details.address.line2}
                  onChange={(e) => setAddress("line2", e.target.value)}
                  className="lot-input"
                />
              </Field>
              <Field id="cp-city" label="City" wide>
                <input
                  id="cp-city"
                  maxLength={60}
                  required={addressNeeded}
                  autoComplete="address-level2"
                  value={details.address.city}
                  onChange={(e) => setAddress("city", e.target.value)}
                  className="lot-input"
                />
              </Field>
              <Field id="cp-state" label="State">
                <select
                  id="cp-state"
                  required={addressNeeded}
                  autoComplete="address-level1"
                  value={details.address.state}
                  onChange={(e) => setAddress("state", e.target.value)}
                  className="lot-input"
                >
                  <option value="">Choose a state</option>
                  {US_STATES.map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="cp-zip" label="ZIP code">
                <input
                  id="cp-zip"
                  inputMode="numeric"
                  maxLength={10}
                  required={addressNeeded}
                  pattern="\d{5}(-\d{4})?"
                  title="5 digits, such as 94105"
                  autoComplete="postal-code"
                  value={details.address.zip}
                  onChange={(e) => setAddress("zip", e.target.value)}
                  className="lot-input"
                />
              </Field>
            </div>
          </fieldset>
          <Message message={detailsMessage} />
          <button
            type="submit"
            disabled={savingDetails || !detailsDirty}
            className="lot-btn lot-btn-primary cp-btn-lg"
          >
            {savingDetails ? "Saving..." : "Save details"}
          </button>
        </form>

        {user.role === "client" && <BillingSection />}

        {(loadFailed || linkMessage || shownProviders.length > 0) && (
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
                                `/api/auth/oauth/${provider.id}?intent=link&next=/portal%3Fsettings%3D1`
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
        )}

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

        <SessionsSection />

        <PreferencesSection
          user={user}
          isPractice={isPractice}
          onUpdatePreferences={onUpdatePreferences}
        />
      </div>
    </Dialog>
  );
}

/* ---------- Photo ---------- */

function AvatarField({
  user,
  onUserUpdated,
}: {
  user: UserAccount;
  onUserUpdated: (next: UserAccount) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<SettingsMessage | null>(null);

  async function save(avatarDataUrl: string | null) {
    setBusy(true);
    setMessage(null);
    const result = await patchAccount({ avatarDataUrl });
    setBusy(false);
    if (result.user) onUserUpdated(result.user);
    else setMessage({ tone: "bad", text: "Your photo wasn't saved. Please try again." });
  }

  return (
    <div className="set-avatar">
      <span className="lot-avatar">
        {user.avatarDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatarDataUrl} alt="" />
        ) : (
          user.fullName.slice(0, 1).toUpperCase()
        )}
      </span>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        aria-label="Choose a photo"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          resizeAvatar(file).then(save, () =>
            setMessage({ tone: "bad", text: "That picture couldn't be read. Try another one." })
          );
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => fileRef.current?.click()}
        className="lot-btn lot-btn-ghost at-btn"
      >
        {busy ? "Saving…" : user.avatarDataUrl ? "Change photo" : "Add a photo"}
      </button>
      {user.avatarDataUrl && (
        <button type="button" disabled={busy} onClick={() => void save(null)} className="cp-link">
          Remove
        </button>
      )}
      <Message message={message} />
    </div>
  );
}

/* ---------- Billing ---------- */

interface Billing {
  checkoutReady: boolean;
  /** The level an administrator set. */
  given?: AccountLevel;
  subscription?: {
    planId: string;
    /** As agreed when it was bought. */
    terms?: PlanTerms;
    paymentStatus?: "paid" | "failed" | "action_required";
    status: string;
    currentPeriodEnd?: string;
    cancelAtPeriodEnd: boolean;
    canManage: boolean;
  };
  requests: Array<{ id: string; name: string; priceCents: number; status: string; createdAt: string }>;
}

const REQUEST_STATUS: Record<string, string> = {
  requested: "Requested, not charged",
  checkout_started: "Payment not finished",
  paid: "Paid",
  cancelled: "Cancelled",
};

function BillingSection() {
  const [billing, setBilling] = useState<Billing | null>(null);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const [hiring, setHiring] = useState(false);

  function load() {
    setFailed(false);
    fetch("/api/billing", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then(setBilling)
      .catch(() => setFailed(true));
  }
  useEffect(load, []);

  async function manage() {
    setOpening(true);
    setMessage(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (res.ok && data.url) {
        window.location.assign(data.url);
        return;
      }
      setMessage({ tone: "bad", text: data.error || "Billing couldn't be opened. Please try again." });
    } catch {
      setMessage({ tone: "bad", text: NO_CONNECTION });
    }
    setOpening(false);
  }

  const sub = billing?.subscription;
  const plan = sub?.terms;
  const live = Boolean(sub && sub.status !== "canceled" && sub.status !== "incomplete_expired");
  return (
    <section id="billing" aria-labelledby="cp-settings-billing">
      <h3 id="cp-settings-billing">Billing</h3>
      {failed ? (
        <p className="cp-quiet">
          We couldn&rsquo;t load your billing.{" "}
          <button type="button" onClick={load} className="cp-link">
            Try again
          </button>
        </p>
      ) : !billing ? (
        <p role="status" className="cp-quiet">
          Loading your billing...
        </p>
      ) : (
        <>
          {billing.given && (
            <p>
              Your level is <strong>{billing.given.name}</strong>. Your legal team set it, and it doesn&rsquo;t change
              what you pay.
            </p>
          )}
          {live && plan ? (
            <p>
              <strong>{plan.name}</strong>, {formatPlanPrice(plan)} per month.{" "}
              {sub!.paymentStatus === "action_required"
                ? "Your bank wants you to approve the last payment. Open billing to finish it."
                : sub!.status === "past_due" || sub!.status === "unpaid" || sub!.paymentStatus === "failed"
                ? "Your last payment didn't go through. Please update your payment method."
                : sub!.currentPeriodEnd &&
                  (sub!.cancelAtPeriodEnd
                    ? `Ends ${formatDay(sub!.currentPeriodEnd, { alwaysYear: true })}.`
                    : `Renews ${formatDay(sub!.currentPeriodEnd, { alwaysYear: true })}.`)}
            </p>
          ) : (
            <p className="cp-quiet">You don&rsquo;t have a paid plan. {PRICING_NOTE}</p>
          )}
          {live && plan && (
            <details>
              <summary>What your plan covers</summary>
              <p>{plan.summary}</p>
              <ul>
                {plan.included.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
              {plan.notIncluded && <p>{plan.notIncluded}</p>}
              <p>{ENGAGEMENT_NOTE}</p>
            </details>
          )}
          {live && sub!.canManage ? (
            <button
              type="button"
              disabled={opening}
              onClick={() => void manage()}
              className="lot-btn lot-btn-primary cp-btn-lg"
            >
              {opening ? "Opening..." : "Change plan, card or cancel"}
            </button>
          ) : (
            !live && (
              <button
                type="button"
                onClick={() => setHiring(true)}
                className="lot-btn lot-btn-primary cp-btn-lg"
              >
                Hire an attorney
              </button>
            )
          )}
          <Message message={message} />
          {billing.requests.length > 0 && (
            <>
              <h4>History</h4>
              <ul className="set-list">
                {billing.requests.map((r) => (
                  <li key={r.id}>
                    <span>{r.name}</span>
                    <span>{formatTimestampDay(r.createdAt)}</span>
                    <span>${r.priceCents / 100}</span>
                    <span>{REQUEST_STATUS[r.status] ?? r.status}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {hiring && (
        <HireAttorneyDialog
          onClose={() => {
            setHiring(false);
            load();
          }}
        />
      )}
    </section>
  );
}

/* ---------- Other devices ---------- */

function SessionsSection() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  async function revoke() {
    setBusy(true);
    try {
      const res = await fetch("/api/auth/sessions/revoke-others", { method: "POST" });
      setMessage(
        res.ok
          ? { tone: "good", text: "Every other device is signed out." }
          : { tone: "bad", text: "Other devices weren't signed out. Please try again." }
      );
    } catch {
      setMessage({ tone: "bad", text: NO_CONNECTION });
    }
    setBusy(false);
  }
  return (
    <section aria-labelledby="cp-settings-sessions">
      <h3 id="cp-settings-sessions">Other devices</h3>
      <p className="cp-quiet">Lost a phone, or used a shared computer? Sign out everywhere but here.</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void revoke()}
        className="lot-btn lot-btn-ghost cp-btn-lg"
      >
        {busy ? "Signing out..." : "Sign out other devices"}
      </button>
      <Message message={message} />
    </section>
  );
}

/* ---------- Preferences ---------- */

function PreferencesSection({
  user,
  isPractice,
  onUpdatePreferences,
}: {
  user: UserAccount;
  isPractice: boolean;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<boolean>;
}) {
  const prefs = user.preferences ?? {};
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const save = async (patch: Partial<UserPreferences>) => {
    setSaved(false);
    const ok = await onUpdatePreferences(patch);
    setFailed(!ok);
    setSaved(ok);
  };
  const toggle = (
    key: "reducedMotion" | "steveQuiet" | "steveEmailReminders",
    label: string,
    detail?: string
  ) => (
    <label className="cp-check set-toggle">
      <input
        type="checkbox"
        checked={Boolean(prefs[key])}
        onChange={(e) => void save({ [key]: e.target.checked })}
      />
      <span>
        {label}
        {detail && <small>{detail}</small>}
      </span>
    </label>
  );
  return (
    <section aria-labelledby="cp-settings-prefs">
      <h3 id="cp-settings-prefs">Preferences</h3>
      <p className="cp-quiet" role="status">
        {saved ? "Saved. Your choices follow your account." : "Changes here are saved right away."}
      </p>
      <div className="set-prefs">
        <fieldset className="set-choice">
          <legend>Theme</legend>
          {THEMES.map((t) => (
            <label key={t.id} className={`set-theme ${t.id}`}>
              <input
                type="radio"
                name="theme"
                value={t.id}
                checked={(prefs.theme ?? "midnight") === t.id}
                onChange={() => void save({ theme: t.id })}
              />
              <i aria-hidden="true">
                <b />
                <b />
                <b />
              </i>
              <span>{t.label}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="set-choice">
          <legend>Spacing</legend>
          {[
            { label: "Comfortable", compact: false },
            { label: "Compact", compact: true },
          ].map(({ label, compact }) => (
            <label key={label} className="set-option">
              <input
                type="radio"
                name="density"
                checked={Boolean(prefs.compactMode) === compact}
                onChange={() => void save({ compactMode: compact })}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        {toggle("reducedMotion", "Use less animation")}
        {toggle(
          "steveQuiet",
          "Keep Steve quiet",
          "He speaks up only about deadlines and urgent notices."
        )}
        {!isPractice && toggle("steveEmailReminders", "Email me when Steve has a question about my case")}
        {user.role === "admin" && (
          <Field id="cp-default-tab" label="Open cases on">
            <select
              id="cp-default-tab"
              value={ATTORNEY_TAB_OPTIONS.find((t) => t.id === prefs.defaultAttorneyTab)?.id ?? "packet"}
              onChange={(e) =>
                void save({ defaultAttorneyTab: e.target.value as UserPreferences["defaultAttorneyTab"] })
              }
              className="lot-input"
            >
              {ATTORNEY_TAB_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {failed && <Message message={{ tone: "bad", text: "That choice wasn't saved. Please try again." }} />}
    </section>
  );
}
