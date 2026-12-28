"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Loader2,
  Pencil,
  Sparkles,
  X,
} from "lucide-react";
import type {
  MatterWorkspace,
  OpposingPartyAssessment,
  SourceQuoteAnchor,
} from "@/lib/domain/types";
import { CLIENT_ROLE_SOURCE_LABELS } from "@/lib/domain/client-role-labels";

const PENDING_LABEL = "Counterparty (Pending Scan)";

interface OpposingPartyPanelProps {
  matterId: string;
  opposingParty: string;
  opposingAliases: string[];
  assessment?: OpposingPartyAssessment;
  readOnly?: boolean;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
}

export function OpposingPartyPanel({
  matterId,
  opposingParty,
  opposingAliases,
  assessment,
  readOnly = false,
  onWorkspaceUpdated,
  onInspectAnchor,
}: OpposingPartyPanelProps) {
  const [busy, setBusy] = useState<"detect" | "confirm" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(
    opposingParty === PENDING_LABEL ? "" : opposingParty
  );
  const [draftAliases, setDraftAliases] = useState(opposingAliases.join(", "));

  const isPending = !opposingParty.trim() || opposingParty === PENDING_LABEL;
  const unconfirmed = !isPending && assessment && assessment.source !== "user";

  async function send(
    body:
      | { detect: true }
      | { confirm: true }
      | { opposingParty: string; opposingAliases: string[] },
    mode: "detect" | "confirm" | "save"
  ) {
    setBusy(mode);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}/opposing-party`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not update the opposing party. Please try again.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
      if (mode === "detect") setExpanded(true);
      if (mode === "save") setEditing(false);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) {
      setError("Please enter an opposing party name.");
      return;
    }
    const aliases = draftAliases
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    void send({ opposingParty: trimmed, opposingAliases: aliases }, "save");
  }

  const pillBtn =
    "inline-flex items-center gap-1.5 rounded-md border border-[var(--ja-line)] bg-[var(--ja-bg2)]/80 px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-[var(--ja-cyan)]/50 hover:bg-[var(--ja-bg2)] disabled:opacity-50";

  return (
    <div className="rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]/55 px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-[var(--ja-muted)]">Opposing party:</span>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              isPending
                ? "border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] text-[var(--ja-muted)]"
                : assessment?.source === "user"
                ? "border-[var(--ja-good)]/40 bg-[var(--ja-good)]/15 text-[var(--ja-good)]"
                : "border-[var(--ja-cyan)]/40 bg-[var(--ja-blue)]/15 text-[var(--ja-cyan)]"
            }`}
          >
            {isPending ? "Pending scan" : opposingParty}
          </span>

          {assessment && !isPending && (
            <span
              className="text-[11px] text-[var(--ja-muted)]/80"
              title={
                unconfirmed
                  ? "Suggested by AI, not confirmed by a person yet."
                  : undefined
              }
            >
              {assessment.source === "user"
                ? assessment.decidedBy
                  ? `Confirmed by ${assessment.decidedBy}`
                  : "Confirmed"
                : `${CLIENT_ROLE_SOURCE_LABELS[assessment.source]} · ${assessment.confidence} confidence · unconfirmed`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {assessment && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className={`${pillBtn} ${expanded ? "border-[var(--ja-cyan)]/50 text-[var(--ja-ink)]" : "text-[var(--ja-ink)]"}`}
            >
              <ChevronRight
                className={`h-3 w-3 transition-transform duration-300 ${
                  expanded ? "rotate-90 text-[var(--ja-cyan)]" : "rotate-0"
                }`}
              />
              Why?
            </button>
          )}

          {!readOnly && (
            <>
              {unconfirmed && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void send({ confirm: true }, "confirm")}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--ja-good)]/40 bg-[var(--ja-good)]/20 px-2.5 py-1 text-[11px] font-semibold text-[var(--ja-good)] transition-colors hover:bg-[var(--ja-good)]/35 disabled:opacity-50"
                >
                  {busy === "confirm" ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  Confirm
                </button>
              )}

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void send({ detect: true }, "detect")}
                className={`${pillBtn} text-[var(--ja-cyan)]`}
              >
                {busy === "detect" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {busy === "detect"
                  ? "Asking AI..."
                  : assessment || !isPending
                  ? "Ask AI again"
                  : "Ask AI"}
              </button>

              <button
                type="button"
                aria-expanded={editing}
                disabled={busy !== null}
                onClick={() => {
                  setDraftName(isPending ? "" : opposingParty);
                  setDraftAliases(opposingAliases.join(", "));
                  setError(null);
                  setEditing((v) => !v);
                }}
                className={`${pillBtn} ${editing ? "border-[var(--ja-cyan)]/50 text-[var(--ja-ink)]" : "text-[var(--ja-ink)]"}`}
              >
                <Pencil className="h-3 w-3" />
                {editing ? "Close" : "Edit"}
              </button>
            </>
          )}
        </div>
      </div>

      {!readOnly && (
        <div
          aria-hidden={!editing}
          className={`lot-accordion${editing ? " open" : ""}`}
        >
          <div className="lot-accordion-inner">
            <form
              onSubmit={handleSave}
              className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]/70 p-2.5"
            >
              <input
                aria-label="Opposing party name"
                tabIndex={editing ? 0 : -1}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Opposing party name"
                className="min-w-[180px] flex-1 rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg1)] px-2.5 py-1 text-xs text-[var(--ja-ink)] placeholder:text-[var(--ja-muted)] focus:border-[var(--ja-cyan)] focus:outline-none"
              />
              <input
                aria-label="Opposing party aliases"
                tabIndex={editing ? 0 : -1}
                value={draftAliases}
                onChange={(e) => setDraftAliases(e.target.value)}
                placeholder="Aliases (comma-separated, optional)"
                className="min-w-[180px] flex-1 rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg1)] px-2.5 py-1 text-xs text-[var(--ja-ink)] placeholder:text-[var(--ja-muted)] focus:border-[var(--ja-cyan)] focus:outline-none"
              />
              <button
                type="submit"
                tabIndex={editing ? 0 : -1}
                disabled={busy !== null}
                className="inline-flex items-center gap-1 rounded bg-[var(--ja-fill)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--ja-cyan)] disabled:opacity-50"
              >
                {busy === "save" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Check className="h-3 w-3" />
                )}
                Save
              </button>
              <button
                type="button"
                tabIndex={editing ? 0 : -1}
                onClick={() => setEditing(false)}
                className="inline-flex items-center gap-1 rounded border border-[var(--ja-line)] px-2 py-1 text-[11px] text-[var(--ja-muted)] hover:text-[var(--ja-ink)]"
              >
                <X className="h-3 w-3" />
                Cancel
              </button>
            </form>
          </div>
        </div>
      )}

      {assessment && (
        <div
          aria-hidden={!expanded}
          className={`lot-accordion${expanded ? " open" : ""}`}
        >
          <div className="lot-accordion-inner">
            <div className="mt-2.5 max-w-2xl space-y-1 border-l-2 border-[var(--ja-line-strong)] pl-2.5 text-[11px] leading-relaxed text-[var(--ja-muted)]">
              <p>{assessment.rationale}</p>
              {opposingAliases.length > 0 && (
                <p className="text-[var(--ja-muted)]">
                  Related entities / aliases: {opposingAliases.join(", ")}
                </p>
              )}
              {assessment.evidence.map((a, i) => (
                <button
                  key={`${a.documentId}-${a.pageNumber}-${i}`}
                  type="button"
                  tabIndex={expanded ? 0 : -1}
                  onClick={() => onInspectAnchor(a)}
                  className="block text-left hover:text-[var(--ja-ink)]"
                  title="Show this quote in the source document"
                >
                  <span className="italic text-[var(--ja-ink)]">&ldquo;{a.verbatimQuote}&rdquo;</span>
                  <span className="ml-1 text-[var(--ja-cyan)] underline-offset-2 hover:underline">
                    {a.documentName}, p. {a.pageNumber}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-1 flex items-center gap-1 text-[11px] text-[var(--ja-bad)]">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
