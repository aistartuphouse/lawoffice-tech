"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  Calendar,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  FileSearch,
  FileText,
  FolderCheck,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  ExtractedFact,
  MatterWorkspace,
  SourceQuoteAnchor,
  VerificationStatus,
} from "@/lib/domain/types";
import { getClientStageDisplay } from "@/lib/domain/client-stage-labels";
import { uploadMatterFiles } from "@/lib/client/upload-files";
import { resolveClientNextSteps } from "@/lib/pipeline/client-steps";
import { SourceViewer } from "./SourceViewer";
import { ClientRolePanel } from "./ClientRolePanel";
import { OpposingPartyPanel } from "./OpposingPartyPanel";
import { NextLegalStepsTab } from "./NextLegalStepsTab";
import { DeadlinesTab } from "./DeadlinesTab";
import { DeadlineCalendarTab } from "./DeadlineCalendarTab";
import { DraftingStudioTab } from "./DraftingStudioTab";
import { MatterChatBox } from "./MatterChatBox";
import { FileIndexModal } from "./FileIndexModal";

interface ClientWorkspaceProps {
  workspace: MatterWorkspace;
  currentUserId: string;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onBackToDashboard?: () => void;
  defaultShowTextLayer?: boolean;
  compactMode?: boolean;
}

type ClientTab =
  | "overview"
  | "timeline"
  | "questions"
  | "next_steps"
  | "deadlines"
  | "calendar"
  | "drafting";

function formatUsd(cents?: number): string {
  if (cents === undefined || cents === null) return "—";
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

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
  onWorkspaceUpdated,
  onBackToDashboard,
  defaultShowTextLayer = true,
  compactMode = false,
}: ClientWorkspaceProps) {
  const { matter, documents, pagesByDocument, facts, questions, metrics } =
    workspace;

  const [activeTab, setActiveTab] = useState<ClientTab>("overview");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(
    documents[0]?.id || null
  );
  const [selectedPage, setSelectedPage] = useState<number>(1);
  const [activeAnchor, setActiveAnchor] = useState<SourceQuoteAnchor | null>(
    null
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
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
    setSelectedDocId(documents[0]?.id || null);
    setSelectedPage(1);
    setActiveAnchor(null);
    setTaskError(null);
    setFileIndexOpen(false);
  }, [matter.id]);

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
      if (res.ok && data.workspace) applyActionResult(data.workspace);
    } catch {
      setTaskError({
        message: "Could not restart file scanning. Please try again.",
        retry: () => void handleRetryScan(),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddMoreFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const filesSnapshot = Array.from(fileList);
    setBusyAction("add-files");
    setTaskError(null);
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
          retry: () => void handleAddMoreFiles(fileList),
        });
        return;
      }
      if (data.workspace) applyActionResult(data.workspace);
    } catch {
      setTaskError({
        message: "Could not upload files. Please try again.",
        retry: () => void handleAddMoreFiles(fileList),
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

  const stageInfo = getClientStageDisplay(matter.stage);
  const parsedCoverageCount =
    metrics.coverage.parsedOk + metrics.coverage.ocrCompleted;
  const unscannedCount = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.ingestionStatus === "pending_ai_scan" ||
          d.ingestionStatus === "ai_scan_failed"
      ).length,
    [documents]
  );

  const clientSteps = useMemo(() => resolveClientNextSteps(workspace), [workspace]);
  const completedStepsCount = clientSteps.filter((s) => s.completed).length;
  const pendingQuestions = useMemo(
    () => questions.filter((q) => q.status === "pending"),
    [questions]
  );

  const openDeadlinesCount = useMemo(
    () =>
      (workspace.deadlines || []).filter(
        (d) =>
          !d.completed &&
          !(
            d.entryType === "client_suggestion" &&
            d.suggestionStatus === "declined"
          )
      ).length,
    [workspace.deadlines]
  );

  const clientVisibleFacts = useMemo(
    () =>
      facts.filter(
        (f) =>
          f.verificationStatus !== "attorney_rejected" &&
          f.verificationStatus !== "unverified_inference"
      ),
    [facts]
  );

  const datedTimelineFacts = useMemo(
    () =>
      clientVisibleFacts
        .filter((f) => Boolean(f.eventDate))
        .slice()
        .sort((a, b) => {
          const cmp = (a.eventDate || "").localeCompare(b.eventDate || "");
          return timelineOrder === "asc" ? cmp : -cmp;
        }),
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
              {f.category.replace("_", " ")}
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
    <div className="ja-fade-in space-y-4">
      {analysisJob && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-[#00A8FF]/40 bg-[#081C38] px-4 py-3 text-xs text-sky-100 shadow-md"
        >
          <div className="flex items-start gap-2.5">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
            <div>
              <p className="font-semibold text-white">
                Organizing your uploaded files...
              </p>
              <p className="mt-0.5 text-[#93A6C7]">
                Your files are safely stored — timeline updates and key dates appear here automatically.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Client Case Status Header */}
      <div className="min-w-0 rounded-xl border border-sky-400/25 bg-[#061329] p-4 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {onBackToDashboard && (
                <button
                  type="button"
                  onClick={onBackToDashboard}
                  className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 bg-[#02050B]/80 px-2.5 py-1 text-xs font-medium text-[#F2F6FF] hover:border-[#00A8FF] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5 text-[#00A8FF]" />
                  Back to Dashboard
                </button>
              )}
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono-code text-[11px] font-semibold uppercase ${stageInfo.badgeClass}`}
              >
                {stageInfo.label}
              </span>
              {matter.urgency === "critical_deadline" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/25 px-2.5 py-0.5 font-mono-code text-[11px] font-semibold uppercase text-rose-200">
                  <ShieldAlert className="h-3 w-3" />
                  Urgent Deadline: {matter.hardDeadlineDate}
                </span>
              )}
            </div>
            <h2 className="ja-wrap mt-2.5 text-xl font-bold text-white">
              {matter.title}
            </h2>
            <p className="ja-wrap mt-1 text-xs leading-relaxed text-[#93A6C7]">
              {stageInfo.description} · Opposing:{" "}
              <strong className="text-white">{matter.opposingParty}</strong> ·{" "}
              {matter.disputeType} · {matter.jurisdiction} · Amount:{" "}
              <strong className="text-white">
                {formatUsd(matter.claimedAmountCents)}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFileIndexOpen(true)}
              aria-expanded={fileIndexOpen}
              className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#081C38] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#00A8FF] hover:text-white"
            >
              <FolderCheck className="h-3.5 w-3.5 text-[#00A8FF]" />
              File Index ({documents.length})
            </button>
            <a
              href={`/api/matters/${matter.id}/export?type=intake`}
              className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#081C38] px-3 py-1.5 text-xs font-medium text-[#00A8FF] hover:border-[#00A8FF]"
            >
              <Download className="h-3.5 w-3.5" />
              Case Summary (PDF)
            </a>
            <span className="rounded-lg border border-[#C9A45C]/40 bg-[#C9A45C]/10 px-3 py-1.5 text-xs font-medium text-[#C9A45C]">
              Client View · Counsel Reviews Approvals
            </span>
          </div>
        </div>

        {/* Strictly Read-Only Party & Role Panels */}
        <ClientRolePanel
          matterId={matter.id}
          assessment={matter.clientRole}
          readOnly
          onWorkspaceUpdated={applyActionResult}
          onInspectAnchor={inspectAnchor}
        />
        <OpposingPartyPanel
          matterId={matter.id}
          opposingParty={matter.opposingParty}
          opposingAliases={matter.opposingAliases}
          assessment={matter.opposingPartyAssessment}
          readOnly
          onWorkspaceUpdated={applyActionResult}
          onInspectAnchor={inspectAnchor}
        />

        {/* 4 Client Summary Pills */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Uploaded Records
            </p>
            <p className="mt-0.5 text-sm font-semibold text-white">
              {analysisRunning && parsedCoverageCount === 0 ? (
                <span className="inline-flex items-center gap-1.5 text-[#00A8FF]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Organizing ({metrics.coverage.totalFiles})...
                </span>
              ) : (
                `${parsedCoverageCount} / ${metrics.coverage.totalFiles} readable`
              )}
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Questions from Counsel
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold ${
                pendingQuestions.length > 0 ? "text-purple-200" : "text-emerald-300"
              }`}
            >
              {pendingQuestions.length > 0
                ? `${pendingQuestions.length} waiting for reply`
                : "All caught up"}
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Upcoming Deadlines
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#00A8FF]">
              {openDeadlinesCount} open date{openDeadlinesCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Your Checklist
            </p>
            <p className="mt-0.5 text-sm font-semibold text-white">
              {completedStepsCount} / {clientSteps.length} completed
            </p>
          </div>
        </div>

        {pendingQuestions.length > 0 && activeTab !== "questions" && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-400/35 bg-purple-950/35 px-3.5 py-2 text-xs text-purple-100">
            <span>
              <strong>Action Needed:</strong> Your legal team has{" "}
              {pendingQuestions.length} follow-up question
              {pendingQuestions.length === 1 ? "" : "s"} waiting for your reply.
            </span>
            <button
              type="button"
              onClick={() => setActiveTab("questions")}
              className="rounded bg-purple-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-purple-500"
            >
              Answer Now
            </button>
          </div>
        )}

        {taskError && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/45 px-3.5 py-2 text-xs text-rose-100"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
              {taskError.message}
            </span>
            <button
              type="button"
              onClick={taskError.retry}
              className="inline-flex items-center gap-1 rounded border border-rose-300/40 bg-rose-900/60 px-2.5 py-1 font-semibold text-white hover:bg-rose-800/70"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          </div>
        )}

        {!analysisRunning && unscannedCount > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-950/30 px-3.5 py-2 text-xs text-amber-100">
            <span>
              {unscannedCount} uploaded file(s) still need to be scanned.
            </span>
            <button
              type="button"
              disabled={busyAction === "retry-scan"}
              onClick={() => void handleRetryScan()}
              className="inline-flex items-center gap-1 rounded border border-amber-300/40 bg-amber-900/50 px-2.5 py-1 font-semibold text-white hover:bg-amber-800/60 disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" />
              {busyAction === "retry-scan" ? "Scanning..." : "Scan Files"}
            </button>
          </div>
        )}
      </div>

      {/* Client Workspace Navigation Tabs */}
      <nav
        aria-label="Client case sections"
        className="grid w-full grid-cols-2 gap-1.5 rounded-xl border border-sky-400/20 bg-[#061329]/95 p-1.5 shadow-md sm:grid-cols-4 lg:grid-flow-col lg:auto-cols-fr"
      >
        {[
          { id: "overview" as ClientTab, label: "Case Overview", icon: ShieldCheck },
          {
            id: "timeline" as ClientTab,
            label: `Case Timeline (${datedTimelineFacts.length})`,
            icon: Clock,
          },
          {
            id: "questions" as ClientTab,
            label: `Questions (${questions.length})`,
            icon: HelpCircle,
          },
          {
            id: "next_steps" as ClientTab,
            label: `Next Legal Steps (${clientSteps.length})`,
            icon: ClipboardCheck,
          },
          {
            id: "deadlines" as ClientTab,
            label: `Dates & Deadlines (${openDeadlinesCount})`,
            icon: CalendarClock,
          },
          { id: "calendar" as ClientTab, label: "Calendar", icon: Calendar },
          {
            id: "drafting" as ClientTab,
            label: `Self-Help & Drafts (${workspace.drafts?.length || 0})`,
            icon: FileText,
          },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              aria-pressed={active}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`ja-btn inline-flex min-w-0 w-full items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold xl:text-xs ${
                active
                  ? "bg-gradient-to-r from-[#087CFF] to-[#00A8FF] text-white shadow-md shadow-[#087CFF]/25"
                  : "text-[#93A6C7] hover:bg-[#081C38] hover:text-white"
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  active ? "text-white" : "text-[#00A8FF]"
                }`}
              />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Split-Pane Client Workspace */}
      <div
        className={`grid min-w-0 ${
          compactMode ? "gap-3 lg:grid-cols-12" : "gap-4 lg:grid-cols-12"
        }`}
      >
        <div
          className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-sky-400/20 bg-[#061329] text-[#F2F6FF] shadow-lg lg:col-span-5 ${
            compactMode ? "lg:h-[680px]" : "lg:h-[760px]"
          }`}
        >
          <div
            key={activeTab}
            className="ja-fade-in min-w-0 flex-1 space-y-4 overflow-y-auto p-4"
          >
            {activeTab === "overview" && (
              <>
                {matter.clientSummary && (
                  <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3.5">
                    <h3 className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
                      Your Case Summary
                    </h3>
                    <p className="ja-wrap mt-1.5 text-xs leading-relaxed text-slate-200">
                      {matter.clientSummary}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3.5 text-xs">
                  <div>
                    <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                      Governing Law
                    </p>
                    <p className="mt-0.5 font-semibold text-white">
                      {matter.governingLaw || "Not specified"}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                      Notice / Cure Window
                    </p>
                    <p className="mt-0.5 font-semibold text-white">
                      {matter.curePeriodDays !== undefined
                        ? `${matter.curePeriodDays} days`
                        : "None found"}
                    </p>
                  </div>
                </div>

                <div className="min-w-0 space-y-2.5">
                  <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#93A6C7]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#00A8FF]" />
                    Key Facts from Your Records ({clientVisibleFacts.length})
                  </h3>
                  {clientVisibleFacts.length === 0 ? (
                    <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3 text-xs text-[#93A6C7]">
                      {analysisRunning
                        ? "Reading your files and linking key facts..."
                        : "No key facts extracted yet. Upload contracts, letters, or invoices to get started."}
                    </div>
                  ) : (
                    clientVisibleFacts.map(renderClientFactCard)
                  )}
                </div>
              </>
            )}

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
                  <div className="space-y-3 border-l-2 border-sky-400/30 pl-4">
                    {datedTimelineFacts.map((f) => (
                      <div key={f.id} className="relative">
                        <span className="absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full border-2 border-[#02050B] bg-[#00A8FF]" />
                        {renderClientFactCard(f)}
                      </div>
                    ))}
                  </div>
                )}

                {undatedTimelineFacts.length > 0 && (
                  <div className="border-t border-sky-400/15 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowUndatedInTimeline((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00A8FF] hover:underline"
                    >
                      {showUndatedInTimeline ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      {showUndatedInTimeline ? "Hide" : "Show"} Undated Terms &amp; Background Details ({undatedTimelineFacts.length})
                    </button>
                    {showUndatedInTimeline && (
                      <div className="ja-panel-in mt-2.5 space-y-2.5">
                        {undatedTimelineFacts.map(renderClientFactCard)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === "questions" && (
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

            {activeTab === "next_steps" && (
              <NextLegalStepsTab
                workspace={workspace}
                analysisRunning={analysisRunning}
                onWorkspaceUpdated={applyActionResult}
                onJumpToDate={(iso) => {
                  setCalendarFocusDate(iso);
                  setActiveTab("calendar");
                }}
              />
            )}

            {activeTab === "deadlines" && (
              <DeadlinesTab
                workspace={workspace}
                userRole="client"
                onWorkspaceUpdated={applyActionResult}
                onInspectAnchor={inspectAnchor}
                onOpenCalendar={(iso) => {
                  setCalendarFocusDate(iso);
                  setActiveTab("calendar");
                }}
              />
            )}

            {activeTab === "calendar" && (
              <DeadlineCalendarTab
                workspace={workspace}
                userRole="client"
                initialFocusDate={calendarFocusDate}
                onWorkspaceUpdated={applyActionResult}
                onInspectAnchor={inspectAnchor}
              />
            )}

            {activeTab === "drafting" && (
              <DraftingStudioTab
                workspace={workspace}
                userRole="client"
                currentUserId={currentUserId}
                analysisRunning={analysisRunning}
                onWorkspaceUpdated={applyActionResult}
                onSelectAnchor={inspectAnchor}
              />
            )}
          </div>
        </div>

        {/* Right Pane: Uploaded Document Viewer */}
        <div
          className={`min-w-0 lg:col-span-7 ${
            compactMode ? "lg:h-[680px]" : "lg:h-[760px]"
          }`}
        >
          <SourceViewer
            matterId={matter.id}
            documents={documents}
            pagesByDocument={pagesByDocument}
            selectedDocId={selectedDocId}
            selectedPage={selectedPage}
            activeAnchor={activeAnchor}
            analysisRunning={analysisRunning}
            analysisPhase={analysisJob?.phase}
            defaultShowTextLayer={defaultShowTextLayer}
            onSelectDoc={(docId, p) => {
              setSelectedDocId(docId);
              setSelectedPage(p || 1);
            }}
          />
        </div>
      </div>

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
        }}
      />

      <MatterChatBox
        matterId={matter.id}
        matterTitle={matter.title}
        onInspectAnchor={inspectAnchor}
      />
    </div>
  );
}
