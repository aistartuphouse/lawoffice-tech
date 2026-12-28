"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Loader2, Sparkles } from "lucide-react";
import type {
  ClientRole,
  ClientRoleAssessment,
  MatterWorkspace,
  SourceQuoteAnchor,
} from "@/lib/domain/types";
import {
  CLIENT_ROLE_LABELS,
  CLIENT_ROLE_SOURCE_LABELS,
} from "@/lib/domain/client-role-labels";

interface ClientRolePanelProps {
  matterId: string;
  assessment?: ClientRoleAssessment;
  readOnly?: boolean;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
}

const ROLE_STYLES: Record<ClientRole, string> = {
  plaintiff: "border-sky-400/40 bg-sky-500/15 text-sky-200",
  defendant: "border-amber-400/40 bg-amber-500/15 text-amber-200",
  undetermined: "border-slate-500/40 bg-slate-700/30 text-slate-300",
};

const ROLE_OPTIONS: ClientRole[] = ["plaintiff", "defendant", "undetermined"];

/**
 * Shows which side of the dispute the client is on, lets anyone on the matter
 * ask the AI to work it out from the documents, or set it by hand.
 */
export function ClientRolePanel({
  matterId,
  assessment,
  readOnly = false,
  onWorkspaceUpdated,
  onInspectAnchor,
}: ClientRolePanelProps) {
  const [busy, setBusy] = useState<"detect" | "set" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  async function send(body: { detect: true } | { role: ClientRole }) {
    setBusy("detect" in body ? "detect" : "set");
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}/client-role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not update the client's side. Please try again.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
      if ("detect" in body) setExpanded(true);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  const role = assessment?.role ?? "undetermined";
  const unconfirmed = assessment && assessment.source !== "user" && assessment.role !== "undetermined";
  const pillBtn =
    "inline-flex items-center gap-1.5 rounded-md border border-sky-400/20 bg-[#081C38]/80 px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-[#00A8FF]/50 hover:bg-[#081C38] disabled:opacity-50";

  return (
    <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/55 px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-[#93A6C7]">Client&apos;s side:</span>
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${ROLE_STYLES[role]}`}>
            {CLIENT_ROLE_LABELS[role]}
          </span>
          {assessment && (
            <span
              className="text-[11px] text-[#93A6C7]/80"
              title={unconfirmed ? "Suggested, not confirmed by a person. Confirm before relying on it." : undefined}
            >
              {CLIENT_ROLE_SOURCE_LABELS[assessment.source]}
              {assessment.source !== "user" ? ` · ${assessment.confidence} confidence` : ""}
              {unconfirmed ? " · unconfirmed" : ""}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {assessment && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className={`${pillBtn} ${expanded ? "border-[#00A8FF]/50 text-white" : "text-slate-200"}`}
            >
              <ChevronRight
                className={`h-3 w-3 transition-transform duration-300 ${
                  expanded ? "rotate-90 text-[#00A8FF]" : "rotate-0"
                }`}
              />
              Why?
            </button>
          )}
          {!readOnly && (
            <>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void send({ detect: true })}
                className={`${pillBtn} text-[#00A8FF]`}
              >
                {busy === "detect" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                {busy === "detect" ? "Asking AI..." : assessment ? "Ask AI again" : "Ask AI"}
              </button>

              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Set the client's side"
                  disabled={busy !== null}
                  onClick={() => setMenuOpen((v) => !v)}
                  className={`${pillBtn} text-slate-200`}
                >
                  <span>Change</span>
                  <ChevronDown
                    className={`h-3 w-3 text-[#93A6C7] transition-transform duration-200 ${
                      menuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    aria-label="Set the client's side"
                    className="ja-dropdown-in absolute right-0 z-30 mt-1.5 w-56 overflow-hidden rounded-xl border border-sky-400/30 bg-[#061329] p-1.5 shadow-2xl"
                  >
                    {ROLE_OPTIONS.map((opt) => {
                      const isCurrent = role === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            void send({ role: opt });
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-[#081C38] ${
                            isCurrent ? "font-semibold text-[#00A8FF]" : "text-slate-200"
                          }`}
                        >
                          <span>{CLIENT_ROLE_LABELS[opt]}</span>
                          {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-[#00A8FF]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {assessment && (
        <div
          aria-hidden={!expanded}
          className={`lot-accordion${expanded ? " open" : ""}`}
        >
          <div className="lot-accordion-inner">
            <div className="mt-2.5 max-w-2xl space-y-1 border-l-2 border-sky-400/25 pl-2.5 text-[11px] leading-relaxed text-slate-300">
              <p>{assessment.rationale}</p>
              {assessment.evidence.map((a, i) => (
                <button
                  key={`${a.documentId}-${a.pageNumber}-${i}`}
                  type="button"
                  tabIndex={expanded ? 0 : -1}
                  onClick={() => onInspectAnchor(a)}
                  className="block text-left hover:text-white"
                  title="Show this quote in the source document"
                >
                  <span className="italic text-slate-200">&ldquo;{a.verbatimQuote}&rdquo;</span>
                  <span className="ml-1 text-[#00A8FF] underline-offset-2 hover:underline">
                    {a.documentName}, p. {a.pageNumber}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-rose-300">
          <AlertTriangle className="h-3 w-3" />
          {error}
        </p>
      )}
    </div>
  );
}
