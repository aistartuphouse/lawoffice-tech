"use client";

import React, { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Sparkles } from "lucide-react";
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
  const linkBtn =
    "inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium hover:bg-[#081C38] disabled:opacity-50";

  return (
    <div className="mt-2 text-xs">
      {/* One line under the case header; controls sit inline. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[#93A6C7]">Client&apos;s side:</span>
        <span className={`rounded-full border px-2 py-px text-[11px] font-semibold ${ROLE_STYLES[role]}`}>
          {CLIENT_ROLE_LABELS[role]}
        </span>
        {assessment && (
          <span
            className="text-[11px] text-slate-400"
            title={unconfirmed ? "Suggested, not confirmed by a person. Confirm before relying on it." : undefined}
          >
            {CLIENT_ROLE_SOURCE_LABELS[assessment.source]}
            {assessment.source !== "user" ? ` · ${assessment.confidence} confidence` : ""}
            {unconfirmed ? " · unconfirmed" : ""}
          </span>
        )}
        {assessment && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className={`${linkBtn} text-slate-300 hover:text-white`}
          >
            {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Why?
          </button>
        )}
        {!readOnly && (
          <>
            <span aria-hidden className="text-slate-600">|</span>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void send({ detect: true })}
              className={`${linkBtn} text-[#00A8FF]`}
            >
              {busy === "detect" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              {busy === "detect" ? "Asking AI..." : assessment ? "Ask AI again" : "Ask AI"}
            </button>
            <label className="sr-only" htmlFor={`client-role-${matterId}`}>
              Set the client&apos;s side
            </label>
            <select
              id={`client-role-${matterId}`}
              disabled={busy !== null}
              value=""
              onChange={(e) => {
                const v = e.target.value as ClientRole;
                if (v) void send({ role: v });
              }}
              className="w-[5.5rem] cursor-pointer rounded border-0 bg-transparent py-0.5 pl-1 pr-0 text-[11px] font-medium text-slate-300 hover:bg-[#081C38] hover:text-white focus:outline-none focus:ring-1 focus:ring-[#00A8FF] disabled:opacity-50 [&>option]:bg-[#061329]"
            >
              <option value="">Change...</option>
              <option value="plaintiff">{CLIENT_ROLE_LABELS.plaintiff}</option>
              <option value="defendant">{CLIENT_ROLE_LABELS.defendant}</option>
              <option value="undetermined">{CLIENT_ROLE_LABELS.undetermined}</option>
            </select>
          </>
        )}
      </div>

      {assessment && expanded && (
        <div className="ja-panel-in mt-1.5 max-w-2xl space-y-1 border-l-2 border-sky-400/25 pl-2.5 text-[11px] leading-relaxed text-slate-300">
          <p>{assessment.rationale}</p>
          {assessment.evidence.map((a, i) => (
            <button
              key={`${a.documentId}-${a.pageNumber}-${i}`}
              type="button"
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
      )}

      {error && (
        <p role="alert" className="mt-1 inline-flex items-center gap-1 text-[11px] text-rose-300">
          <AlertTriangle className="h-3 w-3" />
          {error}
        </p>
      )}
    </div>
  );
}
