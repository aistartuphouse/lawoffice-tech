"use client";

import React from "react";
import { ArrowLeft, ChevronDown, LogOut, Mail, Settings } from "lucide-react";
import type { UserAccount } from "@/lib/domain/types";
import { BrandLockup } from "@/components/ui/PortalPrimitives";
import { useDismissableMenu } from "./useDismissableMenu";

interface ClientTopbarProps {
  user: UserAccount;
  initials: string;
  /** Set away from the dashboard, where a way back to the case list is needed. */
  showBackToCases: boolean;
  /** Set only while a case is open: messages belong to a case. */
  messages?: { unanswered: number; active: boolean; onOpen: () => void };
  onGoToCases: () => void;
  onOpenAccount: () => void;
  onSignOut: () => void;
}

export function ClientTopbar({
  user,
  initials,
  showBackToCases,
  messages,
  onGoToCases,
  onOpenAccount,
  onSignOut,
}: ClientTopbarProps) {
  const { open, setOpen, rootRef, triggerRef, onMenuKeyDown } =
    useDismissableMenu();

  return (
    <header className="lot-topbar cp-topbar">
      <div className="cp-topbar-inner">
        <button
          type="button"
          onClick={onGoToCases}
          className="lot-brand"
          aria-label="LawOffice.tech, go to My Cases"
        >
          <BrandLockup size="md" />
        </button>

        {showBackToCases && (
          <button
            type="button"
            onClick={onGoToCases}
            aria-label="Back to My Cases"
            className="cp-back"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>My Cases</span>
          </button>
        )}

        <div className="cp-topbar-end">
          {messages && (
            <button
              type="button"
              onClick={messages.onOpen}
              aria-current={messages.active ? "page" : undefined}
              aria-label={
                messages.unanswered > 0
                  ? `Messages, ${messages.unanswered} waiting for your reply`
                  : "Messages"
              }
              className="cp-topbar-link"
            >
              <Mail className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="cp-topbar-link-text">Messages</span>
              {messages.unanswered > 0 && (
                <span className="cp-unread" aria-hidden="true">
                  {messages.unanswered}
                </span>
              )}
            </button>
          )}

          <div ref={rootRef} className="relative">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={`Account menu for ${user.fullName}`}
              data-testid="account-portal-trigger"
              className="cp-profile"
            >
              <span className="lot-avatar">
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
              <span className="cp-profile-name">{user.fullName}</span>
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
                  Account &amp; settings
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
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
