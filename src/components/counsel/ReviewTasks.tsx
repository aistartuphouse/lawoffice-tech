"use client";

import React, { useState } from "react";
import { Check, Plus } from "lucide-react";
import { CaseDetailsDialog } from "@/components/client/CaseDetailsDialog";
import { DrawnCheck } from "@/components/ui/Brand";
import { Dialog } from "@/components/ui/Dialog";
import { formatDay } from "@/lib/client/case-overview";
import { workStatusLabel } from "@/lib/client/case-story";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type { MatterWorkspace, WorkItem, WorkItemKind } from "@/lib/domain/types";

const CLIENT_REQUESTS: Array<[WorkItemKind, string]> = [
  ["missing_documents", "Missing documents"],
  ["questionnaire", "A question or questionnaire"],
  ["interrogatories", "Interrogatories"],
  ["discovery", "Discovery response"],
  ["signature", "A signature"],
];
const REVIEWS: Array<[WorkItemKind, string]> = [
  ["attorney_review", "General review"],
  ["verify_evidence", "Verify evidence"],
  ["confirm_deadlines", "Confirm deadlines"],
  ["confirm_venue", "Confirm venue"],
  ["approve_delivery", "Approve a document for the client"],
];

const STATUS_TONE: Record<string, string> = {
  Completed: "ok",
  Overdue: "bad",
  "Awaiting Attorney": "warn",
  "Awaiting Client": "ai",
};

/** What is waiting on the attorney, and what the client was asked for. */
export function ReviewTasks({
  workspace,
  onOpenDraft,
  onOpenEvidence,
  onWorkspaceUpdated,
}: {
  workspace: MatterWorkspace;
  onOpenDraft: (draftId: string) => void;
  onOpenEvidence: (section: "facts" | "answers") => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [venueFor, setVenueFor] = useState<WorkItem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = workspace.workItems ?? [];
  const open = items.filter((w) => w.status !== "completed");
  const done = items.filter((w) => w.status === "completed");
  const base = `/api/matters/${workspace.matter.id}/work-items`;

  async function setStatus(item: WorkItem, status: WorkItem["status"]) {
    setBusy(item.id);
    setError(null);
    const result = await sendCaseChange(`${base}/${item.id}`, "PATCH", { status }, "That wasn't saved. Please try again.");
    setBusy(null);
    if (result.workspace) onWorkspaceUpdated(result.workspace);
    else setError(result.error!);
  }

  function openAction(w: WorkItem) {
    if (w.refType === "draft" && w.refId) {
      const id = w.refId;
      return { label: "Open document", go: () => onOpenDraft(id) };
    }
    if (w.kind === "confirm_venue") return { label: "Set court", go: () => setVenueFor(w) };
    if (w.kind === "review_client_responses") return { label: "Read answers", go: () => onOpenEvidence("answers") };
    if (w.kind === "verify_evidence") return { label: "Review evidence", go: () => onOpenEvidence("facts") };
    return null;
  }

  return (
    <section aria-labelledby="rt-title" className="rt" id="review-tasks">
      <header className="cw-head">
        <h2 id="rt-title">Reviews and requests</h2>
        <button type="button" onClick={() => setAdding(true)} className="lot-btn lot-btn-ghost at-btn">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Request or review
        </button>
      </header>
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}
      {open.length === 0 && (
        <p className="cw-caught-up">
          <DrawnCheck />
          <span>Nothing is waiting on this case.</span>
        </p>
      )}
      <ul>
        {[...open, ...(showDone ? done : [])].map((w) => {
          const label = workStatusLabel(w);
          const action = w.status === "completed" ? null : openAction(w);
          return (
            <li key={w.id} id={`work-${w.id}`}>
              <div>
                <strong>{w.title}</strong>
                {w.detail && <p>{w.detail}</p>}
                <p className="rt-meta">
                  <span className={`cp-status ${STATUS_TONE[label] ?? ""}`}>
                    <i aria-hidden="true" />
                    {label}
                  </span>
                  {w.dueDate && <span>Due {formatDay(w.dueDate, { alwaysYear: true })}</span>}
                </p>
              </div>
              <div className="rt-actions">
                {action && (
                  <button type="button" onClick={action.go} className="lot-btn lot-btn-primary at-btn">
                    {action.label}
                  </button>
                )}
                {w.status === "completed" ? (
                  <button type="button" disabled={busy !== null} onClick={() => void setStatus(w, "pending")} className="cp-link">
                    Reopen
                  </button>
                ) : (
                  // A document is reviewed by approving it, not by ticking it off.
                  w.refType !== "draft" && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void setStatus(w, "completed")}
                      className="cp-link"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Mark complete
                    </button>
                  )
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {done.length > 0 && (
        <button type="button" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)} className="cp-link">
          {showDone ? "Hide completed" : `Show ${done.length} completed`}
        </button>
      )}
      {adding && (
        <AddDialog
          base={base}
          onClose={() => setAdding(false)}
          onSaved={(ws) => {
            onWorkspaceUpdated(ws);
            setAdding(false);
          }}
        />
      )}
      {venueFor && (
        <CaseDetailsDialog
          matter={workspace.matter}
          counsel
          hint={venueFor.detail}
          onClose={() => setVenueFor(null)}
          onSaved={async (ws) => {
            onWorkspaceUpdated(ws);
            if (ws.matter.courtName) await setStatus(venueFor, "completed");
          }}
        />
      )}
    </section>
  );
}

function AddDialog({
  base,
  onClose,
  onSaved,
}: {
  base: string;
  onClose: () => void;
  onSaved: (ws: MatterWorkspace) => void;
}) {
  const [kind, setKind] = useState<string>("missing_documents");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const forClient = CLIENT_REQUESTS.some(([k]) => k === kind);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    const result = await sendCaseChange(base, "POST", body, "It wasn't added. Please try again.");
    setBusy(false);
    if (result.workspace) onSaved(result.workspace);
    else setError(result.error!);
  }

  return (
    <Dialog
      title="Request or review"
      subtitle={forClient ? "Steve asks the client and tells you when they answer." : "Kept on this list until it is done."}
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={save} className="sh-form">
        <label>
          Type
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className="lot-input">
            <optgroup label="Ask the client for">
              {CLIENT_REQUESTS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Attorney review">
              {REVIEWS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          {forClient ? "What do you need?" : "What needs review?"}
          <input name="title" required maxLength={400} className="lot-input" />
        </label>
        <label>
          {forClient ? "Why do you need it?" : "Details"} (optional)
          <textarea name="detail" rows={3} maxLength={4000} className="lot-input" />
        </label>
        <label>
          Due date (optional)
          <input name="dueDate" type="date" className="lot-input" />
        </label>
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        <div className="ad-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="lot-btn lot-btn-ghost at-btn">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
            {busy ? "Saving…" : forClient ? "Send request" : "Add review"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
