"use client";

import React from "react";
import { ArrowLeft, Mail, Pencil, Plus } from "lucide-react";
import { PortalLink } from "@/components/dashboard/RouteLink";
import { AccountMenu } from "@/components/ui/AccountMenu";
import { BrandLockup } from "@/components/ui/PortalPrimitives";
import type { UserAccount } from "@/lib/domain/types";

export interface HeaderLink {
  href: string;
  go: () => void;
}

interface PortalHeaderProps {
  user: UserAccount;
  /** "Client Dashboard", "Attorney Dashboard" or "Admin Dashboard". */
  dashboardName: string;
  home: HeaderLink;
  /** Set inside a case, where its name replaces the dashboard's. */
  openCase?: { title: string; back: HeaderLink & { label: string }; onRename?: () => void };
  unread: number;
  onOpenMessages: () => void;
  newCase?: HeaderLink;
  /** Admin Tools. */
  extra?: React.ReactNode;
  onOpenAccount: () => void;
  onSignOut: () => void;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return (parts[0] ?? "U").slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** The one header for every signed-in screen. */
export function PortalHeader({
  user,
  dashboardName,
  home,
  openCase,
  unread,
  onOpenMessages,
  newCase,
  extra,
  onOpenAccount,
  onSignOut,
}: PortalHeaderProps) {
  return (
    <header className="sh-header">
      <div className="sh-header-inner">
        <PortalLink
          href={home.href}
          onFollow={home.go}
          aria-label={`LawOffice.tech, go to ${dashboardName}`}
          className="lot-brand sh-brand"
        >
          <BrandLockup size="md" />
        </PortalLink>

        <div className="sh-context">
          {openCase ? (
            <>
              <PortalLink
                href={openCase.back.href}
                onFollow={openCase.back.go}
                className="sh-back"
              >
                <ArrowLeft aria-hidden="true" />
                {openCase.back.label}
              </PortalLink>
              <h1 title={openCase.title}>{openCase.title}</h1>
              {openCase.onRename && (
                <button
                  type="button"
                  onClick={openCase.onRename}
                  aria-label="Change case name"
                  title="Change case name"
                  className="cp-icon-btn"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </>
          ) : (
            <p>{dashboardName}</p>
          )}
        </div>

        <div className="sh-actions">
          {extra}
          <button
            type="button"
            onClick={onOpenMessages}
            aria-label={unread > 0 ? `Messages, ${unread} unread` : "Messages"}
            className="sh-link"
          >
            <Mail aria-hidden="true" />
            <span className="sh-link-text">Messages</span>
            {unread > 0 && (
              <span key={unread} className="cp-unread" aria-hidden="true">
                {unread}
              </span>
            )}
          </button>
          {newCase && (
            <PortalLink
              href={newCase.href}
              onFollow={newCase.go}
              className="lot-btn sh-new"
              aria-label="Start New Case"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="sh-new-long">Start New Case</span>
              <span className="sh-new-short" aria-hidden="true">
                New
              </span>
            </PortalLink>
          )}
          <AccountMenu
            user={user}
            initials={initialsOf(user.fullName)}
            onOpenAccount={onOpenAccount}
            onSignOut={onSignOut}
          />
        </div>
      </div>
    </header>
  );
}
