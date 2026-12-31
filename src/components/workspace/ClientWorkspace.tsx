"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, FolderOpen, Loader2, RefreshCw, Scale, Upload, UserPlus } from "lucide-react";
import { CaseJourney } from "@/components/client/CaseJourney";
import {
  FileIndexDialog,
  KeyFactsPanel,
  StrengthPanel,
  SummaryPanel,
  TodoPanel,
  type DeliveredDocument,
} from "@/components/client/CasePanels";
import { LikelihoodPanel } from "@/components/client/LikelihoodPanel";
import { HireAttorneyDialog } from "@/components/client/HireAttorneyDialog";
import { ShareCaseDialog } from "@/components/client/ShareCaseDialog";
import type { CaseCommand } from "@/lib/client/case-command";
import { formatUpdated } from "@/lib/client/case-overview";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import { getClientStageDisplay, getClientStageTone } from "@/lib/domain/client-stage-labels";
import type { MatterWorkspace, UserPreferences } from "@/lib/domain/types";
import { SUMMARY_ID, useCasePage } from "./useCasePage";

interface ClientWorkspaceProps {
  workspace: MatterWorkspace;
  /** The link to the list of cases. */
  back?: React.ReactNode;
  currentUserId: string;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  command?: CaseCommand | null;
  /** About one item, or with a question to ask him. */
  onAskSteve: (refId?: string, question?: string) => void;
  preferences?: UserPreferences;
  onUpdatePreferences?: (patch: Partial<UserPreferences>) => void;
  /** An administrator looking at this case the way the client sees it. */
  readOnly?: boolean;
}

/** One page for the whole case: what is known, the proof, and what comes next. */
export function ClientWorkspace({
  workspace,
  back,
  currentUserId,
  onWorkspaceUpdated,
  command,
  onAskSteve,
  preferences,
  onUpdatePreferences,
  readOnly = false,
}: ClientWorkspaceProps) {
  const { matter } = workspace;
  const [hiring, setHiring] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const delivered: DeliveredDocument[] = useMemo(
    () =>
      (workspace.drafts ?? []).map((d) => ({
        id: `draft:${d.id}`,
        title: d.title,
        approvedAt: d.approvedAt,
      })),
    [workspace.drafts]
  );
  const page = useCasePage({
    workspace,
    onWorkspaceUpdated,
    command,
    delivered,
    readOnly,
    afterUpload: "Your case updates by itself once everything has been read.",
    caseName: "your case",
  });
  const { running, apply, files, unread, uploading, setProblem, openDocument, inspect, chooseFiles } = page;

  useEffect(() => {
    if (command?.kind === "sharing" && !readOnly) setSharing(true);
    // Runs once for each request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.id]);

  async function readAgain() {
    setRescanning(true);
    setProblem(null);
    const result = await sendCaseChange(
      `/api/matters/${matter.id}`,
      "PATCH",
      { reanalyze: true, retryFailedOnly: true },
      "We couldn't start reading your files. Please try again."
    );
    setRescanning(false);
    if (result.workspace) apply(result.workspace);
    else setProblem({ text: result.error!, retry: () => void readAgain() });
  }

  const stage = getClientStageDisplay(matter.stage);

  return (
    <div className={`cw${page.layout}`} {...page.dropArea}>
      <div className="cw-status">
        <p>
          {back}
          {stage && (
            <span className={`cp-status ${getClientStageTone(matter.stage)}`}>
              <i aria-hidden="true" />
              {stage.label}
            </span>
          )}
          {matter.docketNumber && <span>Docket {matter.docketNumber}</span>}
          {/* With a link back, the header names the case and says this. */}
          {!back && <span>{formatUpdated(matter.updatedAt)}</span>}
        </p>
        {!readOnly && (
          <div>
            <button
              type="button"
              disabled={uploading}
              onClick={() => chooseFiles()}
              className="lot-btn lot-btn-primary at-btn"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-4 w-4" aria-hidden="true" />
              )}
              {uploading ? "Uploading…" : "Upload Document"}
            </button>
            <button type="button" onClick={() => setHiring(true)} className="lot-btn lot-btn-gold at-btn">
              <Scale className="h-4 w-4" aria-hidden="true" />
              Hire Attorney
            </button>
            <button type="button" onClick={() => setSharing(true)} className="lot-btn lot-btn-ghost at-btn">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Share Case
            </button>
          </div>
        )}
      </div>

      {page.messages}
      {running ? (
        <div role="status" className="cp-notice">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Reviewing your documents… This page updates by itself.</span>
        </div>
      ) : (
        unread > 0 &&
        !readOnly && (
          <div className="cp-notice warn">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>
              {unread === 1 ? "1 document hasn't been read yet." : `${unread} documents haven't been read yet.`}
            </span>
            <button type="button" disabled={rescanning} onClick={() => void readAgain()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {rescanning ? "Starting…" : "Read them now"}
            </button>
          </div>
        )
      )}

      <div className="cw-grid">
        <div className="cw-left">
          <SummaryPanel
            workspace={workspace}
            audience="client"
            onViewPdf={() => openDocument(SUMMARY_ID)}
          />
          <StrengthPanel workspace={workspace} />
          <LikelihoodPanel
            workspace={workspace}
            onAskSteve={readOnly ? undefined : (question) => onAskSteve(undefined, question)}
          />
          <TodoPanel
            workspace={workspace}
            audience="client"
            userId={currentUserId}
            onOpen={page.showOnTimeline}
          />
          <KeyFactsPanel
            workspace={workspace}
            audience="client"
            activeAnchor={page.anchor}
            onInspectAnchor={inspect}
          />
          <section aria-labelledby="cw-files" className="cw-section cw-files">
            <div>
              <h2 id="cw-files">File Index</h2>
              <p>
                {files.length === 0
                  ? "No files yet."
                  : `${files.length === 1 ? "1 file" : `${files.length} files`}, with what each one shows.`}
              </p>
            </div>
            <button type="button" onClick={() => page.setFilesOpen(true)} className="lot-btn lot-btn-ghost at-btn">
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              Open File Index
            </button>
          </section>
        </div>
        {page.viewer}
      </div>

      <CaseJourney
        workspace={workspace}
        userId={currentUserId}
        userRole="client"
        audience="client"
        focus={page.timelineFocus}
        onFocused={page.timelineFocused}
        readOnly={readOnly}
        preferences={preferences}
        onUpdatePreferences={onUpdatePreferences}
        onInspectAnchor={inspect}
        onUpload={(requestKey) => chooseFiles({ requestKey })}
        onAskSteve={onAskSteve}
        onWorkspaceUpdated={apply}
      />

      {page.filesOpen && (
        <FileIndexDialog
          workspace={workspace}
          audience="client"
          delivered={delivered}
          userId={currentUserId}
          readOnly={readOnly}
          uploading={uploading}
          justAdded={page.justAdded}
          onOpen={openDocument}
          onInspectAnchor={inspect}
          onUpload={() => chooseFiles()}
          onReplace={(id) => chooseFiles({ replaces: id })}
          onWorkspaceUpdated={apply}
          onClose={() => page.setFilesOpen(false)}
        />
      )}
      {sharing && <ShareCaseDialog matterId={matter.id} onClose={() => setSharing(false)} />}
      {hiring && <HireAttorneyDialog matterId={matter.id} onClose={() => setHiring(false)} />}
    </div>
  );
}
