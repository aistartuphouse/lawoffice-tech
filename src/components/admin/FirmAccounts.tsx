"use client";

import React, { useState } from "react";
import { BalanceLoader } from "@/components/ui/Brand";
import { ROLE_LABEL, type DirectoryUser } from "@/lib/admin/directory";
import { STAFF_DUTIES } from "@/lib/auth/duties";
import type { UserAccount } from "@/lib/domain/types";
import { AdminLink } from "./AdminNavigation";
import { RoleDialog } from "./AdminUserActions";
import { ReasonDialog } from "./SuperAdminDialogs";
import { sendAdminChange, useAdminFetch } from "./useAdminFetch";
import type { AdminRoute } from "@/lib/admin/directory";

interface FirmAccount extends DirectoryUser {
  isSuperAdmin: boolean;
  ownedCases: number;
}

/** Owner only: everyone who works here, what they can do, and removing them. */
export function FirmAccounts({
  currentUser,
  onNavigate,
}: {
  currentUser: UserAccount;
  onNavigate: (route: AdminRoute) => void;
}) {
  const { data, status, reload } = useAdminFetch<{ accounts: FirmAccount[] }>("/api/admin/super/account");
  const [changing, setChanging] = useState<FirmAccount | null>(null);
  const [removing, setRemoving] = useState<FirmAccount | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const done = (message: string) => {
    setNotice(message);
    setChanging(null);
    setRemoving(null);
    void reload();
  };

  if (!data) {
    return (
      <div className="lot-panel at-panel">
        {status === "failed" ? (
          <div className="at-state" role="alert">
            <h2>Only the firm&apos;s owner can open this</h2>
            <p>If that&apos;s you, sign out and back in, then try again.</p>
          </div>
        ) : (
          <div className="at-state" role="status">
            <BalanceLoader />
            <p>Loading accounts…</p>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="lot-panel at-panel">
      <p className="fa-intro">
        Everyone who works here. To add someone, have them register, open their account from Admin Dashboard, then change their
        role.
      </p>
      {notice && (
        <p role="status" className="ad-saved fa-intro">
          {notice}
        </p>
      )}
      <table className="at-table at-cases fa-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            {["Name", "Role", "Cases owned", "Status"].map((h) => (
              <th key={h} role="columnheader" scope="col">
                {h}
              </th>
            ))}
            <th role="columnheader" scope="col">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {data.accounts.map((a) => {
            const self = a.id === currentUser.id;
            const duty = STAFF_DUTIES.find((d) => d.id === a.staffDuty);
            return (
              <tr key={a.id} role="row" className="at-still">
                <td role="cell" className="at-case-cell">
                  <strong>
                    <AdminLink route={{ view: "user", userId: a.id }} onNavigate={onNavigate} className="at-link">
                      {a.fullName}
                    </AdminLink>
                  </strong>
                  <span className="at-case-ref">{a.email}</span>
                </td>
                <td role="cell" data-label="Role">
                  {a.isSuperAdmin ? "Owner" : a.role === "staff" ? (duty?.label ?? "Paralegal") : ROLE_LABEL[a.role]}
                </td>
                <td role="cell" data-label="Cases owned">{a.ownedCases}</td>
                <td role="cell" data-label="Status">{a.isActive ? "Active" : "Deactivated"}</td>
                <td role="cell" className="at-action-cell">
                  {!self && !a.isSuperAdmin && (
                    <div className="at-actions">
                      <button
                        type="button"
                        onClick={() => setChanging(a)}
                        aria-label={`Change ${a.fullName}'s role`}
                        className="at-link"
                      >
                        Change role
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoving(a)}
                        aria-label={`Remove ${a.fullName}`}
                        className="at-link fa-remove"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {changing && <RoleDialog profile={changing} onClose={() => setChanging(null)} onDone={done} />}
      {removing && (
        <ReasonDialog
          title={`Remove ${removing.fullName}?`}
          text={
            removing.ownedCases > 0
              ? `${removing.fullName} owns ${removing.ownedCases === 1 ? "1 case" : `${removing.ownedCases} cases`}. Reassign ${removing.ownedCases === 1 ? "it" : "them"} from All Cases first.`
              : `Their sign-in, contact details and case access are deleted for good. Their name stays on work they already did. This can't be undone.`
          }
          confirmLabel="Remove account"
          danger
          needsPassword
          onClose={() => setRemoving(null)}
          onConfirm={async (reason, form) => {
            const failed = await sendAdminChange("/api/admin/super/account", "DELETE", {
              userId: removing.id,
              reason,
              password: form.password,
            });
            if (!failed) done(`${removing.fullName}'s account was removed.`);
            return failed;
          }}
        />
      )}
    </div>
  );
}
