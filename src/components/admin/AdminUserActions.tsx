"use client";

import React, { useState } from "react";
import {
  FolderPlus,
  History,
  Loader2,
  LogOut,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserX,
  type LucideIcon,
} from "lucide-react";
import { Leaves } from "@/components/ui/Leaves";
import { useDismissableMenu } from "@/components/client/useDismissableMenu";
import {
  ROLE_LABEL,
  USER_ROLES,
  type AdminUserProfile,
  type DirectoryUser,
} from "@/lib/admin/directory";
import { STAFF_DUTIES, isDeskStaff } from "@/lib/auth/duties";
import type { SecurityAuditLog, StaffDuty, UserAccount, UserRole } from "@/lib/domain/types";
import { Dialog } from "@/components/ui/Dialog";
import { EditDetailsDialog, SuperAccessDialog } from "./SuperAdminDialogs";
import { sendAdminChange, useAdminFetch } from "./useAdminFetch";

type Action = "role" | "status" | "sessions" | "activity" | "details" | "super";

interface AdminUserActionsProps {
  profile: AdminUserProfile;
  currentUser: UserAccount;
  onAssignCase?: () => void;
  onChanged: (message: string) => void;
}

/** Account management for one user, kept out of the way behind a menu. */
export function AdminUserActions({
  profile,
  currentUser,
  onAssignCase,
  onChanged,
}: AdminUserActionsProps) {
  const isSelf = profile.id === currentUser.id;
  // Accounts of people who work here are the owner's to change; the server checks again.
  const mayManage = !isSelf && (profile.role === "client" || Boolean(profile.managedByViewer));
  const { open, setOpen, rootRef, triggerRef, onMenuKeyDown } =
    useDismissableMenu();
  const [action, setAction] = useState<Action | null>(null);

  const item = (label: string, Icon: LucideIcon, choose: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setOpen(false);
        // Focus comes back here when the dialog closes.
        triggerRef.current?.focus();
        choose();
      }}
      className="cp-menu-item"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );

  const close = () => setAction(null);
  const done = (message: string) => {
    close();
    onChanged(message);
  };

  return (
    <div ref={rootRef} className="ad-profile-actions">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Manage ${profile.fullName}'s account`}
        onClick={() => setOpen((v) => !v)}
        className="cp-icon-btn"
      >
        <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Manage account"
          onKeyDown={onMenuKeyDown}
          className="cp-menu cp-menu-right ja-dropdown-in"
        >
          <Leaves like="menu" />
          {/* Your own role, status and sessions can't be changed from here. */}
          {!isSelf && profile.managedByViewer && item("Change role", UserCog, () => setAction("role"))}
          {mayManage &&
            item(
              profile.isActive ? "Deactivate account" : "Activate account",
              profile.isActive ? UserX : UserCheck,
              () => setAction("status")
            )}
          {!isSelf &&
            profile.activeSessions > 0 &&
            item("Sign out everywhere", LogOut, () => setAction("sessions"))}
          {onAssignCase && item("Assign existing case", FolderPlus, onAssignCase)}
          {item("View account activity", History, () => setAction("activity"))}
          {/* Offered only to super administrators; the server checks again. */}
          {currentUser.isSuperAdmin && (
            <div role="group" aria-label="Super administrator">
              <p className="ad-menu-group" aria-hidden="true">
                Super administrator
              </p>
              {item("Correct account details", Pencil, () => setAction("details"))}
              {profile.role === "admin" &&
                profile.isActive &&
                !isSelf &&
                item(
                  profile.isSuperAdmin ? "Remove super admin access" : "Give super admin access",
                  ShieldCheck,
                  () => setAction("super")
                )}
            </div>
          )}
        </div>
      )}

      {action === "details" && (
        <EditDetailsDialog profile={profile} onClose={close} onDone={done} />
      )}
      {action === "super" && (
        <SuperAccessDialog profile={profile} onClose={close} onDone={done} />
      )}
      {action === "role" && (
        <RoleDialog profile={profile} onClose={close} onDone={done} />
      )}
      {action === "status" && (
        <ConfirmDialog
          title={profile.isActive ? "Deactivate account?" : "Activate account?"}
          confirmLabel={profile.isActive ? "Deactivate" : "Activate"}
          danger={profile.isActive}
          change={() =>
            sendAdminChange("/api/admin/users", "PATCH", {
              userId: profile.id,
              isActive: !profile.isActive,
            })
          }
          onClose={close}
          onDone={() =>
            done(
              `${profile.fullName}'s account is ${
                profile.isActive ? "deactivated" : "active again"
              }.`
            )
          }
        >
          {profile.isActive
            ? `${profile.fullName} will be signed out and won't be able to sign in. Their cases and case access are kept, and you can activate the account again.`
            : `${profile.fullName} will be able to sign in again and see the cases they still have access to.`}
        </ConfirmDialog>
      )}
      {action === "sessions" && (
        <ConfirmDialog
          title="Sign out everywhere?"
          confirmLabel="Sign out"
          danger
          change={() =>
            sendAdminChange(
              `/api/admin/users/${encodeURIComponent(profile.id)}/revoke-sessions`,
              "POST"
            )
          }
          onClose={close}
          onDone={() => done(`${profile.fullName} was signed out everywhere.`)}
        >
          {`${profile.fullName} is signed in on ${profile.activeSessions} ${
            profile.activeSessions === 1 ? "session" : "sessions"
          }. They can sign in again with their usual password.`}
        </ConfirmDialog>
      )}
      {action === "activity" && (
        <ActivityDialog profile={profile} onClose={close} />
      )}
    </div>
  );
}

export function ConfirmDialog({
  title,
  confirmLabel,
  danger = false,
  disabled = false,
  change,
  onClose,
  onDone,
  children,
}: {
  title: string;
  confirmLabel: string;
  danger?: boolean;
  disabled?: boolean;
  change: () => Promise<string | null>;
  onClose: () => void;
  onDone: () => void;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title={title} busy={busy} onClose={onClose}>
      <div className="ad-dialog-text">{children}</div>
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}
      <div className="ad-dialog-actions">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="lot-btn lot-btn-ghost at-btn"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || disabled}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const failed = await change();
            setBusy(false);
            if (failed) setError(failed);
            else onDone();
          }}
          className={`lot-btn at-btn ${danger ? "lot-btn-danger" : "lot-btn-primary"}`}
        >
          {busy ? "Saving…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

const ROLE_EFFECT: Record<UserRole, string> = {
  client: "Sees the client portal and only the cases shared with them.",
  attorney: "Works on the cases they own or were given access to, including private strategy.",
  staff: "Does the work chosen below.",
  admin: "Can open every case, manage client accounts and assign people to cases.",
};

export const nowRole = (name: string, role: UserRole) =>
  `${name} is now ${role === "client" || role === "staff" ? "a" : "an"} ${ROLE_LABEL[role].toLowerCase()}${
    role === "staff" ? " member" : ""
  }.`;

export function RoleDialog({
  profile,
  onClose,
  onDone,
}: {
  profile: DirectoryUser;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [role, setRole] = useState(profile.role);
  const oldDuty = profile.staffDuty ?? "paralegal";
  const [duty, setDuty] = useState<StaffDuty>(oldDuty);
  const desk = role === "staff" && isDeskStaff({ role, staffDuty: duty });
  return (
    <ConfirmDialog
      title="Change role"
      confirmLabel="Change role"
      disabled={role === profile.role && (role !== "staff" || duty === oldDuty)}
      change={() =>
        sendAdminChange("/api/admin/users", "PATCH", {
          userId: profile.id,
          role,
          ...(role === "staff" && { staffDuty: duty }),
        })
      }
      onClose={onClose}
      onDone={() => onDone(nowRole(profile.fullName, role))}
    >
      <fieldset className="ad-roles">
        <legend>
          {profile.fullName} will be signed out and must sign in again.{" "}
          {desk ? "They will lose access to every case they were added to." : "Their case access stays the same."}
        </legend>
        {USER_ROLES.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name="admin-user-role"
              checked={role === option}
              onChange={() => setRole(option)}
            />
            <span>
              <strong>
                {ROLE_LABEL[option]}
                {option === profile.role && " (current)"}
              </strong>
              {ROLE_EFFECT[option]}
            </span>
          </label>
        ))}
      </fieldset>
      {role === "staff" && (
        <fieldset className="ad-roles">
          <legend>What they are here to do</legend>
          {STAFF_DUTIES.map((d) => (
            <label key={d.id}>
              <input type="radio" name="admin-user-duty" checked={duty === d.id} onChange={() => setDuty(d.id)} />
              <span>
                <strong>{d.label}</strong>
                {d.can}
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </ConfirmDialog>
  );
}

function ActivityDialog({
  profile,
  onClose,
}: {
  profile: AdminUserProfile;
  onClose: () => void;
}) {
  const { data, status, reload } = useAdminFetch<{ events: SecurityAuditLog[] }>(
    `/api/admin/users/${encodeURIComponent(profile.id)}/activity`
  );
  return (
    <Dialog
      title="Account activity"
      subtitle={`Latest security log entries for ${profile.fullName}`}
      onClose={onClose}
    >
      {data ? (
        data.events.length === 0 ? (
          <p className="ad-dialog-text">Nothing has been recorded for this account.</p>
        ) : (
          <ol className="ad-activity">
            {data.events.map((event) => (
              <li key={event.id}>
                <div>
                  <strong>{event.eventType.replace(/_/g, " ").toLowerCase()}</strong>
                  <time dateTime={event.createdAt}>
                    {new Date(event.createdAt).toLocaleString("en-US", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </div>
                <p>{event.detail}</p>
              </li>
            ))}
          </ol>
        )
      ) : status === "loading" ? (
        <p className="ad-dialog-text" role="status">
          <Loader2 className="inline h-4 w-4 animate-spin" aria-hidden="true" />{" "}
          Loading activity…
        </p>
      ) : (
        <p role="alert" className="ad-inline-error">
          We couldn&apos;t load this activity.{" "}
          <button type="button" onClick={() => void reload()} className="at-link">
            Try again
          </button>
        </p>
      )}
    </Dialog>
  );
}
