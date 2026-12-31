"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Baby,
  BriefcaseBusiness,
  Check,
  Copyright,
  Ellipsis,
  FileText,
  HeartPulse,
  House,
  Loader2,
  Palette,
  Pin,
  PinOff,
  Scale,
  Trash2,
  Truck,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { useDismissableMenu } from "@/components/client/useDismissableMenu";
import { Leaves } from "@/components/ui/Leaves";
import { attorneyHref, type AttorneyRoute } from "@/lib/attorney/practice";
import { CASE_COLORS } from "@/lib/auth/preferences";
import { formatUpdated } from "@/lib/client/case-overview";
import type { CaseColor, MatterQueueItem } from "@/lib/domain/types";
import { PortalLink } from "./RouteLink";

const CASE_ICONS: Array<[RegExp, LucideIcon]> = [
  [/injur|medical|malpractice|accident/i, HeartPulse],
  [/custody|family|divorce|child/i, Baby],
  [/employ|wage|labor|workplace/i, BriefcaseBusiness],
  [/lease|landlord|tenant|property|real estate|housing/i, House],
  [/vendor|supply|supplier|shipping|goods/i, Truck],
  [/intellectual|copyright|trademark|patent/i, Copyright],
  [/contract|agreement|invoice|payment|business/i, FileText],
];

export function caseIcon(disputeType: string): LucideIcon {
  return CASE_ICONS.find(([pattern]) => pattern.test(disputeType))?.[1] ?? Scale;
}

interface CaseCardProps {
  item: MatterQueueItem;
  canDelete: boolean;
  /** Shown to counsel, who work for more than one person. */
  clientName?: string;
  onShare?: () => void;
  pinned: boolean;
  color: CaseColor;
  onOpen: (route: AttorneyRoute) => void;
  onPin: (pinned: boolean) => void;
  onColor: (color: CaseColor) => void;
  onDelete: () => Promise<void>;
}

/** A case as a folder: what it is, and the way in. */
export function CaseCard({
  item,
  canDelete,
  clientName,
  onShare,
  pinned,
  color,
  onOpen,
  onPin,
  onColor,
  onDelete,
}: CaseCardProps) {
  const m = item.matter;
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { open, setOpen, rootRef, triggerRef, onMenuKeyDown } = useDismissableMenu();
  const Icon = caseIcon(m.disputeType);
  const organizing = Boolean(item.analysisJob?.running);
  const route: AttorneyRoute = { view: "case", matterId: m.id };

  return (
    <li className={`cp-case-card case-${color}`} data-testid="case-card">
      <div className="cp-case-top">
        <span className="cp-case-icon" aria-hidden="true">
          <Icon className="h-6 w-6" strokeWidth={1.75} />
        </span>
        {!confirming && (
          <div ref={rootRef} className="cp-case-tools">
            {pinned && (
              <span className="cp-case-pin" title="Pinned">
                <Pin className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Pinned</span>
              </span>
            )}
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={`Options for ${m.title}`}
              title="Case options"
              className="cp-icon-btn"
            >
              <Ellipsis className="h-5 w-5" aria-hidden="true" />
            </button>
            {open && (
              <div
                role="menu"
                aria-label={`Options for ${m.title}`}
                onKeyDown={onMenuKeyDown}
                className="cp-menu cp-menu-right ja-dropdown-in"
              >
                <Leaves like="menu" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    triggerRef.current?.focus();
                    onPin(!pinned);
                  }}
                  className="cp-menu-item"
                >
                  {pinned ? (
                    <PinOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Pin className="h-4 w-4" aria-hidden="true" />
                  )}
                  {pinned ? "Unpin this case" : "Pin to the front"}
                </button>
                <div role="group" aria-label="Folder color" className="cp-swatches">
                  <Palette className="h-4 w-4" aria-hidden="true" />
                  {CASE_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={color === c.id}
                      aria-label={c.label}
                      title={c.label}
                      onClick={() => onColor(c.id)}
                      className={`case-${c.id}`}
                    >
                      {color === c.id && <Check aria-hidden="true" />}
                    </button>
                  ))}
                </div>
                {onShare && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      triggerRef.current?.focus();
                      onShare();
                    }}
                    className="cp-menu-item"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    Share case
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      setConfirming(true);
                    }}
                    className="cp-menu-item danger"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete case
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <h3 className="cp-case-title">
        {/* The link's ::after covers the card, so the whole card is one target. */}
        <PortalLink href={attorneyHref(route)} onFollow={() => onOpen(route)} className="cp-case-open">
          {m.title}
        </PortalLink>
      </h3>
      {clientName && <p className="cp-case-client">{clientName}</p>}
      {organizing && !confirming && (
        <p className="cp-case-next">
          <Loader2 className="animate-spin" aria-hidden="true" />
          <span>Organizing your files…</span>
        </p>
      )}
      <p className="cp-case-meta">
        <span>{m.docketNumber ? `Docket ${m.docketNumber}` : formatUpdated(m.updatedAt)}</span>
        {!confirming && <ArrowRight className="cp-case-arrow h-5 w-5" aria-hidden="true" />}
      </p>

      {confirming && (
        <div className="cp-case-confirm" role="group" aria-label="Confirm delete">
          <span>Delete this case and its files? This can&rsquo;t be undone.</span>
          <div>
            <button
              type="button"
              disabled={deleting}
              onClick={() => {
                setDeleting(true);
                void onDelete().finally(() => {
                  setDeleting(false);
                  setConfirming(false);
                });
              }}
              className="lot-btn lot-btn-sm lot-btn-danger"
            >
              {deleting ? "Deleting…" : "Delete case"}
            </button>
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => setConfirming(false)}
              className="lot-btn lot-btn-sm lot-btn-ghost"
            >
              Keep it
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
