"use client";

import React, { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import type { AdminUserProfile } from "@/lib/admin/directory";
import { sendAdminChange } from "./useAdminFetch";

/** A form that is only sent with a reason, which goes into the audit log. */
export function ReasonDialog({
  title,
  text,
  confirmLabel,
  danger = false,
  needsPassword = false,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  text: string;
  confirmLabel: string;
  danger?: boolean;
  needsPassword?: boolean;
  /** Resolves to an error to show, or null when it worked. */
  onConfirm: (reason: string, form: Record<string, string>) => Promise<string | null>;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    const failed = await onConfirm(form.reason, form);
    setBusy(false);
    setError(failed);
  }

  return (
    <Dialog title={title} busy={busy} onClose={onClose}>
      <form onSubmit={submit} className="sh-form">
        <p className="ad-dialog-text">{text}</p>
        {children}
        <label>
          Reason
          <input name="reason" required minLength={5} maxLength={500} className="lot-input" />
        </label>
        {needsPassword && (
          <label>
            Your own password
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="lot-input"
            />
          </label>
        )}
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        <div className="ad-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="lot-btn lot-btn-ghost at-btn">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`lot-btn at-btn ${danger ? "lot-btn-danger" : "lot-btn-primary"}`}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

interface AccountDialogProps {
  profile: AdminUserProfile;
  onClose: () => void;
  onDone: (message: string) => void;
}

export function EditDetailsDialog({ profile, onClose, onDone }: AccountDialogProps) {
  return (
    <ReasonDialog
      title="Correct account details"
      text={`Change how ${profile.fullName}'s account is recorded. The old and new values are kept in the audit log.`}
      confirmLabel="Save details"
      needsPassword
      onClose={onClose}
      onConfirm={async (_reason, form) => {
        const failed = await sendAdminChange("/api/admin/super/account", "PATCH", {
          userId: profile.id,
          ...form,
        });
        if (!failed) onDone("The account details were changed.");
        return failed;
      }}
    >
      <label>
        Name
        <input name="fullName" required maxLength={120} defaultValue={profile.fullName} className="lot-input" />
      </label>
      <label>
        Company
        <input name="organization" maxLength={160} defaultValue={profile.organization ?? ""} className="lot-input" />
      </label>
    </ReasonDialog>
  );
}

export function SuperAccessDialog({ profile, onClose, onDone }: AccountDialogProps) {
  const give = !profile.isSuperAdmin;
  return (
    <ReasonDialog
      title={give ? "Give super admin access?" : "Remove super admin access?"}
      text={
        give
          ? `${profile.fullName} will be able to correct accounts, see cases as clients do and give this access to other administrators. They will be signed out first.`
          : `${profile.fullName} stays an administrator but loses super administrator tools. They will be signed out first.`
      }
      confirmLabel={give ? "Give access" : "Remove access"}
      danger
      needsPassword
      onClose={onClose}
      onConfirm={async (reason, form) => {
        const failed = await sendAdminChange("/api/admin/super/account", "PATCH", {
          userId: profile.id,
          isSuperAdmin: give,
          reason,
          password: form.password,
        });
        if (!failed) {
          onDone(
            give
              ? `${profile.fullName} is now a super administrator.`
              : `${profile.fullName} is no longer a super administrator.`
          );
        }
        return failed;
      }}
    />
  );
}
