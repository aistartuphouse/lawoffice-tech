"use client";

import React, { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { DraftDocument } from "@/components/counsel/DraftDocument";
import { EmptyArt } from "@/components/ui/Brand";
import { Dialog } from "@/components/ui/Dialog";
import { formatTimestampDay } from "@/lib/attorney/practice";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type {
  LegalDraftTaskType,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserRole,
} from "@/lib/domain/types";
import { draftStanding } from "@/lib/drafting/review-steps";
import { LEGAL_TASK_CATALOG, LEGAL_TASK_LIST } from "@/lib/drafting/task-catalog";

interface DraftingStudioTabProps {
  workspace: MatterWorkspace;
  userRole: UserRole;
  currentUserId: string;
  /** The document to open first, for example from a review task. */
  openDraftId?: string;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onSelectAnchor: (anchor: SourceQuoteAnchor) => void;
}

const CATEGORIES = [...new Set(LEGAL_TASK_LIST.map((t) => t.category))];

/** Documents prepared for this case. Counsel only: clients get what is approved for them. */
export function DraftingStudioTab({
  workspace,
  userRole,
  currentUserId,
  openDraftId,
  onWorkspaceUpdated,
  onSelectAnchor,
}: DraftingStudioTabProps) {
  const drafts = (workspace.drafts ?? [])
    .filter((d) => d.taskType !== "attorney_case_memo")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const [selected, setSelected] = useState(openDraftId);
  const [creating, setCreating] = useState(false);
  const active = drafts.find((d) => d.id === selected) ?? drafts[0];

  return (
    <div className="ds">
      <aside>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="lot-btn lot-btn-primary at-btn"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New document
        </button>
        {drafts.length > 0 && (
          <ul aria-label="Documents">
            {drafts.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  aria-current={d.id === active?.id ? "true" : undefined}
                  onClick={() => setSelected(d.id)}
                >
                  <strong>{d.title}</strong>
                  <span>
                    {draftStanding(d).label}, {formatTimestampDay(d.updatedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      {active ? (
        <DraftDocument
          key={active.id}
          draft={active}
          workspace={workspace}
          userRole={userRole}
          currentUserId={currentUserId}
          onInspectAnchor={onSelectAnchor}
          onWorkspaceUpdated={onWorkspaceUpdated}
        />
      ) : (
        <div className="at-state">
          <EmptyArt name="documents" />
          <h2>No documents yet</h2>
          <p>Start a complaint, demand letter, memo or agreement from what is on the case.</p>
        </div>
      )}
      {creating && (
        <NewDocumentDialog
          matterId={workspace.matter.id}
          onClose={() => setCreating(false)}
          onCreated={(ws, id) => {
            onWorkspaceUpdated(ws);
            setSelected(id);
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}

function NewDocumentDialog({
  matterId,
  onClose,
  onCreated,
}: {
  matterId: string;
  onClose: () => void;
  onCreated: (ws: MatterWorkspace, draftId: string | undefined) => void;
}) {
  const [taskType, setTaskType] = useState<LegalDraftTaskType>(LEGAL_TASK_LIST[0].taskType);
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await sendCaseChange(
      `/api/matters/${matterId}/drafts`,
      "POST",
      { taskType, customInstructions: instructions.trim() || undefined },
      "The document wasn't prepared. Please try again."
    );
    setBusy(false);
    if (!result.workspace) {
      setError(result.error!);
      return;
    }
    const newest = [...(result.workspace.drafts ?? [])]
      .filter((d) => d.taskType === taskType)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    onCreated(result.workspace, newest?.id);
  }

  return (
    <Dialog
      title="New document"
      subtitle="Prepared from the facts on this case. Someone else verifies it before an attorney approves it."
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={create} className="sh-form">
        <label>
          Document
          <select
            value={taskType}
            onChange={(e) => setTaskType(e.target.value as LegalDraftTaskType)}
            className="lot-input"
          >
            {CATEGORIES.map((c) => (
              <optgroup key={c} label={c}>
                {LEGAL_TASK_LIST.filter((t) => t.category === c).map((t) => (
                  <option key={t.taskType} value={t.taskType}>
                    {t.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <p className="cp-quiet">{LEGAL_TASK_CATALOG[taskType].description}</p>
        <label>
          Instructions (optional)
          <textarea
            rows={4}
            maxLength={2000}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="For example: focus on the unpaid invoices and ask for a jury trial"
            className="lot-input"
          />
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
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? "Preparing…" : "Prepare draft"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
