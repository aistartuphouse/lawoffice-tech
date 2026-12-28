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
    "inline-flex items-center gap-1.5 rounded-md border border-sky-400/20 bg-[#081C38]/80 px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-[#00A8FF]/50 hover:bg-[#081C38] disabled:opacity-50";

  return (
    <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/55 px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-[#93A6C7]">Opposing party:</span>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              isPending
                ? "border-slate-500/40 bg-slate-700/30 text-slate-300"
                : assessment?.source === "user"
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                : "border-sky-400/40 bg-sky-500/15 text-sky-200"
            }`}
          >
            {isPending ? "Pending scan" : opposingParty}
          </span>

          {assessment && !isPending && (
            <span
              className="text-[11px] text-[#93A6C7]/80"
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
              {unconfirmed && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void send({ confirm: true }, "confirm")}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-600/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-600/35 disabled:opacity-50"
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
                className={`${pillBtn} text-[#00A8FF]`}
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
                className={`${pillBtn} ${editing ? "border-[#00A8FF]/50 text-white" : "text-slate-200"}`}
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
              className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-2.5"
            >
              <input
                aria-label="Opposing party name"
                tabIndex={editing ? 0 : -1}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Opposing party name"
                className="min-w-[180px] flex-1 rounded border border-sky-400/25 bg-[#061329] px-2.5 py-1 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
              />
              <input
                aria-label="Opposing party aliases"
                tabIndex={editing ? 0 : -1}
                value={draftAliases}
                onChange={(e) => setDraftAliases(e.target.value)}
                placeholder="Aliases (comma-separated, optional)"
                className="min-w-[180px] flex-1 rounded border border-sky-400/25 bg-[#061329] px-2.5 py-1 text-xs text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
              />
              <button
                type="submit"
                tabIndex={editing ? 0 : -1}
                disabled={busy !== null}
                className="inline-flex items-center gap-1 rounded bg-[#087CFF] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-50"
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
                className="inline-flex items-center gap-1 rounded border border-sky-400/20 px-2 py-1 text-[11px] text-[#93A6C7] hover:text-white"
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
            <div className="mt-2.5 max-w-2xl space-y-1 border-l-2 border-sky-400/25 pl-2.5 text-[11px] leading-relaxed text-slate-300">
              <p>{assessment.rationale}</p>
              {opposingAliases.length > 0 && (
                <p className="text-slate-400">
                  Related entities / aliases: {opposingAliases.join(", ")}
                </p>
              )}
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
        <p role="alert" className="mt-1 flex items-center gap-1 text-[11px] text-rose-300">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
