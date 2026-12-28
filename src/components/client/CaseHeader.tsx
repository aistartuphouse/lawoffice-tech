"use client";

import React from "react";
import {
  Check,
  ChevronDown,
  Loader2,
  MessageSquare,
  Upload,
} from "lucide-react";
import type { Matter } from "@/lib/domain/types";
import { useDismissableMenu } from "./useDismissableMenu";

interface CaseHeaderProps {
  matter: Matter;
  cases: Array<{ id: string; title: string }>;
  switchingCase: boolean;
  uploading: boolean;
  onSwitchCase: (matterId: string) => void;
  onUpload: () => void;
  onContactAttorney: () => void;
}

export function CaseHeader({
  matter,
  cases,
  switchingCase,
  uploading,
  onSwitchCase,
  onUpload,
  onContactAttorney,
}: CaseHeaderProps) {
  const caseMenu = useDismissableMenu();

  return (
    <div className="cp-case-header">
      <div className="min-w-0">
        <div ref={caseMenu.rootRef} className="relative">
          <h1 className="cp-case-heading">
            {cases.length > 1 ? (
              <button
                ref={caseMenu.triggerRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={caseMenu.open}
                title="Switch case"
                onClick={() => caseMenu.setOpen((v) => !v)}
              >
                {matter.title}
                {switchingCase ? (
                  <Loader2 className="animate-spin" aria-label="Opening case" />
                ) : (
                  <ChevronDown
                    className={`cp-chevron${caseMenu.open ? " open" : ""}`}
                    aria-hidden="true"
                  />
                )}
              </button>
            ) : (
              matter.title
            )}
          </h1>
          {caseMenu.open && (
            <div
              role="menu"
              aria-label="Switch case"
              onKeyDown={caseMenu.onMenuKeyDown}
              className="cp-menu cp-menu-cases ja-dropdown-in"
            >
              {cases.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={c.id === matter.id}
                  onClick={() => {
                    caseMenu.setOpen(false);
                    if (c.id !== matter.id) onSwitchCase(c.id);
                  }}
                  className="cp-menu-item"
                >
                  <span className="cp-menu-label">{c.title}</span>
                  {c.id === matter.id && (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="cp-case-actions">
        <button
          type="button"
          onClick={onUpload}
          disabled={uploading}
          className="lot-btn lot-btn-primary cp-btn-lg"
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-4 w-4" aria-hidden="true" />
          )}
          {uploading ? "Uploading..." : "Upload Document"}
        </button>
        <button
          type="button"
          onClick={onContactAttorney}
          className="lot-btn lot-btn-ghost cp-btn-lg"
        >
          <MessageSquare className="h-4 w-4" aria-hidden="true" />
          Contact Attorney
        </button>
      </div>
    </div>
  );
}
