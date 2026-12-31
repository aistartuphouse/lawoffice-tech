"use client";

import React from "react";
import { ChevronDown, LogOut, Settings } from "lucide-react";
import { Leaves } from "@/components/ui/Leaves";
import type { UserAccount } from "@/lib/domain/types";
import { useDismissableMenu } from "@/components/client/useDismissableMenu";

interface AccountMenuProps {
  user: UserAccount;
  initials: string;
  showName?: boolean;
  onOpenAccount: () => void;
  onSignOut: () => void;
}

/** The avatar at the end of the top bar, with account settings and sign out. */
export function AccountMenu({
  user,
  initials,
  showName = false,
  onOpenAccount,
  onSignOut,
}: AccountMenuProps) {
  const { open, setOpen, rootRef, triggerRef, onMenuKeyDown } =
    useDismissableMenu();
  const isAttorney = user.role === "attorney" || user.role === "staff";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${user.avatarDataUrl ? "Account" : `${initials}, account`} menu for ${user.fullName}`}
        data-testid="account-portal-trigger"
        className="cp-profile"
      >
        <span className={`lot-avatar${isAttorney ? " gold" : ""}`}>
          {user.avatarDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={user.avatarDataUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            initials
          )}
        </span>
        {showName && <span className="cp-profile-name">{user.fullName}</span>}
        <ChevronDown
          className={`cp-chevron${open ? " open" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKeyDown}
          className="cp-menu cp-menu-right ja-dropdown-in"
        >
          <Leaves like="menu" />
          <div className="cp-menu-head">
            <strong>{user.fullName}</strong>
            <span>{user.email}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              // Focus comes back here when the settings close.
              triggerRef.current?.focus();
              onOpenAccount();
            }}
            className="cp-menu-item"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Account Settings
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="cp-menu-item"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
