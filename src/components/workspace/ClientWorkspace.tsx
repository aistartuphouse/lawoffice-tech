"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  FileSearch,
  FolderCheck,
  HelpCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type {
  ClientWorkspaceTab,
  ExtractedFact,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserPreferences,
  VerificationStatus,
} from "@/lib/domain/types";
import { uploadMatterFiles } from "@/lib/client/upload-files";
import {
  clientVisibleFacts as selectClientVisibleFacts,
  datedFacts,
  formatUsd,
  type ClientTask,
} from "@/lib/client/case-overview";
import { CaseHeader } from "@/components/client/CaseHeader";
import { CaseOverview } from "@/components/client/CaseOverview";
import { NextLegalStepsTab } from "./NextLegalStepsTab";
import { DeadlinesTab } from "./DeadlinesTab";
import { DeadlineCalendarTab } from "./DeadlineCalendarTab";
import { MatterChatBox } from "./MatterChatBox";
import { FileIndexModal } from "./FileIndexModal";
import { DocumentsVaultView } from "./DocumentsVaultView";

interface ClientWorkspaceProps {
  workspace: MatterWorkspace;
  currentUserId: string;
  activeTab?: ClientTab;
  onTabChange?: (tab: ClientTab) => void;
  /** Every case the client can switch to, including this one. */
  cases: Array<{ id: string; title: string }>;
  switchingCase?: boolean;
  onSwitchCase: (matterId: string) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  /** Calendar display choices, which are made on the calendar itself. */
  preferences?: UserPreferences;
  onUpdatePreferences?: (patch: Partial<UserPreferences>) => void;
}

export type ClientTab = ClientWorkspaceTab;

type TaskSection = "deadlines" | "calendar" | "next-steps";

const STEVE = {
  name: "Steve",
  role: "AI case assistant, not a lawyer",
  avatarSrc: "/steve-avatar.webp",
};

function clientFactBadge(status: VerificationStatus) {
  switch (status) {
    case "attorney_approved":
      return {
        label: "Confirmed by Counsel",
        cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
      };
    case "verified_quote":
      return {
        label: "Linked to Document",
        cls: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
      };
    case "client_claim_unverified":
      return {
        label: "Your Statement",
        cls: "bg-amber-500/20 text-amber-200 border-amber-400/35",
      };
    case "needs_client_clarification":
      return {
        label: "Question Pending",
        cls: "bg-purple-500/20 text-purple-200 border-purple-400/35",
      };
    default:
      return {
        label: "Record Note",
        cls: "bg-slate-600/30 text-slate-300 border-slate-500/35",
      };
  }
}

export function ClientWorkspace({
  workspace,
  currentUserId,
  activeTab: controlledTab,
  onTabChange,
  cases,
  switchingCase = false,
  onSwitchCase,
  onWorkspaceUpdated,
  preferences,
  onUpdatePreferences,
}: ClientWorkspaceProps) {
  const { matter, documents, pagesByDocument, facts, questions } = workspace;
  const firstDocId =
    (documents.find((d) => d.ingestionStatus !== "duplicate") ?? documents[0])
      ?.id ?? null;

  const [internalTab, setInternalTab] = useState<ClientTab>("dashboard");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: ClientTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  /** The part of the tasks page to bring into view; a new object each time. */
  const [taskTarget, setTaskTarget] = useState<{ section: TaskSection } | null>(
    null
  );
  const [docViewerOpen, setDocViewerOpen] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(firstDocId);
  const [selectedPage, setSelectedPage] = useState<number>(1);
  const [activeAnchor, setActiveAnchor] = useState<SourceQuoteAnchor | null>(
    null
  );
  const [inspectCount, setInspectCount] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [taskError, setTaskError] = useState<{
    message: string;
    retry: () => void;
  } | null>(null);
  const [clientAnswers, setClientAnswers] = useState<Record<string, string>>({});
  const [fileIndexOpen, setFileIndexOpen] = useState(false);
  const [timelineOrder, setTimelineOrder] = useState<"asc" | "desc">("asc");
  const [showUndatedInTimeline, setShowUndatedInTimeline] = useState(false);
  const [calendarFocusDate, setCalendarFocusDate] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    setSelectedDocId(firstDocId);
    setSelectedPage(1);
    setActiveAnchor(null);
    setTaskError(null);
    setNotice(null);
    setFileIndexOpen(false);
  }, [matter.id]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  const analysisJob = workspace.analysisJob;
  const analysisRunning = Boolean(analysisJob?.running);
  const onWorkspaceUpdatedRef = useRef(onWorkspaceUpdated);
  onWorkspaceUpdatedRef.current = onWorkspaceUpdated;

  const lastActionAtRef = useRef(0);
  function applyActionResult(ws: MatterWorkspace) {
    lastActionAtRef.current = Date.now();
    onWorkspaceUpdated(ws);
  }

  const continuingRef = useRef(false);
  useEffect(() => {
    if (!analysisRunning) {
      continuingRef.current = false;
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const maybeContinue = (job?: {
      needsContinuation?: boolean;
      stalled?: boolean;
    }) => {
      if (!job?.needsContinuation || continuingRef.current || cancelled) return;
      continuingRef.current = true;
      void fetch(`/api/matters/${matter.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          continueAnalysis: true,
          isStallRecovery: Boolean(job.stalled),
        }),
      })
        .catch(() => {})
        .finally(() => {
          continuingRef.current = false;
        });
    };

    maybeContinue(analysisJob);

    const poll = async () => {
      const startedAt = Date.now();
      try {
        const res = await fetch(`/api/matters/${matter.id}`, {
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (
            !cancelled &&
            data.workspace &&
            lastActionAtRef.current <= startedAt
          ) {
            onWorkspaceUpdatedRef.current(data.workspace);
            maybeContinue(data.workspace.analysisJob);
          }
        }
      } catch {
        // retry automatically
      }
      if (!cancelled) timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 2000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [matter.id, analysisRunning, analysisJob?.needsContinuation]);

  function inspectAnchor(anchor: SourceQuoteAnchor) {
    setSelectedDocId(anchor.documentId);
    setSelectedPage(anchor.pageNumber);
    setActiveAnchor(anchor);
    // The overview has its own viewer beside the evidence, so stay there.
    if (activeTab === "dashboard") {
      setInspectCount((n) => n + 1);
      return;
    }
    setDocViewerOpen(true);
    setActiveTab("documents");
  }

  function openTasks(section: TaskSection, focusDate?: string) {
    if (focusDate) setCalendarFocusDate(focusDate);
    setActiveTab("tasks");
    setTaskTarget({ section });
  }

  useEffect(() => {
    if (!taskTarget || activeTab !== "tasks") return;
    // The checklist comes first, so show the page from its title.
    if (taskTarget.section === "next-steps") {
      window.scrollTo({ top: 0 });
      return;
    }
    document
      .getElementById(`cp-${taskTarget.section}`)
      ?.scrollIntoView({ block: "start" });
  }, [taskTarget, activeTab]);

  function openTab(tab: ClientTab) {
    if (tab === "documents") setDocViewerOpen(false);
    setActiveTab(tab);
    window.scrollTo({ top: 0 });
  }

  function handleTaskAction(task: ClientTask) {
    if (task.action === "answer") openTab("messages");
    else if (task.action === "upload") uploadInputRef.current?.click();
    else if (task.action === "calendar") openTasks("calendar", task.dueDate);
    else openTasks("next-steps");
  }

  async function handleRetryScan() {
    setBusyAction("retry-scan");
    setTaskError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reanalyze: true, retryFailedOnly: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) throw new Error("scan not restarted");
      applyActionResult(data.workspace);
    } catch {
      setTaskError({
        message: "Could not restart file scanning. Please try again.",
        retry: () => void handleRetryScan(),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddMoreFiles(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    // Copy now: a FileList empties when its input is reset, which broke Retry.
    const filesSnapshot = Array.from(files);
    setBusyAction("add-files");
    setTaskError(null);
    setNotice(null);
    try {
      const items = filesSnapshot.map((f) => ({
        file: f,
        relativePath:
          (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
          f.name,
      }));
      const res = await uploadMatterFiles(matter.id, items);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTaskError({
          message:
            typeof data.error === "string"
              ? data.error
              : "Could not upload files. Please try again.",
          retry: () => void handleAddMoreFiles(filesSnapshot),
        });
        return;
      }
      if (data.workspace) applyActionResult(data.workspace);
      setNotice(
        filesSnapshot.length === 1
          ? `${filesSnapshot[0].name} was uploaded.`
          : `${filesSnapshot.length} files were uploaded.`
      );
    } catch {
      setTaskError({
        message: "Could not upload files. Please try again.",
        retry: () => void handleAddMoreFiles(filesSnapshot),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAnswerClarification(qId: string) {
    const val = (clientAnswers[qId] || "").trim();
    if (!val) return;
    setBusyAction(`q-${qId}`);
    setTaskError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}/questions/${qId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientAnswer: val, durationMs: 20000 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTaskError({
          message: "Could not submit your reply. Please try again.",
          retry: () => void handleAnswerClarification(qId),
        });
        return;
      }
      if (data.workspace) {
        applyActionResult(data.workspace);
        setClientAnswers((prev) => ({ ...prev, [qId]: "" }));
      }
    } catch {
      setTaskError({
        message: "Could not submit your reply. Please try again.",
        retry: () => void handleAnswerClarification(qId),
      });
    } finally {
      setBusyAction(null);
    }
  }

  const unscannedCount = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.ingestionStatus === "pending_ai_scan" ||
          d.ingestionStatus === "ai_scan_failed"
      ).length,
    [documents]
  );

  const clientVisibleFacts = useMemo(
    () => selectClientVisibleFacts(facts),
    [facts]
  );

  const datedTimelineFacts = useMemo(
    () => datedFacts(clientVisibleFacts, timelineOrder),
    [clientVisibleFacts, timelineOrder]
  );

  const undatedTimelineFacts = useMemo(
    () => clientVisibleFacts.filter((f) => !f.eventDate),
    [clientVisibleFacts]
  );

  function renderClientFactCard(f: ExtractedFact) {
    const badge = clientFactBadge(f.verificationStatus);
    return (
      <div
        key={f.id}
        className="min-w-0 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3.5 ja-card"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              {f.category.replace(/_/g, " ")}
            </span>
            {f.eventDate && (
              <span className="rounded bg-[#081C38] px-1.5 py-0.5 font-mono-code text-[11px] font-medium text-slate-200">
                {f.eventDate}
              </span>
            )}
            {f.amountCents !== undefined && (
              <span className="rounded bg-[#081C38] px-1.5 py-0.5 font-mono-code text-[11px] font-semibold text-white">
                {formatUsd(f.amountCents)}
              </span>
            )}
          </div>
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}
          >
            {badge.label}
          </span>
        </div>

        <h4 className="ja-wrap mt-1.5 text-sm font-semibold text-white">
          {f.title}
        </h4>
        <p className="ja-wrap mt-1 text-xs leading-relaxed text-slate-300">
          {f.summary}
        </p>

        {f.anchor && (
          <div className="mt-2.5 border-t border-sky-400/15 pt-2">
            <button
              type="button"
              onClick={() => inspectAnchor(f.anchor!)}
              className={`ja-btn inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1 text-left text-xs font-medium ${
                activeAnchor?.documentId === f.anchor.documentId &&
                activeAnchor?.charStart === f.anchor.charStart
                  ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                  : "border-sky-400/25 bg-[#081C38] text-[#00A8FF] hover:border-[#00A8FF]"
              }`}
            >
              <FileSearch className="h-3.5 w-3.5 shrink-0 text-[#00A8FF]" />
              <span className="ja-wrap">
                {f.anchor.documentName} · p.{f.anchor.pageNumber}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="cp-workspace">
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        aria-label="Upload documents"
        data-testid="client-upload-input"
        onChange={(e) => {
          void handleAddMoreFiles(e.target.files);
          e.target.value = "";
        }}
        className="hidden"
      />

      <CaseHeader
        matter={matter}
        cases={cases}
        switchingCase={switchingCase}
        uploading={busyAction === "add-files"}
        onSwitchCase={onSwitchCase}
        onUpload={() => uploadInputRef.current?.click()}
        onContactAttorney={() => openTab("messages")}
      />

      {activeTab !== "dashboard" && (
        <button
          type="button"
          onClick={() => openTab("dashboard")}
          className="cp-link cp-back-to-case"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to case
        </button>
      )}

      {taskError && (
        <div role="alert" className="cp-notice bad">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <span>{taskError.message}</span>
          <button type="button" onClick={taskError.retry}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Try again
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="cp-notice good">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}
      {analysisJob && (
        <div role="status" aria-live="polite" className="cp-notice">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>
            We&rsquo;re reading your documents. This page updates by itself as
            dates and evidence are found.
          </span>
        </div>
      )}
      {!analysisRunning && unscannedCount > 0 && (
        <div className="cp-notice warn">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <span>
            {unscannedCount === 1
              ? "1 uploaded document hasn't been read yet."
              : `${unscannedCount} uploaded documents haven't been read yet.`}
          </span>
          <button
            type="button"
            disabled={busyAction === "retry-scan"}
            onClick={() => void handleRetryScan()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {busyAction === "retry-scan" ? "Starting..." : "Read them now"}
          </button>
        </div>
      )}

      {activeTab === "dashboard" && (
        <CaseOverview
          workspace={workspace}
          currentUserId={currentUserId}
          timelineOrder={timelineOrder}
          selectedDocId={selectedDocId}
          selectedPage={selectedPage}
          activeAnchor={activeAnchor}
          inspectCount={inspectCount}
          uploading={busyAction === "add-files"}
          onInspectAnchor={inspectAnchor}
          onSelectDocument={(docId) => {
            setSelectedDocId(docId);
            setSelectedPage(1);
            setActiveAnchor(null);
          }}
          onPageChange={setSelectedPage}
          onWorkspaceUpdated={applyActionResult}
          onUpload={() => uploadInputRef.current?.click()}
          onTaskAction={handleTaskAction}
          onOpenDocuments={() => openTab("documents")}
          onOpenEvidence={() => openTab("evidence")}
          onOpenTasks={() => openTasks("next-steps")}
          onOpenTimeline={() => openTab("timeline")}
        />
      )}

      {/* Full-Page View Headers (matching lawoffice-tech/main/portal/index.html) */}
      {activeTab === "documents" && (
        <div className="space-y-4">
          <div className="lot-view-head mb-1">
            <div>
              <h1 className="lot-view-title">Document Vault.</h1>
              <p className="lot-view-sub">
                Secure upload and source inspection. Click any document to view original pages and extracted text.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFileIndexOpen(true)}
              className="lot-btn lot-btn-primary lot-btn-sm"
            >
              <FolderCheck className="h-3.5 w-3.5" />
              File Index &amp; Upload ({documents.length})
            </button>
          </div>
          <DocumentsVaultView
            matterId={matter.id}
            documents={documents}
            pagesByDocument={pagesByDocument}
            selectedDocId={selectedDocId}
            selectedPage={selectedPage}
            activeAnchor={activeAnchor}
            viewerOpen={docViewerOpen}
            analysisRunning={analysisRunning}
            analysisPhase={analysisJob?.phase}
            defaultShowTextLayer
            showRetryScanButtons={false}
            busyAction={busyAction}
            onOpenViewer={(docId, page) => {
              setSelectedDocId(docId);
              setSelectedPage(page || 1);
              setActiveAnchor(null);
              setDocViewerOpen(true);
            }}
            onCloseViewer={() => setDocViewerOpen(false)}
            onSelectDoc={(docId, p) => {
              setSelectedDocId(docId);
              setSelectedPage(p || 1);
            }}
            onOpenUploadModal={() => setFileIndexOpen(true)}
          />
        </div>
      )}

      {activeTab === "timeline" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Timeline.</h1>
            <p className="lot-view-sub">
              Events and evidence organized chronologically from your uploaded records.
            </p>
          </div>
        </div>
      )}

      {activeTab === "evidence" && (
        <div className="space-y-4">
          <div className="lot-view-head mb-2">
            <div>
              <h1 className="lot-view-title">Evidence Map.</h1>
              <p className="lot-view-sub">
                Facts, documents, and communications connected back to their source pages.
              </p>
            </div>
          </div>
          {clientVisibleFacts.length === 0 ? (
            <div className="lot-empty-card">
              <div className="big">No evidence items yet</div>
              <p>Upload contracts, invoices, notices, or emails and citations will appear here automatically.</p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {clientVisibleFacts.map(renderClientFactCard)}
            </div>
          )}
        </div>
      )}

      {activeTab === "messages" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Messages.</h1>
            <p className="lot-view-sub">
              Questions and follow-ups from your legal team, kept separate from AI chat.
              You can reply to any question here. Starting a new conversation from
              the portal isn&rsquo;t available yet.
            </p>
          </div>
        </div>
      )}

      {activeTab === "tasks" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Tasks &amp; Deadlines.</h1>
            <p className="lot-view-sub">
              Recommended next steps, dates you enter, dates spotted in your records, and your calendar.
            </p>
          </div>
        </div>
      )}

      {activeTab === "tasks" && (
        <div className="cp-task-page">
          <section id="cp-next-steps" aria-label="Next steps" className="lot-panel">
            <NextLegalStepsTab
              workspace={workspace}
              analysisRunning={analysisRunning}
              onWorkspaceUpdated={applyActionResult}
              onJumpToDate={(iso) => openTasks("calendar", iso)}
            />
          </section>
          <section id="cp-deadlines" aria-label="Dates and deadlines" className="lot-panel">
            <DeadlinesTab
              workspace={workspace}
              userRole="client"
              onWorkspaceUpdated={applyActionResult}
              onInspectAnchor={inspectAnchor}
              onOpenCalendar={(iso) => openTasks("calendar", iso)}
            />
          </section>
          <section id="cp-calendar" aria-label="Calendar" className="lot-panel">
            <DeadlineCalendarTab
              workspace={workspace}
              userRole="client"
              initialFocusDate={calendarFocusDate}
              accountPrefs={preferences}
              onAccountPrefsChange={onUpdatePreferences}
              onWorkspaceUpdated={applyActionResult}
              onInspectAnchor={inspectAnchor}
            />
          </section>
        </div>
      )}

      {(activeTab === "timeline" || activeTab === "messages") && (
        <div className="lot-panel overflow-hidden min-w-0 text-[#F2F6FF]">
          <div
            key={`${activeTab}-${timelineOrder}`}
            className="ja-fade-in min-w-0 space-y-4 p-5"
          >
            {activeTab === "timeline" && (
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-mono-code text-xs font-semibold uppercase tracking-wider text-[#93A6C7]">
                    Chronological Event Sequence ({datedTimelineFacts.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setTimelineOrder((o) => (o === "asc" ? "desc" : "asc"))
                    }
                    className="ja-btn inline-flex items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2.5 py-1 text-[11px] text-[#00A8FF]"
                  >
                    <ArrowDownUp className="h-3 w-3" />
                    {timelineOrder === "asc" ? "Oldest First" : "Newest First"}
                  </button>
                </div>

                {datedTimelineFacts.length === 0 ? (
                  <p className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3 text-xs text-[#93A6C7]">
                    No dated events found in your uploaded files yet.
                  </p>
                ) : (
                  <div className="lot-tl">
                    {datedTimelineFacts.map((f) => (
                      <div key={f.id} className="lot-tl-item">
                        {renderClientFactCard(f)}
                      </div>
                    ))}
                  </div>
                )}

                {undatedTimelineFacts.length > 0 && (
                  <div className="border-t border-sky-400/15 pt-3">
                    <button
                      type="button"
                      aria-expanded={showUndatedInTimeline}
                      onClick={() => setShowUndatedInTimeline((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00A8FF] hover:underline"
                    >
                      <ChevronRight
                        className={`h-3.5 w-3.5 transition-transform duration-300 ${
                          showUndatedInTimeline ? "rotate-90" : "rotate-0"
                        }`}
                      />
                      {showUndatedInTimeline ? "Hide" : "Show"} Undated Terms &amp; Background Details ({undatedTimelineFacts.length})
                    </button>
                    <div
                      aria-hidden={!showUndatedInTimeline}
                      className={`lot-accordion${showUndatedInTimeline ? " open" : ""}`}
                    >
                      <div className="lot-accordion-inner">
                        <div className="mt-2.5 space-y-2.5">
                          {undatedTimelineFacts.map(renderClientFactCard)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "messages" && (
              <div className="min-w-0 space-y-3">
                <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#93A6C7]">
                  <HelpCircle className="h-3.5 w-3.5 shrink-0 text-purple-400" />
                  Questions from Your Legal Team ({questions.length})
                </h3>
                {questions.length === 0 ? (
                  <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3.5 text-xs text-[#93A6C7]">
                    No follow-up questions right now. When your attorney needs clarification or extra records, their questions will appear here.
                  </div>
                ) : (
                  questions.map((q) => (
                    <div
                      key={q.id}
                      className="min-w-0 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3 text-xs ja-card"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="ja-wrap min-w-0 font-semibold text-white">
                          {q.question}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 font-mono-code text-[10px] uppercase ${
                            q.status === "answered"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-amber-500/20 text-amber-200"
                          }`}
                        >
                          {q.status}
                        </span>
                      </div>
                      <p className="ja-wrap mt-1 text-[#93A6C7]">{q.reason}</p>
                      {q.clientAnswer ? (
                        <p className="ja-wrap mt-2 rounded border border-emerald-500/30 bg-emerald-950/35 p-2 text-emerald-200">
                          <strong className="text-white">Your response:</strong>{" "}
                          {q.clientAnswer}
                        </p>
                      ) : (
                        <div className="mt-2 flex gap-2">
                          <input
                            value={clientAnswers[q.id] || ""}
                            onChange={(e) =>
                              setClientAnswers((prev) => ({
                                ...prev,
                                [q.id]: e.target.value,
                              }))
                            }
                            placeholder="Type your reply..."
                            className="min-w-0 flex-1 rounded border border-sky-400/25 bg-[#061329] px-2.5 py-1 text-xs text-white placeholder-[#93A6C7]/50 focus:border-[#00A8FF] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={
                              busyAction === `q-${q.id}` ||
                              !(clientAnswers[q.id] || "").trim()
                            }
                            onClick={() => void handleAnswerClarification(q.id)}
                            className="ja-btn rounded bg-[#087CFF] px-3 py-1 text-xs font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-45"
                          >
                            {busyAction === `q-${q.id}` ? "Saving..." : "Reply"}
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

          </div>
        </div>
      )}

      <FileIndexModal
        open={fileIndexOpen}
        matterId={matter.id}
        documents={documents}
        pagesByDocument={pagesByDocument}
        analysisRunning={analysisRunning}
        uploading={busyAction === "add-files"}
        busyAction={busyAction}
        showRetryScanButtons={false}
        onClose={() => setFileIndexOpen(false)}
        onUploadFiles={handleAddMoreFiles}
        onInspectDocument={(docId, page) => {
          setSelectedDocId(docId);
          setSelectedPage(page);
          setActiveAnchor(null);
          setDocViewerOpen(true);
          setActiveTab("documents");
        }}
      />

      <MatterChatBox
        persona={STEVE}
        contextLinks={[
          { label: "Documents", onSelect: () => openTab("documents") },
          { label: "Tasks", onSelect: () => openTasks("next-steps") },
          { label: "Deadlines", onSelect: () => openTasks("deadlines") },
        ]}
        matterId={matter.id}
        matterTitle={matter.title}
        onInspectAnchor={inspectAnchor}
      />
    </div>
  );
}
