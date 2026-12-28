"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Compass,
  FileSearch,
  FileText,
  FolderCheck,
  HelpCircle,
  History,
  Loader2,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  X,
} from "lucide-react";
import type {
  AttorneyWorkspaceTab,
  ExtractedFact,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserPreferences,
  UserRole,
  VerificationStatus,
} from "@/lib/domain/types";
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
import { DocumentsVaultView } from "./DocumentsVaultView";
import { MatterShareModal } from "./MatterShareModal";
import { PlaceholderTab } from "@/components/shared/PlaceholderTab";
import { MessageSquare } from "lucide-react";

const AUDIT_ACTOR_LABELS: Record<string, string> = {
  ai_pipeline: "AI",
  system: "System",
  client: "Client",
  attorney: "Attorney",
  staff: "Staff",
};

interface AttorneyWorkspaceProps {
  workspace: MatterWorkspace;
  userRole?: UserRole;
  currentUserId?: string;
  isAdminOversight?: boolean;
  ownerLabel?: string;
  activeTab?: AttorneyTab;
  onTabChange?: (tab: AttorneyTab) => void;
  hideInlineTabs?: boolean;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onBackToDashboard?: () => void;
  defaultShowTextLayer?: boolean;
  compactMode?: boolean;
  preferences?: UserPreferences;
  onUpdatePreferences?: (patch: Partial<UserPreferences>) => void;
}

export type AttorneyTab = AttorneyWorkspaceTab;

type IssueSubTab = "elements" | "brief" | "audit" | "strategy";
type TaskSubTab = "deadlines" | "calendar" | "next_steps";

function daysBetweenIso(a: string, b: string): number | null {
  const pa = a.slice(0, 10).split("-").map(Number);
  const pb = b.slice(0, 10).split("-").map(Number);
  if (pa.length !== 3 || pb.length !== 3 || pa.some(Number.isNaN) || pb.some(Number.isNaN)) {
    return null;
  }
  const ta = Date.UTC(pa[0], pa[1] - 1, pa[2]);
  const tb = Date.UTC(pb[0], pb[1] - 1, pb[2]);
  return Math.round((tb - ta) / 86400000);
}

function summarizeAnalysisPhase(phase?: string): string {
  if (!phase) return "Reviewing your uploaded files...";
  const docProgress = phase.match(/Scanning documents \((\d+)\/(\d+) done\)/i);
  if (docProgress) {
    return `Scanning your files (${docProgress[1]} of ${docProgress[2]} done)`;
  }
  const initialDocs = phase.match(/Scanning (\d+) document\(s\)/i);
  if (initialDocs) {
    return `Scanning ${initialDocs[1]} file${initialDocs[1] === "1" ? "" : "s"}...`;
  }
  if (/which side of the dispute/i.test(phase)) {
    return "Working out which side of the dispute you're on...";
  }
  const caseAnalyze = phase.match(/Analyzing the case across (\d+)/i);
  if (caseAnalyze) {
    return `Connecting the dots across ${caseAnalyze[1]} readable file${caseAnalyze[1] === "1" ? "" : "s"}...`;
  }
  return "Reviewing your uploaded files...";
}

function formatUsd(cents?: number): string {
  if (cents === undefined || cents === null) return "—";
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function verificationBadge(status: VerificationStatus) {
  switch (status) {
    case "attorney_approved":
      return {
        label: "Attorney Approved",
        cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
      };
    case "verified_quote":
      return {
        label: "Verified Quote",
        cls: "bg-sky-500/20 text-[#00A8FF] border-sky-400/35",
      };
    case "client_claim_unverified":
      return {
        label: "Client Claim (Unverified)",
        cls: "bg-amber-500/20 text-amber-200 border-amber-400/35",
      };
    case "unverified_inference":
      return {
        label: "Unverified AI (No Quote Match)",
        cls: "bg-rose-500/20 text-rose-200 border-rose-400/35",
      };
    case "uncertain_scan_quote":
      return {
        label: "Uncertain Scan — Check Original",
        cls: "bg-orange-500/20 text-orange-200 border-orange-400/40",
      };
    case "needs_client_clarification":
      return {
        label: "Needs Client Clarification",
        cls: "bg-purple-500/20 text-purple-200 border-purple-400/35",
      };
    case "attorney_rejected":
      return {
        label: "Rejected",
        cls: "bg-slate-700/40 text-slate-400 border-slate-600/50 line-through",
      };
  }
}

export function AttorneyWorkspace({
  workspace,
  userRole = "attorney",
  currentUserId,
  isAdminOversight = false,
  ownerLabel,
  activeTab: controlledTab,
  onTabChange,
  hideInlineTabs = false,
  onWorkspaceUpdated,
  onBackToDashboard,
  defaultShowTextLayer = true,
  compactMode = false,
  preferences,
  onUpdatePreferences,
}: AttorneyWorkspaceProps) {
  const isReviewer =
    userRole === "attorney" || userRole === "staff" || userRole === "admin";
  const { matter, documents, pagesByDocument, facts, elements, contradictions, questions, auditEvents, metrics } =
    workspace;

  const [internalTab, setInternalTab] = useState<AttorneyTab>("packet");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: AttorneyTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [issueSubTab, setIssueSubTab] = useState<IssueSubTab>("elements");
  const [taskSubTab, setTaskSubTab] = useState<TaskSubTab>("deadlines");
  const [docViewerOpen, setDocViewerOpen] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(
    documents[0]?.id || null
  );
  const [selectedPage, setSelectedPage] = useState<number>(1);
  const [activeAnchor, setActiveAnchor] = useState<SourceQuoteAnchor | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showScanDetails, setShowScanDetails] = useState(false);
  const [taskError, setTaskError] = useState<{
    message: string;
    retry: () => void;
  } | null>(null);
  const [editingFactId, setEditingFactId] = useState<string | null>(null);
  const [editSummary, setEditSummary] = useState("");
  const [askingFactId, setAskingFactId] = useState<string | null>(null);
  const [askQuestionText, setAskQuestionText] = useState("");
  const [clientAnswers, setClientAnswers] = useState<Record<string, string>>({});
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [showPartyDetails, setShowPartyDetails] = useState(false);
  const [contradictionsOpen, setContradictionsOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [fileIndexOpen, setFileIndexOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [timelineOrder, setTimelineOrder] = useState<"asc" | "desc">(
    preferences?.defaultTimelineOrder ?? "asc"
  );
  const [timelineCategory, setTimelineCategory] = useState<string>("all");
  const [showUndatedInTimeline, setShowUndatedInTimeline] = useState(
    preferences?.defaultShowUndatedInTimeline ?? false
  );

  useEffect(() => {
    if (preferences?.defaultTimelineOrder) {
      setTimelineOrder(preferences.defaultTimelineOrder);
    }
  }, [preferences?.defaultTimelineOrder]);

  useEffect(() => {
    if (preferences?.defaultShowUndatedInTimeline !== undefined) {
      setShowUndatedInTimeline(preferences.defaultShowUndatedInTimeline);
    }
  }, [preferences?.defaultShowUndatedInTimeline]);
  const [calendarFocusDate, setCalendarFocusDate] = useState<string | undefined>(undefined);
  const aiMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const lastLoggedFailureKeyRef = useRef<string>("");

  // Attorney review effort is still measured (sent with each review action
  // for pilot metrics); it's just no longer shown as an on-screen timer.
  const lastSavedTickRef = useRef(Date.now());

  useEffect(() => {
    setSelectedDocId(documents[0]?.id || null);
    setSelectedPage(1);
    setActiveAnchor(null);
    setTaskError(null);
    setShowScanDetails(false);
    setFileIndexOpen(false);
    setShareOpen(false);
    setAiMenuOpen(false);
    setMoreMenuOpen(false);
    setShowPartyDetails(false);
    setContradictionsOpen(false);
    setFactsOpen(false);
    lastSavedTickRef.current = Date.now();
  }, [matter.id]);

  // While the AI scan/analysis runs in the background, poll for progress and
  // results until the server reports the run has finished.
  const analysisJob = workspace.analysisJob;
  const analysisRunning = Boolean(analysisJob?.running);
  const onWorkspaceUpdatedRef = useRef(onWorkspaceUpdated);
  onWorkspaceUpdatedRef.current = onWorkspaceUpdated;

  const pendingScanDocs = useMemo(
    () => documents.filter((d) => d.ingestionStatus === "pending_ai_scan"),
    [documents]
  );
  const failedScanDocs = useMemo(
    () => documents.filter((d) => d.ingestionStatus === "ai_scan_failed"),
    [documents]
  );
  const unscannedCount = pendingScanDocs.length + failedScanDocs.length;

  const isTaskFailureContradiction = (title: string) =>
    title === "Task Could Not Be Completed" ||
    title === "AI Analysis Failed" ||
    title === "AI Analysis Interrupted" ||
    title === "Documents Could Not Be Read";

  useEffect(() => {
    if (analysisRunning) return;
    const failedContradictionIds = contradictions
      .filter((c) => isTaskFailureContradiction(c.title))
      .map((c) => c.id);
    if (failedScanDocs.length === 0 && failedContradictionIds.length === 0) return;

    const key = `${matter.id}:${failedScanDocs.map((d) => d.id).join(",")}:${failedContradictionIds.join(",")}`;
    if (lastLoggedFailureKeyRef.current === key) return;
    lastLoggedFailureKeyRef.current = key;
    console.warn(
      `[AttorneyWorkspace] Processing task did not complete for matter ${matter.id}`,
      {
        failedDocuments: failedScanDocs.map((d) => d.filename),
        failedAlerts: failedContradictionIds.length,
      }
    );
  }, [analysisRunning, contradictions, failedScanDocs, matter.id]);

  // Time of the user's latest action result; a poll that started earlier
  // carries older data and must not overwrite it.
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

    const maybeContinue = (job?: { needsContinuation?: boolean; stalled?: boolean }) => {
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
        .catch((err) => {
          console.warn("[AttorneyWorkspace] Continuation request failed:", err);
        })
        .finally(() => {
          continuingRef.current = false;
        });
    };

    maybeContinue(analysisJob);

    // One request at a time: the next poll is scheduled only after this one
    // finishes, so slow responses can't arrive out of order.
    const poll = async () => {
      const startedAt = Date.now();
      try {
        const res = await fetch(`/api/matters/${matter.id}`, { cache: "no-store" });
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          console.warn(`[AttorneyWorkspace] Stopped polling: HTTP ${res.status}`);
          return; // signed out, access removed, or case deleted
        }
        if (!res.ok) {
          console.warn(`[AttorneyWorkspace] Polling status returned HTTP ${res.status}`);
        } else {
          const data = await res.json();
          if (!cancelled && data.workspace && lastActionAtRef.current <= startedAt) {
            onWorkspaceUpdatedRef.current(data.workspace);
            maybeContinue(data.workspace.analysisJob);
          }
        }
      } catch (err) {
        console.warn("[AttorneyWorkspace] Background poll error; will retry automatically:", err);
      }
      if (!cancelled) timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 2000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [matter.id, analysisRunning, analysisJob?.needsContinuation]);

  function consumeReviewDeltaMs(): number {
    const now = Date.now();
    const delta = Math.max(1000, now - lastSavedTickRef.current);
    lastSavedTickRef.current = now;
    return delta;
  }

  function inspectAnchor(anchor: SourceQuoteAnchor) {
    setSelectedDocId(anchor.documentId);
    setSelectedPage(anchor.pageNumber);
    setActiveAnchor(anchor);
    setDocViewerOpen(true);
    setActiveTab("documents");
  }

  async function updateMatterDecision(patch: Record<string, unknown>, key: string) {
    setBusyAction(key);
    setTaskError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...patch,
          reviewDurationMs: consumeReviewDeltaMs(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error(`[AttorneyWorkspace] Action "${key}" failed (${res.status}):`, data);
        setTaskError({
          message: "Something went wrong while running this task. Please try again.",
          retry: () => void updateMatterDecision(patch, key),
        });
        return;
      }
      if (data.workspace) applyActionResult(data.workspace);
    } catch (err) {
      console.error(`[AttorneyWorkspace] Action "${key}" failed:`, err);
      setTaskError({
        message: "Something went wrong while running this task. Please try again.",
        retry: () => void updateMatterDecision(patch, key),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function updateFactStatus(
    factId: string,
    verificationStatus: VerificationStatus,
    extra?: { summary?: string; attorneyNote?: string; clarificationQuestion?: string }
  ) {
    setBusyAction(factId);
    setTaskError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}/facts/${factId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verificationStatus,
          ...extra,
          reviewDurationMs: consumeReviewDeltaMs(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error(`[AttorneyWorkspace] Fact update failed (${res.status}):`, data);
        setTaskError({
          message: "Something went wrong while updating this item. Please try again.",
          retry: () => void updateFactStatus(factId, verificationStatus, extra),
        });
        return;
      }
      if (data.workspace) applyActionResult(data.workspace);
      setEditingFactId(null);
      setAskingFactId(null);
      setAskQuestionText("");
    } catch (err) {
      console.error("[AttorneyWorkspace] Fact update failed:", err);
      setTaskError({
        message: "Something went wrong while updating this item. Please try again.",
        retry: () => void updateFactStatus(factId, verificationStatus, extra),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function toggleContradiction(cId: string, resolved: boolean) {
    setBusyAction(cId);
    setTaskError(null);
    try {
      const res = await fetch(`/api/matters/${matter.id}/contradictions/${cId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error(`[AttorneyWorkspace] Contradiction update failed (${res.status}):`, data);
        setTaskError({
          message: "Something went wrong while updating this item. Please try again.",
          retry: () => void toggleContradiction(cId, resolved),
        });
        return;
      }
      if (data.workspace) applyActionResult(data.workspace);
    } catch (err) {
      console.error("[AttorneyWorkspace] Contradiction update failed:", err);
      setTaskError({
        message: "Something went wrong while updating this item. Please try again.",
        retry: () => void toggleContradiction(cId, resolved),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddMoreFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const filesSnapshot = Array.from(fileList);
    const submitFiles = async () => {
      setBusyAction("add-files");
      setTaskError(null);
      try {
        const items = filesSnapshot.map((f) => ({
          file: f,
          relativePath:
            (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
        }));
        const res = await uploadMatterFiles(matter.id, items);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          console.error(`[AttorneyWorkspace] Add files failed (${res.status}):`, data);
          setTaskError({
            message:
              typeof data.error === "string"
                ? data.error
                : res.status === 413
                ? "Upload exceeded the server request size limit. Configure Google Cloud Storage (GCS_BUCKET_NAME) to upload files larger than 4 MB."
                : "Something went wrong while uploading files. Please try again.",
            retry: () => void submitFiles(),
          });
          return;
        }
        if (data.workspace) applyActionResult(data.workspace);
      } catch (err) {
        console.error("[AttorneyWorkspace] Add files failed:", err);
        setTaskError({
          message: "Something went wrong while uploading files. Please try again.",
          retry: () => void submitFiles(),
        });
      } finally {
        setBusyAction(null);
      }
    };
    await submitFiles();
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
        console.error(`[AttorneyWorkspace] Clarification answer failed (${res.status}):`, data);
        setTaskError({
          message: "Something went wrong while submitting your response. Please try again.",
          retry: () => void handleAnswerClarification(qId),
        });
        return;
      }
      if (data.workspace) {
        applyActionResult(data.workspace);
        setClientAnswers((prev) => ({ ...prev, [qId]: "" }));
      }
    } catch (err) {
      console.error("[AttorneyWorkspace] Clarification answer failed:", err);
      setTaskError({
        message: "Something went wrong while submitting your response. Please try again.",
        retry: () => void handleAnswerClarification(qId),
      });
    } finally {
      setBusyAction(null);
    }
  }

  useEffect(() => {
    if (!aiMenuOpen && !moreMenuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (aiMenuOpen && !aiMenuRef.current?.contains(e.target as Node)) {
        setAiMenuOpen(false);
      }
      if (moreMenuOpen && !moreMenuRef.current?.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAiMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [aiMenuOpen, moreMenuOpen]);

  function triggerAiAction(payload: Record<string, unknown>, actionKey: string) {
    setAiMenuOpen(false);
    void updateMatterDecision(payload, actionKey);
  }

  const factMap = useMemo(() => {
    const m = new Map<string, ExtractedFact>();
    for (const f of facts) m.set(f.id, f);
    return m;
  }, [facts]);

  const parsedCoverageCount =
    metrics.coverage.parsedOk + metrics.coverage.ocrCompleted;

  const clientSteps = useMemo(() => resolveClientNextSteps(workspace), [workspace]);

  const openDeadlinesCount = useMemo(
    () => (workspace.deadlines || []).filter((d) => !d.completed).length,
    [workspace.deadlines]
  );

  const datedTimelineFacts = useMemo(() => {
    const base = facts.filter(
      (f) =>
        Boolean(f.eventDate) &&
        f.verificationStatus !== "attorney_rejected" &&
        (timelineCategory === "all" ||
          (timelineCategory === "financial"
            ? f.category === "payment" || f.category === "damages"
            : timelineCategory === "contract"
            ? f.category === "contract_term" || f.category === "signature"
            : f.category === timelineCategory))
    );
    return base.slice().sort((a, b) => {
      const cmp = (a.eventDate || "").localeCompare(b.eventDate || "");
      return timelineOrder === "asc" ? cmp : -cmp;
    });
  }, [facts, timelineCategory, timelineOrder]);

  const undatedTimelineFacts = useMemo(
    () =>
      facts.filter(
        (f) => !f.eventDate && f.verificationStatus !== "attorney_rejected"
      ),
    [facts]
  );

  function renderFactCard(f: ExtractedFact) {
    const badge = verificationBadge(f.verificationStatus);
    const isEditing = editingFactId === f.id;
    const isAsking = askingFactId === f.id;

    return (
      <div
        key={f.id}
        className={`min-w-0 rounded-lg border p-3.5 ja-card ${
          f.verificationStatus === "attorney_rejected"
            ? "border-slate-700/60 bg-[#02050B]/45 opacity-60"
            : f.verificationStatus === "unverified_inference"
            ? "border-rose-400/40 bg-rose-950/30"
            : f.verificationStatus === "uncertain_scan_quote"
            ? "border-orange-400/40 bg-orange-950/25"
            : "border-sky-400/20 bg-[#02050B]/70"
        }`}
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
              <span
                className={`rounded px-1.5 py-0.5 font-mono-code text-[11px] font-semibold ${
                  f.amountCents < 0
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-[#081C38] text-white"
                }`}
              >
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

        <h4 className="ja-wrap mt-1.5 text-sm font-semibold text-white">{f.title}</h4>

        {isEditing ? (
          <div className="mt-2 space-y-2">
            <textarea
              rows={2}
              value={editSummary}
              onChange={(e) => setEditSummary(e.target.value)}
              className="w-full rounded border border-sky-400/40 bg-[#061329] p-2 text-xs text-white focus:border-[#00A8FF] focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  updateFactStatus(f.id, "attorney_approved", {
                    summary: editSummary,
                    attorneyNote: "Edited & approved by supervising attorney.",
                  })
                }
                className="ja-btn rounded bg-[#087CFF] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#00A8FF]"
              >
                Save & Approve
              </button>
              <button
                type="button"
                onClick={() => setEditingFactId(null)}
                className="ja-btn rounded border border-sky-400/25 px-2.5 py-1 text-xs text-[#93A6C7] hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <p className="ja-wrap mt-1 text-xs leading-relaxed text-slate-300">{f.summary}</p>
        )}

        {f.attorneyNote && (
          <p className="ja-wrap mt-1.5 rounded border border-sky-400/15 bg-[#081C38]/70 px-2.5 py-1 text-[11px] text-[#93A6C7]">
            <strong className="text-slate-200">Note:</strong> {f.attorneyNote}
          </p>
        )}

        {/* Source Quote Chip + 1-Click Attorney Actions */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/15 pt-2">
          {f.anchor ? (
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
          ) : (
            <span className="text-[11px] italic text-[#93A6C7]">
              {f.sourceType === "client_narrative"
                ? "From client intake (no documentary quote)"
                : "No verbatim source anchor"}
            </span>
          )}

          {isReviewer && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Approve fact"
                disabled={busyAction === f.id}
                onClick={() => updateFactStatus(f.id, "attorney_approved")}
                className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
              >
                <Check className="h-3 w-3" />
                Approve
              </button>
              <button
                type="button"
                title="Edit summary"
                onClick={() => {
                  setEditingFactId(f.id);
                  setEditSummary(f.summary);
                }}
                className="rounded border border-sky-400/25 bg-[#081C38] p-1 text-[#93A6C7] hover:text-white"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Flag for client clarification"
                onClick={() => {
                  setAskingFactId(isAsking ? null : f.id);
                  setAskQuestionText(
                    `Please clarify or provide supporting documentation for: "${f.title}"`
                  );
                }}
                className="inline-flex items-center gap-1 rounded border border-purple-400/35 bg-purple-500/15 px-2 py-1 text-[11px] font-medium text-purple-200 hover:bg-purple-500/25"
              >
                <MessageSquarePlus className="h-3 w-3" />
                Ask Client
              </button>
              <button
                type="button"
                title="Reject / strike"
                disabled={busyAction === f.id}
                onClick={() => updateFactStatus(f.id, "attorney_rejected")}
                className="rounded border border-rose-400/35 bg-rose-500/15 p-1 text-rose-300 hover:bg-rose-500/25"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        <div
          aria-hidden={!isAsking}
          className={`lot-accordion${isAsking ? " open" : ""}`}
        >
          <div className="lot-accordion-inner">
            <div className="mt-2.5 flex flex-col gap-2 rounded-md border border-purple-400/35 bg-purple-950/35 p-2.5 sm:flex-row">
              <input
                tabIndex={isAsking ? 0 : -1}
                value={askQuestionText}
                onChange={(e) => setAskQuestionText(e.target.value)}
                className="flex-1 rounded border border-purple-400/40 bg-[#02050B] px-2.5 py-1.5 text-xs text-white focus:outline-none"
              />
              <button
                type="button"
                tabIndex={isAsking ? 0 : -1}
                onClick={() =>
                  updateFactStatus(f.id, "needs_client_clarification", {
                    clarificationQuestion: askQuestionText,
                  })
                }
                className="rounded bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-500"
              >
                Send Question
              </button>
            </div>
          </div>
        </div>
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
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
              <div className="min-w-0 flex-1">
                <p className="ja-wrap font-semibold text-white">
                  AI analysis in progress — {summarizeAnalysisPhase(analysisJob.phase)}
                </p>
                <p className="mt-0.5 text-[#93A6C7]">
                  Your files are safely stored — results appear here automatically, so feel free to step away anytime.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowScanDetails((v) => !v)}
              aria-expanded={showScanDetails}
              className="ja-btn inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-400/25 bg-[#02050B]/70 px-2.5 py-1 text-[11px] font-medium text-[#00A8FF] hover:border-[#00A8FF]"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-300 ${
                  showScanDetails ? "rotate-90" : "rotate-0"
                }`}
              />
              {showScanDetails ? "Hide details" : "Details"}
            </button>
          </div>
          <div
            aria-hidden={!showScanDetails}
            className={`lot-accordion${showScanDetails ? " open" : ""}`}
          >
            <div className="lot-accordion-inner">
              <div className="mt-2.5 rounded-lg border border-sky-400/20 bg-[#02050B]/70 px-3 py-2 text-[11px] text-[#93A6C7]">
                <p className="ja-wrap">
                  <strong className="text-slate-200">Current step:</strong>{" "}
                  {analysisJob.phase}
                </p>
                <p className="mt-0.5">
                  Started at {new Date(analysisJob.startedAt).toLocaleTimeString()}
                  {analysisJob.queuedRuns > 0
                    ? ` · ${analysisJob.queuedRuns} more batch(es) queued`
                    : ""}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Oversight Mode Banner */}
      {isAdminOversight && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C9A45C]/45 bg-[#C9A45C]/10 px-4 py-2.5 text-xs text-[#F2D99D]"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#C9A45C]" />
            <span>
              <strong className="text-white">Admin Oversight Mode</strong> — Viewing another account&apos;s case
              {ownerLabel ? ` (Owner: ${ownerLabel})` : ""}. Cross-account views, exports, and actions are recorded in the security audit log.
            </span>
          </span>
        </div>
      )}

      {/* Case Packet Header — shown only on Case Packet tab so every other tab is a clean full-page view */}
      {activeTab === "packet" && (
        <div className="lot-panel min-w-0 p-5">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {onBackToDashboard && (
                    <button
                      type="button"
                      onClick={onBackToDashboard}
                      className="lot-btn lot-btn-ghost lot-btn-sm"
                    >
                      <ArrowLeft className="h-3 w-3" />
                      Back
                    </button>
                  )}
                  <span className="lot-chip ai">
                    {matter.stage.replace(/_/g, " ")}
                  </span>
                  <span
                    className={`lot-chip${
                      matter.conflictStatus === "clear" ? " ok" : " warn"
                    }`}
                  >
                    Conflict: {matter.conflictStatus.replace(/_/g, " ")}
                  </span>
                  {matter.urgency === "critical_deadline" && (
                    <span className="lot-chip bad">
                      Urgent: {matter.hardDeadlineDate}
                    </span>
                  )}
                </div>
                <h2 className="lot-display mt-3 text-[clamp(26px,3.2vw,36px)] font-bold uppercase leading-tight tracking-[0.02em] text-white">
                  {matter.title}
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#93A6C7]">
                  Client: <strong className="text-white">{matter.clientName}</strong>
                  {matter.clientEmail ? ` (${matter.clientEmail})` : ""} · Opposing:{" "}
                  <strong className="text-white">{matter.opposingParty}</strong> ·{" "}
                  {matter.disputeType} · Jurisdiction: <strong className="text-white">{matter.jurisdiction}</strong> ·{" "}
                  <span className="whitespace-nowrap">
                    Claimed: <strong className="text-white">{formatUsd(matter.claimedAmountCents)}</strong>
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 border-t border-[rgba(130,170,255,0.14)] pt-4">

            <button
              type="button"
              onClick={() => {
                setDocViewerOpen(false);
                setActiveTab("documents");
              }}
              className="lot-btn lot-btn-ghost"
            >
              <FolderCheck className="h-3.5 w-3.5 text-[#00A8FF]" />
              File Index ({documents.length})
            </button>

            {isReviewer && (
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="lot-btn lot-btn-ghost"
              >
                <UserPlus className="h-3.5 w-3.5 text-[#00A8FF]" />
                Share
              </button>
            )}

            <div ref={aiMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={aiMenuOpen}
                disabled={
                  analysisRunning ||
                  busyAction === "reanalyze" ||
                  Boolean(busyAction?.startsWith("ai-"))
                }
                onClick={() => setAiMenuOpen((v) => !v)}
                className="lot-btn lot-btn-ai"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    busyAction === "reanalyze" ||
                    busyAction?.startsWith("ai-") ||
                    analysisRunning
                      ? "animate-spin"
                      : ""
                  }`}
                />
                {analysisRunning ? "AI Running..." : "Run AI"}
                {!analysisRunning && unscannedCount > 0 && (
                  <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                    {unscannedCount}
                  </span>
                )}
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#93A6C7] transition-transform duration-200 ${
                    aiMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {aiMenuOpen && (
                <div
                  role="menu"
                  className="ja-dropdown-in absolute right-0 z-30 mt-1.5 w-80 overflow-hidden rounded-xl border border-sky-400/30 bg-[#061329] p-1.5 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={unscannedCount === 0}
                    onClick={() =>
                      triggerAiAction(
                        { reanalyze: true, scanOnly: true },
                        "ai-scan-unscanned"
                      )
                    }
                    className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left hover:bg-[#081C38] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <FileSearch className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      <span className="block text-xs font-semibold text-white">
                        Scan Unscanned Files{unscannedCount > 0 ? ` (${unscannedCount})` : ""}
                      </span>
                      <span className="block text-[11px] leading-snug text-[#93A6C7]">
                        {unscannedCount > 0
                          ? `AI-scan only the ${unscannedCount} pending or failed file(s) without re-running case analysis.`
                          : "All uploaded files have already been scanned."}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={parsedCoverageCount === 0}
                    onClick={() =>
                      triggerAiAction(
                        { reanalyze: true, analyzeOnly: true },
                        "ai-analyze-only"
                      )
                    }
                    className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left hover:bg-[#081C38] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Compass className="mt-0.5 h-4 w-4 shrink-0 text-[#00A8FF]" />
                    <span>
                      <span className="block text-xs font-semibold text-white">
                        Run Analysis Only
                      </span>
                      <span className="block text-[11px] leading-snug text-[#93A6C7]">
                        {parsedCoverageCount > 0
                          ? `Rebuild brief, timeline, claims, and red flags from the ${parsedCoverageCount} already-scanned file(s).`
                          : "Scan at least one file before running case analysis."}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={unscannedCount === 0}
                    onClick={() =>
                      triggerAiAction(
                        { reanalyze: true, retryFailedOnly: true },
                        "ai-scan-and-analyze"
                      )
                    }
                    className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left hover:bg-[#081C38] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      <span className="block text-xs font-semibold text-white">
                        Scan Unscanned &amp; Analyze
                      </span>
                      <span className="block text-[11px] leading-snug text-[#93A6C7]">
                        Scan remaining unscanned files, then run case analysis without re-scanning completed files.
                      </span>
                    </span>
                  </button>
                  <div className="my-1 border-t border-sky-400/15" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => triggerAiAction({ reanalyze: true }, "reanalyze")}
                    className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-[11px] text-[#93A6C7] hover:bg-[#081C38] hover:text-white"
                  >
                    <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      <span className="block font-semibold text-slate-200">
                        Full Re-Scan &amp; Re-Analyze All
                      </span>
                      <span className="block text-[11px] leading-snug text-[#93A6C7]">
                        Re-scan every file from scratch and rebuild the entire case.
                      </span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            {isReviewer ? (
              <>
                <button
                  type="button"
                  disabled={busyAction === "accept"}
                  onClick={() =>
                    updateMatterDecision(
                      {
                        stage: "accepted",
                        conflictStatus: "clear",
                        actionLabel: "MATTER_ACCEPTED_FOR_REPRESENTATION",
                        decisionNote: "Attorney reviewed source-linked packet and approved engagement.",
                      },
                      "accept"
                    )
                  }
                  className="lot-btn lot-btn-success"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Accept Matter
                </button>

                <button
                  type="button"
                  onClick={() => setShowPartyDetails((v) => !v)}
                  aria-expanded={showPartyDetails}
                  className={`lot-btn lot-btn-ghost${showPartyDetails ? " active" : ""}`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Parties &amp; Attribution
                </button>

                <div ref={moreMenuRef} className="relative">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={moreMenuOpen}
                    onClick={() => setMoreMenuOpen((v) => !v)}
                    className={`lot-btn lot-btn-ghost${moreMenuOpen ? " active" : ""}`}
                    title="More matter actions"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                    More
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-[#93A6C7] transition-transform duration-200 ${
                        moreMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {moreMenuOpen && (
                    <div
                      role="menu"
                      className="ja-dropdown-in absolute right-0 z-30 mt-1.5 w-56 overflow-hidden rounded-xl border border-sky-400/30 bg-[#061329] p-1.5 shadow-2xl"
                    >
                      <a
                        role="menuitem"
                        href={`/api/matters/${matter.id}/export?type=intake`}
                        onClick={() => setMoreMenuOpen(false)}
                        className="block rounded-lg px-3 py-2 text-xs text-slate-200 hover:bg-[#081C38]"
                      >
                        Download Intake Packet (PDF)
                      </a>
                      <a
                        role="menuitem"
                        href={`/api/matters/${matter.id}/export?type=binder`}
                        onClick={() => setMoreMenuOpen(false)}
                        className="block rounded-lg px-3 py-2 text-xs text-slate-200 hover:bg-[#081C38]"
                      >
                        Download Court Binder (PDF)
                      </a>
                      <div className="my-1 border-t border-sky-400/15" />
                      <button
                        type="button"
                        role="menuitem"
                        disabled={busyAction === "decline"}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void updateMatterDecision(
                            {
                              stage: "declined",
                              actionLabel: "MATTER_DECLINED",
                              decisionNote: "Attorney declined representation after triage/conflict review.",
                            },
                            "decline"
                          );
                        }}
                        className="block w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-950/50 disabled:opacity-50"
                      >
                        Decline Matter
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <span className="rounded-lg border border-[#C9A45C]/40 bg-[#C9A45C]/10 px-3 py-2 text-xs font-medium text-[#C9A45C]">
                Client View · Counsel Reviews Approvals
              </span>
            )}
          </div>
        </div>

        {/* Progressive disclosure: surface unconfirmed AI party guesses immediately, tuck full role/alias tools under toggle */}
        {(() => {
          const partiesOpen =
            showPartyDetails ||
            (isReviewer &&
              Boolean(matter.opposingPartyAssessment) &&
              matter.opposingPartyAssessment?.source !== "user");
          return (
            <div
              aria-hidden={!partiesOpen}
              className={`lot-accordion${partiesOpen ? " open" : ""}`}
            >
              <div className="lot-accordion-inner">
                <div className="mt-3.5 space-y-2 border-t border-[rgba(130,170,255,0.12)] pt-3.5">
                  <ClientRolePanel
                    matterId={matter.id}
                    assessment={matter.clientRole}
                    onWorkspaceUpdated={applyActionResult}
                    onInspectAnchor={inspectAnchor}
                  />
                  <OpposingPartyPanel
                    matterId={matter.id}
                    opposingParty={matter.opposingParty}
                    opposingAliases={matter.opposingAliases}
                    assessment={matter.opposingPartyAssessment}
                    onWorkspaceUpdated={applyActionResult}
                    onInspectAnchor={inspectAnchor}
                  />
                </div>
              </div>
            </div>
          );
        })()}

        {/* 4 Trust Metric Pills */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Ingestion Coverage
            </p>
            <p className="mt-0.5 text-sm font-semibold text-white">
              {analysisRunning && parsedCoverageCount === 0 ? (
                <span className="inline-flex items-center gap-1.5 text-[#00A8FF]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  AI scanning ({metrics.coverage.totalFiles})...
                </span>
              ) : (
                <>
                  {parsedCoverageCount} / {metrics.coverage.totalFiles} readable
                  {(metrics.coverage.pendingAiScan ?? 0) > 0 && (
                    <span className="ml-1.5 text-xs font-normal text-[#00A8FF]">
                      ({metrics.coverage.pendingAiScan} scanning)
                    </span>
                  )}
                  {metrics.coverage.unreadableOrUnsupported + metrics.coverage.ocrNeeded > 0 && (
                    <span className="ml-1.5 text-xs font-normal text-amber-300">
                      ({metrics.coverage.unreadableOrUnsupported + metrics.coverage.ocrNeeded} flagged)
                    </span>
                  )}
                </>
              )}
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Quote Provenance
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold ${
                analysisRunning && metrics.totalFacts === 0
                  ? "text-[#00A8FF]"
                  : "text-emerald-300"
              }`}
            >
              {analysisRunning && metrics.totalFacts === 0
                ? "AI running..."
                : `${metrics.provenancePassRate}% anchored (${metrics.verifiedQuoteFacts} facts)`}
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Red-Flag Alerts
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold ${
                analysisRunning && contradictions.length === 0
                  ? "text-[#00A8FF]"
                  : metrics.unresolvedContradictions > 0
                  ? "text-rose-300"
                  : "text-emerald-300"
              }`}
            >
              {analysisRunning && contradictions.length === 0
                ? "AI running..."
                : `${metrics.unresolvedContradictions} open alert(s)`}
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/15 bg-[#02050B]/70 px-3 py-2">
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
              Attorney Approvals
            </p>
            <p className="mt-0.5 text-sm font-semibold text-white">
              {analysisRunning && metrics.totalFacts === 0 ? (
                <span className="text-[#00A8FF]">AI running...</span>
              ) : (
                `${metrics.attorneyApprovedFacts} / ${metrics.totalFacts} reviewed`
              )}
            </p>
          </div>
        </div>

        {(matter.conflictStatus === "potential_conflict" ||
          matter.urgency === "critical_deadline") && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-950/35 px-3.5 py-2 text-xs text-amber-100">
            <span>
              <strong>Triage Alert:</strong> {matter.conflictNotes}{" "}
              {matter.hardDeadlineReason ? `· ${matter.hardDeadlineReason}` : ""}
            </span>
            {matter.conflictStatus === "potential_conflict" && isReviewer && (
              <button
                type="button"
                onClick={() =>
                  updateMatterDecision(
                    {
                      conflictStatus: "clear",
                      stage: "attorney_review",
                      actionLabel: "CONFLICT_CLEARED_BY_ATTORNEY",
                      decisionNote: "Supervising attorney cleared potential conflict after manual check.",
                    },
                    "clear-conflict"
                  )
                }
                className="rounded border border-amber-300/50 bg-amber-900/50 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-800/60"
              >
                Confirm Conflict Cleared
              </button>
            )}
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
              Retry Task
            </button>
          </div>
        )}

        {!analysisRunning && unscannedCount > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-950/35 px-3.5 py-2 text-xs text-rose-100">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
              {failedScanDocs.length > 0 && pendingScanDocs.length > 0
                ? `${pendingScanDocs.length} file(s) waiting to be scanned and ${failedScanDocs.length} file(s) did not finish.`
                : failedScanDocs.length > 0
                  ? `Some tasks did not finish processing (${failedScanDocs.length} file(s)).`
                  : `${pendingScanDocs.length} file(s) have not been AI-scanned yet.`}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(busyAction?.startsWith("ai-")) || busyAction === "reanalyze"}
                onClick={() =>
                  updateMatterDecision(
                    { reanalyze: true, scanOnly: true },
                    "ai-scan-unscanned"
                  )
                }
                className="inline-flex items-center gap-1 rounded border border-amber-300/40 bg-amber-900/50 px-2.5 py-1 font-semibold text-white hover:bg-amber-800/60 disabled:opacity-50"
              >
                <FileSearch className="h-3 w-3" />
                Scan Unscanned Files
              </button>
              {parsedCoverageCount > 0 && (
                <button
                  type="button"
                  disabled={Boolean(busyAction?.startsWith("ai-")) || busyAction === "reanalyze"}
                  onClick={() =>
                    updateMatterDecision(
                      { reanalyze: true, analyzeOnly: true },
                      "ai-analyze-only"
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-sky-300/40 bg-sky-900/50 px-2.5 py-1 font-semibold text-white hover:bg-sky-800/60 disabled:opacity-50"
                >
                  <Compass className="h-3 w-3" />
                  Run Analysis Only
                </button>
              )}
            </div>
          </div>
        )}
        </div>
      )}

      {/* Full-Page View Headers (matching lawoffice-tech/main/attorney) */}
      {activeTab === "issues" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Issue Spotting.</h1>
            <p className="lot-view-sub">
              AI-flagged elements, contradictions, Q&amp;A audit, and strategy notes — verify against record citations.
            </p>
          </div>
        </div>
      )}

      {activeTab === "timeline" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Timeline.</h1>
            <p className="lot-view-sub">
              Chronological event sequence extracted from {documents.length} uploaded document{documents.length === 1 ? "" : "s"}.
            </p>
          </div>
        </div>
      )}

      {activeTab === "documents" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Documents.</h1>
            <p className="lot-view-sub">
              Client uploads, original files, and highlighted source quotes kept cleanly linked.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setFileIndexOpen(true)}
            className="lot-btn lot-btn-gold lot-btn-sm"
          >
            <FolderCheck className="h-3.5 w-3.5" />
            File Index &amp; Upload ({documents.length})
          </button>
        </div>
      )}

      {activeTab === "tasks" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Tasks &amp; Deadlines.</h1>
            <p className="lot-view-sub">
              Official dates, client suggestions, calendar view, and recommended legal steps.
            </p>
          </div>
        </div>
      )}

      {activeTab === "drafts" && (
        <div className="lot-view-head mb-2">
          <div>
            <h1 className="lot-view-title">Drafts.</h1>
            <p className="lot-view-sub">
              Submittable legal work-product drafting studio with PDF, DOCX, and TXT export.
            </p>
          </div>
        </div>
      )}

      {activeTab === "ai" && (
        <div className="space-y-4">
          <div className="lot-view-head mb-2">
            <div>
              <h1 className="lot-view-title">AI Workspace.</h1>
              <p className="lot-view-sub">
                Grounded Q&amp;A over uploaded files with direct page citations.
              </p>
            </div>
            <span className="lot-chip ai">AI, not a lawyer</span>
          </div>
          <div className="lot-verify-banner">
            <span>!</span>
            <span>
              AI-generated summaries and citations are drafting aids to verify against original source documents — never a substitute for independent legal judgment.
            </span>
          </div>
          <MatterChatBox
            embedded
            matterId={matter.id}
            matterTitle={matter.title}
            onInspectAnchor={inspectAnchor}
          />
        </div>
      )}

      {activeTab === "messages" && (
        <PlaceholderTab
          title="Messages"
          badge="Coming Soon · No Live Data"
          icon={MessageSquare}
          description="Client communication kept clearly separated from AI notifications and internal work product."
          plannedItems={[
            "Direct matter-scoped client messaging threads",
            "Clear separation between human counsel and AI notes",
            "Timestamped read receipts for audit compliance",
            "Email notifications tied to matter activity",
          ]}
          note="Use Issue Spotting → Q&A / Audit to track structured clarification questions today. Real-time messaging is not connected yet."
        />
      )}

      {/* Full-Page Documents Vault (List first, expands to viewer on click) */}
      {activeTab === "documents" && (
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
          defaultShowTextLayer={defaultShowTextLayer}
          compactMode={compactMode}
          showRetryScanButtons={isReviewer}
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
          onRetryScanDoc={(docId) =>
            void updateMatterDecision(
              { reanalyze: true, documentId: docId, scanOnly: true },
              `scan-doc-${docId}`
            )
          }
        />
      )}

      {/* Full-Page Tab Content Container (Packet, Issues, Timeline, Tasks, Drafts) */}
      {(activeTab === "packet" ||
        activeTab === "issues" ||
        activeTab === "timeline" ||
        activeTab === "tasks" ||
        activeTab === "drafts") && (
        <div className="lot-panel overflow-hidden min-w-0 text-[#F2F6FF]">
          {activeTab === "issues" && (
            <div className="lot-panel-tabs" role="tablist" aria-label="Issue Spotting sections">
              {[
                { id: "elements" as IssueSubTab, label: `Dispute Elements (${elements.length})` },
                { id: "brief" as IssueSubTab, label: `Red Flags (${contradictions.length})` },
                { id: "audit" as IssueSubTab, label: `Q&A / Audit (${questions.length})` },
                ...(isReviewer
                  ? [{ id: "strategy" as IssueSubTab, label: `Strategy Notes (${matter.legalPlan?.steps?.length || 0})` }]
                  : []),
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={issueSubTab === s.id}
                  aria-pressed={issueSubTab === s.id}
                  onClick={() => setIssueSubTab(s.id)}
                  className={`lot-panel-tab${issueSubTab === s.id ? " active" : ""}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}

          {activeTab === "tasks" && (
            <div className="lot-panel-tabs" role="tablist" aria-label="Tasks and Deadlines sections">
              {[
                { id: "deadlines" as TaskSubTab, label: `Dates & Deadlines (${openDeadlinesCount})` },
                { id: "calendar" as TaskSubTab, label: "Calendar" },
                { id: "next_steps" as TaskSubTab, label: `Next Legal Steps (${clientSteps.length})` },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={taskSubTab === s.id}
                  aria-pressed={taskSubTab === s.id}
                  onClick={() => setTaskSubTab(s.id)}
                  className={`lot-panel-tab${taskSubTab === s.id ? " active" : ""}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}

          {activeTab === "timeline" && (
            <div className="lot-panel-tabs" role="tablist" aria-label="Filter timeline categories">
              {[
                { id: "all", label: "All Dated" },
                { id: "event", label: "Events" },
                { id: "notice", label: "Notices" },
                { id: "financial", label: "Payments & Damages" },
                { id: "contract", label: "Contracts & Signatures" },
                { id: "deadline", label: "Deadlines" },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={timelineCategory === cat.id}
                  onClick={() => setTimelineCategory(cat.id)}
                  className={`lot-panel-tab${
                    timelineCategory === cat.id ? " active" : ""
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          )}

          <div
            key={`${activeTab}-${issueSubTab}-${taskSubTab}-${timelineCategory}`}
            className={`ja-fade-in min-w-0 ${
              compactMode ? "space-y-2.5 p-3" : "space-y-4 p-5"
            }`}
          >
            {/* CASE PACKET & ISSUE SPOTTING -> RED FLAGS */}
            {(activeTab === "packet" || (activeTab === "issues" && issueSubTab === "brief")) && (
              <>
                {/* Contractual Guardrails Strip */}
                <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3.5 text-xs sm:grid-cols-4">
                  <div>
                    <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                      Governing Law
                    </p>
                    <p className="mt-0.5 font-semibold text-white">
                      {matter.governingLaw ||
                        (analysisRunning ? (
                          <span className="text-[#00A8FF]">AI running...</span>
                        ) : (
                          "Not extracted"
                        ))}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                      Cure Window
                    </p>
                    <p className="mt-0.5 font-semibold text-white">
                      {matter.curePeriodDays !== undefined ? (
                        `${matter.curePeriodDays} days`
                      ) : analysisRunning ? (
                        <span className="text-[#00A8FF]">AI running...</span>
                      ) : (
                        "None found"
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                      Liability Cap
                    </p>
                    <p className="mt-0.5 font-semibold text-white">
                      {matter.liabilityCapCents !== undefined ? (
                        formatUsd(matter.liabilityCapCents)
                      ) : analysisRunning ? (
                        <span className="text-[#00A8FF]">AI running...</span>
                      ) : (
                        "None found"
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                      Forum / Venue
                    </p>
                    <p className="mt-0.5 truncate font-semibold text-white">
                      {matter.venueOrArbitration ? (
                        "Specified (see quote)"
                      ) : analysisRunning ? (
                        <span className="text-[#00A8FF]">AI running...</span>
                      ) : (
                        "Not specified"
                      )}
                    </p>
                  </div>
                </div>

                {/* Box 1: Automated Contradictions & Risk Flags (Documents-style expandable box) */}
                <div
                  className={`lot-panel overflow-hidden transition-all duration-300${
                    contradictionsOpen ? " border-[rgba(0,168,255,0.42)] shadow-lg" : ""
                  }`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={contradictionsOpen}
                    onClick={() => setContradictionsOpen((v) => !v)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setContradictionsOpen((v) => !v);
                      }
                    }}
                    className={`flex flex-wrap items-center justify-between transition-colors duration-200 cursor-pointer ${
                      compactMode ? "gap-2.5 px-3.5 py-2.5" : "gap-4 px-5 py-4"
                    } ${
                      contradictionsOpen
                        ? "border-b border-[rgba(130,170,255,0.16)] bg-[#081C38]/55"
                        : "hover:bg-[#081C38]/35"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[rgba(130,170,255,0.2)] bg-[#02050B] text-rose-400">
                        <AlertTriangle className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14.5px] font-medium text-[#F2F6FF]">
                          Automated Contradictions &amp; Risk Flags
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[#93A6C7]">
                          {contradictions.length === 0 ? (
                            <span>
                              {analysisRunning
                                ? "AI checking files for contradictions and gaps..."
                                : "No contradictions or missing-evidence risks flagged"}
                            </span>
                          ) : (
                            <>
                              <span>
                                {contradictions.length} item{contradictions.length === 1 ? "" : "s"}
                              </span>
                              <span>
                                {metrics.unresolvedContradictions} open ·{" "}
                                {contradictions.length - metrics.unresolvedContradictions} resolved
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span
                        className={`lot-chip ${
                          analysisRunning && contradictions.length === 0
                            ? "ai"
                            : metrics.unresolvedContradictions > 0
                            ? "warn"
                            : "ok"
                        }`}
                      >
                        {analysisRunning && contradictions.length === 0 && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {analysisRunning && contradictions.length === 0
                          ? "Scanning"
                          : metrics.unresolvedContradictions > 0
                          ? `${metrics.unresolvedContradictions} open`
                          : contradictions.length === 0
                          ? "All clear"
                          : "All resolved"}
                      </span>

                      <button
                        type="button"
                        onClick={() => setContradictionsOpen((v) => !v)}
                        className={`lot-btn lot-btn-sm ${
                          contradictionsOpen ? "lot-btn-ghost" : "lot-btn-primary"
                        }`}
                      >
                        <span>{contradictionsOpen ? "Close" : "Open"}</span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform duration-300 ${
                            contradictionsOpen ? "rotate-180" : "rotate-0"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className={`lot-accordion${contradictionsOpen ? " open" : ""}`}>
                    <div className="lot-accordion-inner">
                      <div
                        className={`bg-[#02050B]/55 ${
                          compactMode ? "space-y-1.5 p-2.5" : "space-y-2.5 p-4"
                        }`}
                      >
                        {contradictions.length === 0 ? (
                          analysisRunning ? (
                            <div className="flex min-w-0 items-center gap-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-3.5 text-xs text-sky-100">
                              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
                              <span className="ja-wrap min-w-0 flex-1">
                                AI running — checking your files for contradictions, gaps, and helpful risk notes...
                              </span>
                            </div>
                          ) : (
                            <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/35 p-3 text-xs text-emerald-200">
                              Everything looks consistent so far — no contradictions or missing-evidence risks flagged!
                            </div>
                          )
                        ) : (
                          contradictions.map((c) => (
                            <div
                              key={c.id}
                              className={`min-w-0 rounded-lg border p-3.5 ja-card ${
                                c.resolved
                                  ? "border-sky-400/15 bg-[#02050B]/50 opacity-60"
                                  : c.severity === "critical"
                                  ? "border-rose-400/40 bg-rose-950/35"
                                  : c.severity === "warning"
                                  ? "border-amber-400/40 bg-amber-950/35"
                                  : "border-sky-400/30 bg-sky-950/35"
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <span
                                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                                      c.severity === "critical"
                                        ? "bg-rose-500/25 text-rose-200"
                                        : c.severity === "warning"
                                        ? "bg-amber-500/25 text-amber-200"
                                        : "bg-sky-500/25 text-[#00A8FF]"
                                    }`}
                                  >
                                    {c.severity}
                                  </span>
                                  <h4 className="ja-wrap min-w-0 text-sm font-semibold text-white">
                                    {c.title}
                                  </h4>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {isTaskFailureContradiction(c.title) && !analysisRunning && (
                                    <button
                                      type="button"
                                      disabled={busyAction === "retry-task"}
                                      onClick={() =>
                                        updateMatterDecision(
                                          { reanalyze: true, retryFailedOnly: true },
                                          "retry-task"
                                        )
                                      }
                                      className="ja-btn inline-flex items-center gap-1 rounded border border-rose-300/40 bg-rose-900/60 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-800/70 disabled:opacity-50"
                                    >
                                      <RefreshCw className="h-3 w-3" />
                                      Retry Task
                                    </button>
                                  )}
                                  {isReviewer && (
                                    <button
                                      type="button"
                                      onClick={() => toggleContradiction(c.id, !c.resolved)}
                                      className="ja-btn rounded border border-sky-400/25 bg-[#081C38] px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:border-[#00A8FF]"
                                    >
                                      {c.resolved ? "Reopen" : "Mark Resolved"}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="ja-wrap mt-1.5 text-xs leading-relaxed text-slate-300">
                                {c.description}
                              </p>
                              {c.relatedFactIds.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {Array.from(new Set(c.relatedFactIds)).map((fid) => {
                                    const rf = factMap.get(fid);
                                    if (!rf?.anchor) return null;
                                    return (
                                      <button
                                        key={fid}
                                        type="button"
                                        onClick={() => inspectAnchor(rf.anchor!)}
                                        className="ja-btn inline-flex min-w-0 max-w-full items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2 py-0.5 text-left text-[11px] font-medium text-[#00A8FF] hover:border-[#00A8FF]"
                                      >
                                        <FileSearch className="h-3 w-3 shrink-0" />
                                        <span className="ja-wrap">
                                          {rf.anchor.documentName} · p.{rf.anchor.pageNumber}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Box 2: Extracted Evidence & Client Statements (Documents-style expandable box) */}
                <div
                  className={`lot-panel overflow-hidden transition-all duration-300${
                    factsOpen ? " border-[rgba(0,168,255,0.42)] shadow-lg" : ""
                  }`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={factsOpen}
                    onClick={() => setFactsOpen((v) => !v)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setFactsOpen((v) => !v);
                      }
                    }}
                    className={`flex flex-wrap items-center justify-between transition-colors duration-200 cursor-pointer ${
                      compactMode ? "gap-2.5 px-3.5 py-2.5" : "gap-4 px-5 py-4"
                    } ${
                      factsOpen
                        ? "border-b border-[rgba(130,170,255,0.16)] bg-[#081C38]/55"
                        : "hover:bg-[#081C38]/35"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[rgba(130,170,255,0.2)] bg-[#02050B] text-[#00A8FF]">
                        <ShieldCheck className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14.5px] font-medium text-[#F2F6FF]">
                          Extracted Evidence &amp; Client Statements
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[#93A6C7]">
                          {facts.length === 0 ? (
                            <span>
                              {analysisRunning
                                ? "AI pulling source-linked quotes from your files..."
                                : "No key facts pulled yet"}
                            </span>
                          ) : (
                            <>
                              <span>
                                {facts.length} statement{facts.length === 1 ? "" : "s"}
                              </span>
                              <span>
                                {metrics.attorneyApprovedFacts} / {facts.length} attorney approved
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span
                        className={`lot-chip ${
                          analysisRunning && facts.length === 0
                            ? "ai"
                            : facts.length > 0 && metrics.attorneyApprovedFacts === facts.length
                            ? "ok"
                            : "ai"
                        }`}
                      >
                        {analysisRunning && facts.length === 0 && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {analysisRunning && facts.length === 0
                          ? "Scanning"
                          : `${facts.length} item${facts.length === 1 ? "" : "s"}`}
                      </span>

                      <button
                        type="button"
                        onClick={() => setFactsOpen((v) => !v)}
                        className={`lot-btn lot-btn-sm ${
                          factsOpen ? "lot-btn-ghost" : "lot-btn-primary"
                        }`}
                      >
                        <span>{factsOpen ? "Close" : "Open"}</span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform duration-300 ${
                            factsOpen ? "rotate-180" : "rotate-0"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className={`lot-accordion${factsOpen ? " open" : ""}`}>
                    <div className="lot-accordion-inner">
                      <div
                        className={`bg-[#02050B]/55 ${
                          compactMode ? "space-y-1.5 p-2.5" : "space-y-2.5 p-4"
                        }`}
                      >
                        {facts.length === 0 && analysisRunning ? (
                          <div className="flex min-w-0 items-center gap-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-3.5 text-xs text-sky-100">
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
                            <span className="ja-wrap min-w-0 flex-1">
                              AI running — reading your pages and pulling helpful source-linked quotes...
                            </span>
                          </div>
                        ) : facts.length === 0 ? (
                          <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3 text-xs text-[#93A6C7]">
                            No key facts pulled yet — once your documents finish scanning, every point will link right back to its source page.
                          </div>
                        ) : (
                          facts.map(renderFactCard)
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: AI LEGAL STRATEGY & NEXT STEPS PLAN */}
            {activeTab === "issues" && issueSubTab === "strategy" && isReviewer && (
              <div className="min-w-0 space-y-4">
                {!matter.legalPlan ? (
                  analysisRunning ? (
                    <div className="flex min-w-0 items-center gap-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-4 text-xs text-sky-100">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
                      <span className="ja-wrap min-w-0 flex-1">
                        AI running — formulating your legal strategy and prioritized next steps ({summarizeAnalysisPhase(analysisJob?.phase)})...
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4 text-xs text-[#93A6C7]">
                      No legal strategy plan has been generated yet. Click{" "}
                      <strong className="text-white">Re-Run AI</strong> to scan the
                      working copies and formulate a winning legal action plan.
                    </div>
                  )
                ) : (
                  <>
                    {/* Executive Strategy Thesis */}
                    <div className="min-w-0 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/75 p-4">
                      <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#00A8FF]">
                        <Compass className="h-4 w-4 shrink-0" />
                        Winning Case Strategy &amp; Path to Prevail
                      </h3>
                      <p className="ja-wrap mt-2 text-xs leading-relaxed text-slate-100">
                        {matter.legalPlan.executiveThesis}
                      </p>
                    </div>

                    {/* Leverage vs Vulnerabilities */}
                    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                      <div className="min-w-0 rounded-lg border border-emerald-500/30 bg-emerald-950/25 p-3.5">
                        <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                          Winning Leverage ({matter.legalPlan.winningLeverage.length})
                        </h4>
                        <ul className="mt-2 space-y-1.5 text-xs text-slate-200">
                          {matter.legalPlan.winningLeverage.length === 0 ? (
                            <li className="italic text-[#93A6C7]">None noted yet.</li>
                          ) : (
                            matter.legalPlan.winningLeverage.map((item, idx) => (
                              <li key={idx} className="flex min-w-0 items-start gap-1.5">
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                                <span className="ja-wrap min-w-0 flex-1">{item}</span>
                              </li>
                            ))
                          )}
                        </ul>
                      </div>

                      <div className="min-w-0 rounded-lg border border-amber-400/30 bg-amber-950/25 p-3.5">
                        <h4 className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                          Vulnerabilities to Cure ({matter.legalPlan.keyVulnerabilities.length})
                        </h4>
                        <ul className="mt-2 space-y-1.5 text-xs text-slate-200">
                          {matter.legalPlan.keyVulnerabilities.length === 0 ? (
                            <li className="italic text-[#93A6C7]">None flagged.</li>
                          ) : (
                            matter.legalPlan.keyVulnerabilities.map((item, idx) => (
                              <li key={idx} className="flex min-w-0 items-start gap-1.5">
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                                <span className="ja-wrap min-w-0 flex-1">{item}</span>
                              </li>
                            ))
                          )}
                        </ul>
                      </div>
                    </div>

                    {/* Prioritized Next Legal Steps */}
                    <div className="min-w-0 space-y-2.5">
                      <h3 className="font-mono-code text-xs font-semibold uppercase tracking-wider text-[#93A6C7]">
                        Recommended Next Legal Steps ({matter.legalPlan.steps.length})
                      </h3>
                      {matter.legalPlan.steps.map((step, sIdx) => (
                        <div
                          key={sIdx}
                          className="min-w-0 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3.5 ja-card"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="ja-wrap min-w-0 text-sm font-semibold text-white">
                              {sIdx + 1}. {step.title}
                            </h4>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase ${
                                step.priority === "immediate"
                                  ? "bg-rose-500/20 text-rose-200"
                                  : step.priority === "short_term"
                                  ? "bg-amber-500/20 text-amber-200"
                                  : step.priority === "pre_litigation"
                                  ? "bg-sky-500/20 text-[#00A8FF]"
                                  : "bg-purple-500/20 text-purple-200"
                              }`}
                            >
                              {step.priority.replace(/_/g, " ")}
                            </span>
                          </div>
                          {step.rationale && (
                            <p className="ja-wrap mt-1.5 text-xs leading-relaxed text-slate-300">
                              {step.rationale}
                            </p>
                          )}
                          {step.actionItems.length > 0 && (
                            <ul className="mt-2 space-y-1 border-t border-sky-400/15 pt-2 text-xs text-slate-200">
                              {step.actionItems.map((act, aIdx) => (
                                <li key={aIdx} className="flex min-w-0 items-start gap-2">
                                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00A8FF]" />
                                  <span className="ja-wrap min-w-0 flex-1">{act}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB: CLIENT RECOMMENDED NEXT LEGAL STEPS */}
            {activeTab === "tasks" && taskSubTab === "next_steps" && (
              <NextLegalStepsTab
                workspace={workspace}
                analysisRunning={analysisRunning}
                compactMode={compactMode}
                onWorkspaceUpdated={applyActionResult}
                onJumpToDate={(iso) => {
                  setCalendarFocusDate(iso);
                  setActiveTab("tasks");
                  setTaskSubTab("calendar");
                }}
              />
            )}

            {/* TAB 3: CONTRACT ELEMENTS */}
            {activeTab === "issues" && issueSubTab === "elements" && (
              <div className={compactMode ? "min-w-0 space-y-1.5" : "min-w-0 space-y-3"}>
                <p className="text-xs text-[#93A6C7]">
                  Each core part of your dispute is matched directly to verified quotes from your files.
                </p>
                {elements.length === 0 && analysisRunning && (
                  <div className="flex min-w-0 items-center gap-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-3.5 text-xs text-sky-100">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
                    <span className="ja-wrap min-w-0 flex-1">
                      AI running — organizing dispute elements from your uploaded records...
                    </span>
                  </div>
                )}
                {elements.map((el) => (
                  <div
                    key={el.id}
                    className="min-w-0 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4 ja-card"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="ja-wrap flex min-w-0 items-center gap-2 text-sm font-semibold text-white">
                        <Scale className="h-4 w-4 shrink-0 text-[#00A8FF]" />
                        <span>{el.label}</span>
                      </h4>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono-code text-[10px] font-semibold uppercase ${
                          el.status === "supported"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : el.status === "partial_or_disputed"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-rose-500/20 text-rose-200"
                        }`}
                      >
                        {el.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="ja-wrap mt-1.5 text-xs text-slate-300">{el.summary}</p>
                    {el.supportingFactIds.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {Array.from(new Set(el.supportingFactIds)).map((fid) => {
                          const f = factMap.get(fid);
                          if (!f) return null;
                          return f.anchor ? (
                            <button
                              key={fid}
                              type="button"
                              onClick={() => inspectAnchor(f.anchor!)}
                              className="ja-btn inline-flex min-w-0 max-w-full items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2 py-1 text-left text-[11px] font-medium text-[#00A8FF] hover:border-[#00A8FF]"
                            >
                              <FileSearch className="h-3 w-3 shrink-0" />
                              <span className="ja-wrap">
                                {f.title} ({f.anchor.documentName} · p.{f.anchor.pageNumber})
                              </span>
                            </button>
                          ) : (
                            <span
                              key={fid}
                              className="ja-wrap rounded border border-amber-400/35 bg-amber-950/40 px-2 py-1 text-[11px] text-amber-200"
                            >
                              {f.title}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* TAB 4: SPECIFIC CHRONOLOGICAL TIMELINE */}
            {activeTab === "timeline" && (
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#00A8FF]">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      Chronological Event Sequence
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#93A6C7]">
                      Dated events in sequence with time elapsed between milestones. For due dates &amp; reminders, check <strong className="text-white">Dates &amp; Deadlines</strong>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setTimelineOrder((o) => (o === "asc" ? "desc" : "asc"))
                    }
                    className="ja-btn inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-[#081C38] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#00A8FF]"
                  >
                    <ArrowDownUp className="h-3 w-3 text-[#00A8FF]" />
                    {timelineOrder === "asc" ? "Oldest First" : "Newest First"}
                  </button>
                </div>

                {datedTimelineFacts.length === 0 && analysisRunning ? (
                  <div className="flex min-w-0 items-center gap-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-3.5 text-xs text-sky-100">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00A8FF]" />
                    <span className="ja-wrap min-w-0 flex-1">
                      AI running — putting your chronological event sequence together...
                    </span>
                  </div>
                ) : datedTimelineFacts.length === 0 ? (
                  <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4 text-xs text-[#93A6C7]">
                    No dated events match this category filter.
                  </div>
                ) : (
                  <div
                    key={timelineOrder}
                    className={`ja-fade-in relative border-l-2 border-sky-400/25 pl-4 ${
                      compactMode ? "space-y-1.5" : "space-y-3"
                    }`}
                  >
                    {datedTimelineFacts.map((f, idx) => {
                      const prev = idx > 0 ? datedTimelineFacts[idx - 1] : undefined;
                      const gapDays =
                        prev?.eventDate && f.eventDate
                          ? Math.abs(daysBetweenIso(prev.eventDate, f.eventDate) ?? 0)
                          : null;
                      return (
                        <div key={f.id} className="space-y-1.5">
                          {gapDays !== null && gapDays > 0 && (
                            <p className="font-mono-code text-[10px] text-[#93A6C7]">
                              {timelineOrder === "asc"
                                ? `+${gapDays} day${gapDays === 1 ? "" : "s"} later`
                                : `${gapDays} day${gapDays === 1 ? "" : "s"} earlier`}
                            </p>
                          )}
                          <div className="relative">
                            <span
                              aria-hidden="true"
                              className="absolute -left-[22px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[#02050B] bg-[#00A8FF]"
                            />
                            {renderFactCard(f)}
                          </div>
                        </div>
                      );
                    })}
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
                      {showUndatedInTimeline ? "Hide" : "Show"} Undated Terms &amp; Background Claims ({undatedTimelineFacts.length})
                    </button>
                    <div
                      aria-hidden={!showUndatedInTimeline}
                      className={`lot-accordion${showUndatedInTimeline ? " open" : ""}`}
                    >
                      <div className="lot-accordion-inner">
                        <div className="mt-2.5 space-y-2.5">
                          {undatedTimelineFacts.map(renderFactCard)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB: IMPORTANT DATES & DEADLINES */}
            {activeTab === "tasks" && taskSubTab === "deadlines" && (
              <DeadlinesTab
                workspace={workspace}
                userRole={userRole}
                compactMode={compactMode}
                onWorkspaceUpdated={applyActionResult}
                onInspectAnchor={inspectAnchor}
                onOpenCalendar={(iso) => {
                  setCalendarFocusDate(iso);
                  setActiveTab("tasks");
                  setTaskSubTab("calendar");
                }}
              />
            )}

            {/* TAB: SUBMITTABLE LEGAL DRAFTING STUDIO */}
            {activeTab === "drafts" && (
              <DraftingStudioTab
                workspace={workspace}
                userRole={userRole}
                currentUserId={currentUserId}
                analysisRunning={analysisRunning}
                defaultVisibility={preferences?.defaultDraftVisibility}
                onWorkspaceUpdated={applyActionResult}
                onSelectAnchor={inspectAnchor}
              />
            )}

            {/* TAB: INTERACTIVE DEADLINE CALENDAR */}
            {activeTab === "tasks" && taskSubTab === "calendar" && (
              <DeadlineCalendarTab
                workspace={workspace}
                userRole={userRole}
                initialFocusDate={calendarFocusDate}
                accountPrefs={preferences}
                onAccountPrefsChange={onUpdatePreferences}
                onWorkspaceUpdated={applyActionResult}
                onInspectAnchor={inspectAnchor}
              />
            )}

            {/* TAB 6: CLIENT Q&A & IMMUTABLE AUDIT LOG */}
            {activeTab === "issues" && issueSubTab === "audit" && (
              <div className="min-w-0 space-y-4">
                <div className="space-y-2">
                  <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#93A6C7]">
                    <HelpCircle className="h-3.5 w-3.5 shrink-0 text-purple-400" />
                    Follow-Up Questions ({questions.length})
                  </h3>
                  {questions.length === 0 ? (
                    analysisRunning ? (
                      <div className="flex min-w-0 items-center gap-2.5 rounded-lg border border-[#00A8FF]/35 bg-[#081C38]/80 p-3 text-xs text-sky-100">
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00A8FF]" />
                        <span className="ja-wrap min-w-0 flex-1">
                          AI running — checking if any extra details or missing documents would help...
                        </span>
                      </div>
                    ) : (
                      <p className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3 text-xs text-[#93A6C7]">
                        No follow-up questions needed right now.
                      </p>
                    )
                  ) : (
                    questions.map((q) => (
                      <div
                        key={q.id}
                        className="min-w-0 rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-3 text-xs ja-card"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="ja-wrap min-w-0 font-semibold text-white">{q.question}</span>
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
                            <strong className="text-white">Response:</strong> {q.clientAnswer}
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
                              placeholder="Type your response..."
                              className="min-w-0 flex-1 rounded border border-sky-400/25 bg-[#061329] px-2.5 py-1 text-xs text-white placeholder-[#93A6C7]/50 focus:border-[#00A8FF] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={
                                busyAction === `q-${q.id}` ||
                                !(clientAnswers[q.id] || "").trim()
                              }
                              onClick={() => handleAnswerClarification(q.id)}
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

                <div className="min-w-0 space-y-2">
                  <h3 className="flex items-center gap-1.5 font-mono-code text-xs font-semibold uppercase tracking-wider text-[#93A6C7]">
                    <History className="h-3.5 w-3.5 shrink-0 text-[#93A6C7]" />
                    Case Activity Log ({auditEvents.length})
                  </h3>
                  <div className="space-y-1.5">
                    {auditEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="min-w-0 rounded border border-sky-400/15 bg-[#02050B]/70 px-3 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#93A6C7]">
                          <span className="ja-wrap font-mono-code font-semibold uppercase text-[#00A8FF]">
                            {AUDIT_ACTOR_LABELS[ev.actor] ?? "System"} ·{" "}
                            {ev.action.replace(/_/g, " ")}
                          </span>
                          <span className="font-mono-code">
                            {new Date(ev.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="ja-wrap mt-0.5 text-slate-300">{ev.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* File Index Overlay Modal */}
      <FileIndexModal
        open={fileIndexOpen}
        matterId={matter.id}
        documents={documents}
        pagesByDocument={pagesByDocument}
        analysisRunning={analysisRunning}
        uploading={busyAction === "add-files"}
        busyAction={busyAction}
        showRetryScanButtons
        onClose={() => setFileIndexOpen(false)}
        onUploadFiles={handleAddMoreFiles}
        onInspectDocument={(docId, page) => {
          setSelectedDocId(docId);
          setSelectedPage(page);
          setActiveAnchor(null);
          setDocViewerOpen(true);
          setActiveTab("documents");
        }}
        onRetryScanDoc={(docId) =>
          void updateMatterDecision(
            { reanalyze: true, documentId: docId, scanOnly: true },
            `scan-doc-${docId}`
          )
        }
      />

      {shareOpen && (
        <MatterShareModal
          matterId={matter.id}
          matterTitle={matter.title}
          defaultEmail={matter.clientEmail}
          onClose={() => setShareOpen(false)}
        />
      )}

      {/* Floating Case Assistant Chat (hidden when already in full-page AI Workspace) */}
      {activeTab !== "ai" && (
        <MatterChatBox
          matterId={matter.id}
          matterTitle={matter.title}
          defaultChatState={preferences?.defaultChatState}
          onInspectAnchor={inspectAnchor}
        />
      )}
    </div>
  );
}
