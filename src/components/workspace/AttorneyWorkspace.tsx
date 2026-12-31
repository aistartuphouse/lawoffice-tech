"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  FolderOpen,
  Loader2,
  Wrench,
  Pencil,
  RefreshCw,
  ShieldAlert,
  Upload,
  UserPlus,
} from "lucide-react";
import { ConfirmNotice } from "@/components/ui/ConfirmNotice";
import { Leaves } from "@/components/ui/Leaves";
import { CaseDetailsDialog } from "@/components/client/CaseDetailsDialog";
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
import { useDismissableMenu } from "@/components/client/useDismissableMenu";
import { AttorneyMemo } from "@/components/counsel/AttorneyMemo";
import { EvidenceReview, type EvidenceSection } from "@/components/counsel/EvidenceReview";
import { ReviewTasks } from "@/components/counsel/ReviewTasks";
import { ATTORNEY_TAB_OPTIONS, attorneyTab } from "@/lib/auth/preferences";
import type { CaseCommand } from "@/lib/client/case-command";
import { formatDay } from "@/lib/client/case-overview";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import { useTabLine } from "@/lib/client/use-tab-line";
import type {
  AttorneyWorkspaceTab,
  MatterStage,
  MatterWorkspace,
  UserPreferences,
  UserRole,
} from "@/lib/domain/types";
import { deadlineStanding, URGENCY_RULE } from "@/lib/domain/urgency";
import { DraftingStudioTab } from "./DraftingStudioTab";
import { MatterShareModal } from "./MatterShareModal";
import { SUMMARY_ID, useCasePage } from "./useCasePage";

const STAGE: Record<MatterStage, [string, string]> = {
  triage: ["New", "ai"],
  escalated_urgent: ["Date to confirm", "warn"],
  conflict_review: ["Conflict check", "warn"],
  uploaded_processing: ["Reading documents", "ai"],
  attorney_review: ["Ready for review", "warn"],
  client_clarification: ["Awaiting Client", "ai"],
  accepted: ["Active", "ok"],
  declined: ["Declined", ""],
};

const READING: Array<[string, string, Record<string, unknown>]> = [
  ["Read new files", "Only files that haven't been read yet.", { reanalyze: true, scanOnly: true }],
  ["Update the analysis", "Uses the files that were already read.", { reanalyze: true, analyzeOnly: true }],
  ["Read new files and update", "Both of the above.", { reanalyze: true, retryFailedOnly: true }],
  ["Start over", "Reads every file again and rebuilds the case.", { reanalyze: true }],
];

interface AttorneyWorkspaceProps {
  workspace: MatterWorkspace;
  /** The link to the list the case was opened from. */
  back: React.ReactNode;
  userRole: UserRole;
  currentUserId: string;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  command?: CaseCommand | null;
  onAskSteve: (refId?: string, question?: string) => void;
  /** A request to share the case was approved or declined. */
  onSharingChanged?: () => void;
  preferences?: UserPreferences;
  onUpdatePreferences?: (patch: Partial<UserPreferences>) => void;
  /** Deletes the case and leaves its page. Only for people allowed to. */
  onDelete?: () => Promise<void>;
}

/** The case as counsel sees it: the same page as the client's, plus the legal work. */
export function AttorneyWorkspace({
  workspace,
  back,
  userRole,
  currentUserId,
  onWorkspaceUpdated,
  command,
  onAskSteve,
  onSharingChanged,
  preferences,
  onUpdatePreferences,
  onDelete,
}: AttorneyWorkspaceProps) {
  const { matter } = workspace;
  // Administrators get a row of tabs. Attorneys stay on the case, with the rest under Attorney Tools.
  const tabbed = userRole === "admin";
  const [tab, setTab] = useState<AttorneyWorkspaceTab>(() =>
    tabbed ? attorneyTab(preferences?.defaultAttorneyTab) : "packet"
  );
  const [evidence, setEvidence] = useState<EvidenceSection>("facts");
  const [draftId, setDraftId] = useState<string>();
  const [dialog, setDialog] = useState<"details" | "share" | "accept" | "decline" | "delete" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const menu = useDismissableMenu();
  const workRef = useRef<HTMLDivElement>(null);
  /** Focus goes back to the button first, so a dialog opened from the menu returns there. */
  const closeMenu = () => {
    menu.setOpen(false);
    menu.triggerRef.current?.focus({ preventScroll: true });
  };

  // What was pressed often goes away with the section or question it belonged to, so
  // focus moves to the section that opened, or back to the button that leads to them all.
  const shown = useRef({ tab, dialog });
  useEffect(() => {
    const was = shown.current;
    shown.current = { tab, dialog };
    const at = document.activeElement;
    const button = menu.triggerRef.current;
    const lost = at === document.body;
    if (was.tab !== tab && (lost || at === button)) {
      (tab === "packet" ? button : workRef.current)?.focus({ preventScroll: true });
    } else if (was.dialog !== dialog && lost) button?.focus({ preventScroll: true });
  }, [tab, dialog, menu.triggerRef]);

  const delivered: DeliveredDocument[] = useMemo(
    () =>
      (workspace.drafts ?? [])
        .filter((d) => d.status === "ready_for_submission")
        .map((d) => ({ id: `draft:${d.id}`, title: d.title, approvedAt: d.approvedAt })),
    [workspace.drafts]
  );
  const page = useCasePage({
    workspace,
    onWorkspaceUpdated,
    command,
    delivered,
    afterUpload: "The case updates by itself once everything has been read.",
    caseName: "this case",
  });
  const tabsRef = useTabLine(tab, "[aria-current]");
  const { running, apply, files, unread, uploading, setProblem, openDocument, inspect, chooseFiles } = page;

  /** Review time per action, measured for the pilot and capped so breaks don't count. */
  const lastAction = useRef(Date.now());
  function reviewTime() {
    const ms = Math.min(Date.now() - lastAction.current, 10 * 60_000);
    lastAction.current = Date.now();
    return ms;
  }

  function openReview(refId?: string) {
    const item = workspace.workItems?.find((w) => w.id === refId);
    if (item?.refType === "draft" && item.refId) {
      setDraftId(item.refId);
      setTab("drafts");
      return;
    }
    setTab("packet");
    setTimeout(
      () =>
        (document.getElementById(`work-${refId}`) ?? document.getElementById("review-tasks"))?.scrollIntoView({
          block: "center",
        }),
      60
    );
  }

  useEffect(() => {
    if (command?.kind === "review") openReview(command.refId);
    else if (command?.kind === "timeline") setTab("packet");
    else if (command?.kind === "sharing") setDialog("share");
    else if (command?.kind === "drafting") setTab("drafts");
    else if (command?.kind === "facts") {
      setEvidence("facts");
      setTab("evidence");
    }
    // Runs once for each request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.id]);

  async function change(patch: Record<string, unknown>, key: string) {
    setBusy(key);
    setProblem(null);
    const result = await sendCaseChange(
      `/api/matters/${matter.id}`,
      "PATCH",
      { ...patch, reviewDurationMs: reviewTime() },
      "That wasn't saved. Please try again."
    );
    setBusy(null);
    if (result.workspace) {
      apply(result.workspace);
      setDialog(null);
    } else setProblem({ text: result.error!, retry: () => void change(patch, key) });
  }

  const [stageLabel, stageTone] = STAGE[matter.stage] ?? ["Open", "ai"];
  const pressing = (workspace.deadlines ?? []).filter((d) => deadlineStanding(d));
  const openReviews = (workspace.workItems ?? []).filter((w) => w.status !== "completed").length;

  return (
    <div className={`cw cw-counsel${page.layout}`} {...page.dropArea}>
      <div className="cw-status">
        <p>
          {back}
          <span className={`cp-status ${stageTone}`}>
            <i aria-hidden="true" />
            {stageLabel}
          </span>
          {matter.courtName && <span>{matter.courtName}</span>}
          {matter.docketNumber && <span>Docket {matter.docketNumber}</span>}
          <button type="button" onClick={() => setDialog("details")} className="cp-link">
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {matter.courtName ? "Edit" : "Add court"}
          </button>
        </p>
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
          {matter.stage !== "accepted" && (
            <button type="button" onClick={() => setDialog("accept")} className="lot-btn lot-btn-ghost at-btn">
              <Check className="h-4 w-4" aria-hidden="true" />
              Accept case
            </button>
          )}
          <div ref={menu.rootRef} className="cw-menu">
            <button
              ref={menu.triggerRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={menu.open}
              onClick={() => menu.setOpen((v) => !v)}
              className="lot-btn lot-btn-ghost at-btn"
            >
              <Wrench className="h-4 w-4" aria-hidden="true" />
              Attorney Tools
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
            {menu.open && (
              <div role="menu" onKeyDown={menu.onMenuKeyDown} onClick={closeMenu}>
                <Leaves like="menu" />
                {!tabbed && (
                  <>
                    {ATTORNEY_TAB_OPTIONS.filter((t) => t.id !== "packet").map((t) => (
                      <button key={t.id} type="button" role="menuitem" onClick={() => setTab(t.id)}>
                        {t.label}
                      </button>
                    ))}
                    <hr />
                  </>
                )}
                <button type="button" role="menuitem" onClick={() => setDialog("share")}>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  People on this case
                </button>
                <a role="menuitem" href={`/api/matters/${matter.id}/export?type=intake`}>
                  Download intake packet (PDF)
                </a>
                <a role="menuitem" href={`/api/matters/${matter.id}/export?type=binder`}>
                  Download court binder (PDF)
                </a>
                <hr />
                {READING.map(([label, detail, body], i) => (
                  <button
                    key={label}
                    type="button"
                    role="menuitem"
                    disabled={running || busy !== null || files.length === 0 || ((i === 0 || i === 2) && unread === 0)}
                    onClick={() => void change(body, "read")}
                  >
                    <span>
                      {label}
                      <small>{detail}</small>
                    </span>
                  </button>
                ))}
                {(matter.stage !== "declined" || onDelete) && <hr />}
                {matter.stage !== "declined" && (
                  <button type="button" role="menuitem" onClick={() => setDialog("decline")} className="danger">
                    Decline case
                  </button>
                )}
                {onDelete && (
                  <button type="button" role="menuitem" onClick={() => setDialog("delete")} className="danger">
                    Delete case
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {page.messages}
      {dialog === "delete" && onDelete && (
        <ConfirmNotice
          confirmLabel={busy ? "Deleting…" : "Delete case"}
          busy={busy !== null}
          onConfirm={async () => {
            setBusy("delete");
            await onDelete();
            setBusy(null);
            setDialog(null);
          }}
          onCancel={() => setDialog(null)}
        >
          Delete this case and everything in it, for everyone on it? This can&apos;t be undone.
        </ConfirmNotice>
      )}
      {(dialog === "accept" || dialog === "decline") && (
        <ConfirmNotice
          key={dialog}
          confirmLabel={busy ? "Saving…" : dialog === "accept" ? "Accept case" : "Decline case"}
          busy={busy !== null}
          onConfirm={() =>
            void change(
              dialog === "accept"
                ? {
                    stage: "accepted",
                    conflictStatus: "clear",
                    actionLabel: "MATTER_ACCEPTED_FOR_REPRESENTATION",
                    decisionNote: "The legal team reviewed the case and approved engagement.",
                  }
                : {
                    stage: "declined",
                    actionLabel: "MATTER_DECLINED",
                    decisionNote: "The legal team declined representation after review.",
                  },
              dialog
            )
          }
          onCancel={() => setDialog(null)}
        >
          {dialog === "accept"
            ? "Accept this case for representation? This also records that the conflict check is clear."
            : "Decline this case? The client will see it as closed."}
        </ConfirmNotice>
      )}
      {matter.conflictStatus !== "clear" && (
        <div className="cp-notice warn">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>
            <strong>Possible conflict of interest.</strong> {matter.conflictNotes}
          </span>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void change(
                {
                  conflictStatus: "clear",
                  stage: "attorney_review",
                  actionLabel: "CONFLICT_CLEARED_BY_ATTORNEY",
                  decisionNote: "The supervising attorney cleared the possible conflict after a manual check.",
                },
                "conflict"
              )
            }
          >
            Confirm it is clear
          </button>
        </div>
      )}
      {pressing.map((d) => (
        <div key={d.id} className="cp-notice bad" title={URGENCY_RULE}>
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <span>
            <strong>
              {deadlineStanding(d) === "late" ? "Past due" : "Urgent"}, {formatDay(d.dueDate, { alwaysYear: true })}.
            </strong>{" "}
            {d.title}. {d.basis?.source}
          </span>
        </div>
      ))}
      {running ? (
        <div role="status" className="cp-notice">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Reviewing the documents… This page updates by itself.</span>
        </div>
      ) : (
        unread > 0 && (
          <div className="cp-notice warn">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>
              {unread === 1 ? "1 document hasn't been read yet." : `${unread} documents haven't been read yet.`}
            </span>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void change({ reanalyze: true, retryFailedOnly: true }, "read")}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {busy === "read" ? "Starting…" : "Read them now"}
            </button>
          </div>
        )
      )}

      {tabbed ? (
        <nav ref={tabsRef} aria-label="Case sections" className="cw-tabs">
          {ATTORNEY_TAB_OPTIONS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === "packet" && openReviews > 0 && <span>{openReviews}</span>}
            </button>
          ))}
        </nav>
      ) : (
        tab !== "packet" && (
          <button type="button" onClick={() => setTab("packet")} className="cp-link">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to the case
          </button>
        )
      )}

      {tab === "packet" && (
        <ReviewTasks
          workspace={workspace}
          onOpenDraft={(id) => {
            setDraftId(id);
            setTab("drafts");
          }}
          onOpenEvidence={(section) => {
            setEvidence(section);
            setTab("evidence");
          }}
          onOpenDate={(refId) => page.showOnTimeline(refId ?? "")}
          onWorkspaceUpdated={apply}
        />
      )}
      {/* The viewer stays mounted beside every section, so a source never costs the reader their place. */}
      <div className={`cw-grid${tab === "packet" ? "" : " cw-work"}`}>
        <div
          ref={workRef}
          tabIndex={-1}
          className="cw-left"
          {...(tab === "packet"
            ? {}
            : { role: "region", "aria-label": ATTORNEY_TAB_OPTIONS.find((t) => t.id === tab)?.label })}
        >
          {tab === "packet" && (
            <>
              <SummaryPanel workspace={workspace} audience="counsel" onViewPdf={() => openDocument(SUMMARY_ID)} />
              <StrengthPanel workspace={workspace} />
              <LikelihoodPanel
                workspace={workspace}
                assessor={userRole === "attorney" ? currentUserId : undefined}
                onWorkspaceUpdated={apply}
                onAskSteve={(question) => onAskSteve(undefined, question)}
              />
              <TodoPanel
                workspace={workspace}
                audience="counsel"
                userId={currentUserId}
                onOpen={page.showOnTimeline}
              />
              <KeyFactsPanel
                workspace={workspace}
                audience="counsel"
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
            </>
          )}
          {tab === "memo" && (
            <AttorneyMemo
              workspace={workspace}
              userRole={userRole}
              currentUserId={currentUserId}
              onInspectAnchor={inspect}
              onWorkspaceUpdated={apply}
            />
          )}
          {tab === "evidence" && (
            <EvidenceReview
              workspace={workspace}
              section={evidence}
              onSectionChange={setEvidence}
              reviewTime={reviewTime}
              onInspectAnchor={inspect}
              onWorkspaceUpdated={apply}
            />
          )}
          {tab === "drafts" && (
            <DraftingStudioTab
              key={draftId ?? "all"}
              workspace={workspace}
              userRole={userRole}
              currentUserId={currentUserId}
              openDraftId={draftId}
              onWorkspaceUpdated={apply}
              onSelectAnchor={inspect}
            />
          )}
        </div>
        {page.viewer}
      </div>

      {tab === "packet" && (
        <CaseJourney
          workspace={workspace}
          userId={currentUserId}
          userRole={userRole}
          audience="counsel"
          focus={page.timelineFocus}
          onFocused={page.timelineFocused}
          preferences={preferences}
          onUpdatePreferences={onUpdatePreferences}
          onInspectAnchor={inspect}
          onUpload={(requestKey) => chooseFiles({ requestKey })}
          onAskSteve={onAskSteve}
          onReview={openReview}
          onWorkspaceUpdated={apply}
        />
      )}

      {page.filesOpen && (
        <FileIndexDialog
          workspace={workspace}
          audience="counsel"
          delivered={delivered}
          userId={currentUserId}
          uploading={uploading}
          onOpen={openDocument}
          onInspectAnchor={inspect}
          onUpload={() => chooseFiles()}
          onReplace={(id) => chooseFiles({ replaces: id })}
          onWorkspaceUpdated={apply}
          onClose={() => page.setFilesOpen(false)}
        />
      )}
      {dialog === "details" && (
        <CaseDetailsDialog matter={matter} counsel onSaved={apply} onClose={() => setDialog(null)} />
      )}
      {dialog === "share" && (
        <MatterShareModal
          matterId={matter.id}
          matterTitle={matter.title}
          defaultEmail={matter.clientEmail}
          onRequestsChanged={onSharingChanged}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
