"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { EmptyArt } from "@/components/ui/Brand";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type { MatterWorkspace, SourceQuoteAnchor, UserRole } from "@/lib/domain/types";
import { DraftDocument } from "./DraftDocument";

/** A one to two page memo of facts, issues and conclusions, for counsel only. */
export function AttorneyMemo({
  workspace,
  userRole,
  currentUserId,
  onInspectAnchor,
  onWorkspaceUpdated,
}: {
  workspace: MatterWorkspace;
  userRole: UserRole;
  currentUserId: string;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const memo = (workspace.drafts ?? [])
    .filter((d) => d.taskType === "attorney_case_memo")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  async function prepare() {
    setBusy(true);
    setError(null);
    const result = await sendCaseChange(
      `/api/matters/${workspace.matter.id}/drafts`,
      "POST",
      { taskType: "attorney_case_memo" },
      "The memo wasn't prepared. Please try again."
    );
    setBusy(false);
    if (result.workspace) onWorkspaceUpdated(result.workspace);
    else setError(result.error!);
  }

  if (!memo) {
    return (
      <div className="at-state">
        <EmptyArt name="documents" />
        <h2>No memo yet</h2>
        <p>
          Prepare a short memo with the facts, the issues and the conclusions, each linked to its
          source. Only the legal team can read it.
        </p>
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={busy || workspace.facts.length === 0}
          onClick={() => void prepare()}
          className="lot-btn lot-btn-primary at-btn"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {busy ? "Preparing…" : "Prepare Attorney Memo"}
        </button>
        {workspace.facts.length === 0 && <p>There are no facts on this case yet. Upload a document first.</p>}
      </div>
    );
  }
  return (
    <DraftDocument
      key={memo.id}
      draft={memo}
      workspace={workspace}
      userRole={userRole}
      currentUserId={currentUserId}
      onInspectAnchor={onInspectAnchor}
      onWorkspaceUpdated={onWorkspaceUpdated}
    />
  );
}
