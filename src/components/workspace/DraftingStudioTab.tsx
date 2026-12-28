"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderCheck,
  Loader2,
  Lock,
  Save,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import type {
  LegalDraft,
  LegalDraftExportFormat,
  LegalDraftFormatStyle,
  LegalDraftMetadata,
  LegalDraftSection,
  LegalDraftTaskType,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserRole,
} from "@/lib/domain/types";
import { documentStatusLabel } from "@/lib/domain/document-status";
import {
  CLIENT_SELF_HELP_TASK_TYPES,
  isClientSelfHelpTask,
  LEGAL_TASK_CATALOG,
  LEGAL_TASK_LIST,
  type TaskCategory,
} from "@/lib/drafting/task-catalog";

interface DraftingStudioTabProps {
  workspace: MatterWorkspace;
  userRole: UserRole;
  currentUserId?: string;
  analysisRunning: boolean;
  defaultVisibility?: "shared" | "attorney_only";
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onSelectAnchor: (anchor: SourceQuoteAnchor) => void;
}

const FORMAT_LABELS: Record<LegalDraftFormatStyle, string> = {
  court_filing: "Court Caption",
  memo_header: "Memo Header",
  letterhead: "Formal Letterhead",
  instrument: "Legal Instrument",
};

const CATEGORIES: TaskCategory[] = [
  "Memoranda & Briefs",
  "Letters",
  "Litigation & Court Filings",
  "Transactional & Estate",
];

function buildClientPlainText(draft: LegalDraft): string {
  const m = draft.metadata;
  const lines: string[] = [];
  if (draft.formatStyle === "court_filing") {
    lines.push((m.courtName || "[COURT NAME]").toUpperCase());
    lines.push(`${m.captionPlaintiff || "[PLAINTIFF]"} v. ${m.captionDefendant || "[DEFENDANT]"}`);
    lines.push(m.caseNumber || "Case No. ____________");
    lines.push("");
  } else if (draft.formatStyle === "memo_header") {
    lines.push("MEMORANDUM");
    lines.push(`TO: ${m.judgeOrRecipient || "Supervising Attorney"}`);
    lines.push(`FROM: ${m.authorName || "[Drafter]"}`);
    lines.push(`DATE: ${m.documentDate || ""}`);
    lines.push(`RE: ${draft.title}`);
    lines.push("");
  } else if (draft.formatStyle === "letterhead") {
    if (m.firmOrOrg) lines.push(m.firmOrOrg.toUpperCase());
    lines.push(`Date: ${m.documentDate || ""}`);
    if (m.deliveryMethod) lines.push(m.deliveryMethod);
    lines.push(m.recipientName || "[Recipient]");
    lines.push(`RE: ${draft.title}`);
    lines.push("");
  }
  lines.push(draft.title.toUpperCase(), "");
  for (const s of draft.sections) {
    lines.push(s.heading, s.body, "");
  }
  return lines.join("\n").trim();
}

export function DraftingStudioTab({
  workspace,
  userRole,
  currentUserId,
  analysisRunning,
  defaultVisibility = "shared",
  onWorkspaceUpdated,
  onSelectAnchor,
}: DraftingStudioTabProps) {
  const isStaff =
    userRole === "attorney" || userRole === "staff" || userRole === "admin";
  const availableTasks = useMemo(
    () =>
      isStaff
        ? LEGAL_TASK_LIST
        : LEGAL_TASK_LIST.filter((t) =>
            CLIENT_SELF_HELP_TASK_TYPES.includes(t.taskType)
          ),
    [isStaff]
  );

  const drafts = useMemo(() => workspace.drafts ?? [], [workspace.drafts]);
  const [selectedTask, setSelectedTask] = useState<LegalDraftTaskType>(
    isStaff ? "objective_memorandum" : "persuasive_demand_letter"
  );
  const [createVisibility, setCreateVisibility] = useState<"attorney_only" | "shared">(
    isStaff ? defaultVisibility : "shared"
  );

  useEffect(() => {
    if (isStaff) {
      setCreateVisibility(defaultVisibility);
    }
  }, [isStaff, defaultVisibility]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(
    drafts[0]?.id ?? null
  );
  const [showOptions, setShowOptions] = useState(false);
  const [customInstructions, setCustomInstructions] = useState("");
  const [headerDraft, setHeaderDraft] = useState<LegalDraftMetadata>({});
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<LegalDraftExportFormat | null>(null);
  const [packetBusy, setPacketBusy] = useState<"binder" | "intake" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === activeDraftId) ?? null,
    [drafts, activeDraftId]
  );

  // Local editable buffer for the currently selected draft
  const [editTitle, setEditTitle] = useState("");
  const [editSections, setEditSections] = useState<LegalDraftSection[]>([]);
  const [editMeta, setEditMeta] = useState<LegalDraftMetadata>({});
  const [editStatus, setEditStatus] = useState<LegalDraft["status"]>("draft");
  const [editVisibility, setEditVisibility] = useState<LegalDraft["visibility"]>("shared");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!activeDraft && drafts.length > 0) {
      setActiveDraftId(drafts[0].id);
    }
  }, [activeDraft, drafts]);

  useEffect(() => {
    if (!activeDraft) return;
    setEditTitle(activeDraft.title);
    setEditSections(activeDraft.sections.map((s) => ({ ...s })));
    setEditMeta({ ...activeDraft.metadata });
    setEditStatus(activeDraft.status);
    setEditVisibility(activeDraft.visibility);
    setDirty(false);
  }, [activeDraft]);

  const canEditActiveDraft = Boolean(
    activeDraft &&
      (isStaff ||
        (activeDraft.createdByUserId === currentUserId &&
          isClientSelfHelpTask(activeDraft.taskType)))
  );

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const requestedVis =
        isStaff
          ? selectedTask === "objective_memorandum" && createVisibility !== "shared"
            ? "attorney_only"
            : createVisibility
          : "shared";
      const res = await fetch(`/api/matters/${workspace.matter.id}/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskType: selectedTask,
          metadata: headerDraft,
          customInstructions: customInstructions.trim() || undefined,
          visibility: requestedVis,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace || !data.draft) {
        setError(data.error || "Could not generate draft.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
      setActiveDraftId(data.draft.id);
      setCustomInstructions("");
      setShowOptions(false);
    } catch {
      setError("Network error while generating legal draft.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleSave(
    nextStatus?: LegalDraft["status"],
    nextVisibility?: LegalDraft["visibility"]
  ) {
    if (!activeDraft) return;
    setSaving(true);
    setError(null);
    const statusToSave = nextStatus ?? editStatus;
    const visibilityToSave = nextVisibility ?? editVisibility;
    try {
      const res = await fetch(
        `/api/matters/${workspace.matter.id}/drafts/${activeDraft.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: editTitle,
            metadata: editMeta,
            sections: editSections,
            status: statusToSave,
            ...(isStaff ? { visibility: visibilityToSave } : {}),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not save draft edits.");
        return;
      }
      setEditStatus(statusToSave);
      setEditVisibility(visibilityToSave);
      setDirty(false);
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Network error while saving draft.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(draftId: string) {
    setError(null);
    try {
      const res = await fetch(
        `/api/matters/${workspace.matter.id}/drafts/${draftId}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not delete draft.");
        return;
      }
      if (activeDraftId === draftId) {
        const remaining = (data.workspace.drafts || []) as LegalDraft[];
        setActiveDraftId(remaining[0]?.id ?? null);
      }
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Network error while deleting draft.");
    }
  }

  async function handleExport(format: LegalDraftExportFormat) {
    if (!activeDraft) return;
    if (dirty) {
      await handleSave();
    }
    setExporting(format);
    setError(null);
    try {
      const res = await fetch(
        `/api/matters/${workspace.matter.id}/drafts/${activeDraft.id}/export?format=${format}`
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Failed to export ${format.toUpperCase()}.`);
        return;
      }
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") || "";
      const filename =
        /filename="([^"]+)"/.exec(disp)?.[1] ||
        `${LEGAL_TASK_CATALOG[activeDraft.taskType].shortLabel}.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(`Could not download ${format.toUpperCase()} export.`);
    } finally {
      setExporting(null);
    }
  }

  async function handleCopyText() {
    if (!activeDraft) return;
    const text = buildClientPlainText({
      ...activeDraft,
      title: editTitle,
      metadata: editMeta,
      sections: editSections,
    });
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleExportPacket(kind: "intake" | "binder") {
    setPacketBusy(kind);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${workspace.matter.id}/export?type=${kind}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "The packet export could not be generated. Please try again.");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const filename =
        /filename="([^"]+)"/.exec(disposition)?.[1] ||
        `${workspace.matter.title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60)}_${kind}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("The packet export could not be generated. Please try again.");
    } finally {
      setPacketBusy(null);
    }
  }

  function handleExportMarkdown() {
    const { matter, contradictions, facts, documents, metrics } = workspace;
    const formatUsd = (cents?: number) => {
      if (cents === undefined || cents === null) return "—";
      const sign = cents < 0 ? "-" : "";
      return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    };
    const lines: string[] = [
      `# ${matter.title}`,
      `- **Stage:** ${matter.stage}`,
      `- **Jurisdiction:** ${matter.jurisdiction}`,
      `- **Claimed Amount:** ${formatUsd(matter.claimedAmountCents)}`,
      `- **Governing Law:** ${matter.governingLaw || "Not extracted"}`,
      `- **Cure Window:** ${matter.curePeriodDays !== undefined ? `${matter.curePeriodDays} days` : "None found"}`,
      `- **Liability Cap:** ${matter.liabilityCapCents !== undefined ? formatUsd(matter.liabilityCapCents) : "None found"}`,
      `- **Quote Provenance Rate:** ${metrics.provenancePassRate}%`,
      "",
      `## Automated Red Flags & Contradictions (${contradictions.length})`,
      ...contradictions.map(
        (c) => `- **[${c.severity.toUpperCase()}${c.resolved ? " · RESOLVED" : ""}] ${c.title}:** ${c.description}`
      ),
      "",
      ...(matter.legalPlan
        ? [
            "## Legal Strategy & Winning Action Plan",
            `**Path to Prevail:** ${matter.legalPlan.executiveThesis}`,
            "",
            ...matter.legalPlan.steps.map(
              (s, idx) =>
                `### ${idx + 1}. [${s.priority.toUpperCase()}] ${s.title}\n${s.rationale}\n${s.actionItems
                  .map((a) => `- ${a}`)
                  .join("\n")}`
            ),
            "",
          ]
        : []),
      `## Source-Linked Chronology & Facts (${facts.length})`,
      ...facts.map((f) => {
        const src = f.anchor
          ? `${f.anchor.documentName} (p.${f.anchor.pageNumber}) — "${f.anchor.verbatimQuote}"`
          : f.sourceType;
        return `- **${f.eventDate || "Undated"} · ${f.title}** [${f.verificationStatus}]: ${f.summary} *(Source: ${src})*`;
      }),
      "",
      `## Evidence Coverage Index (${documents.length} files)`,
      ...documents.map(
        (d) =>
          `- \`${d.relativePath || d.filename}\` | ${d.docKind} | ${documentStatusLabel(
            d.ingestionStatus
          )} | ${d.pageCount} page(s) | SHA-256: \`${d.sha256.slice(0, 12)}\``
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${matter.title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60)}_Brief.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectedSpec = LEGAL_TASK_CATALOG[selectedTask];

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-sky-400/25 bg-[#02050B]/80 p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#00A8FF]">
              {isStaff
                ? "Submittable Work-Product Studio (11 Legal Formats)"
                : "Self-Help Document Studio (Client Templates)"}
            </p>
            <p className="mt-0.5 text-xs text-[#93A6C7]">
              {isStaff
                ? "Generate, edit, and export filing-ready PDF, Word (.docx), and plain-text documents grounded in your verified case records."
                : "Draft self-help letters, agreements, or wills grounded in your uploaded files, or download documents shared by your attorney. Self-help templates are drafting aids and not legal advice."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#081C38] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#00A8FF]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#00A8FF]" />
            {showOptions ? "Hide Header Options" : "Caption & Header Options"}
          </button>
        </div>

        {/* Spacious Uniform Template Catalog */}
        <div className="mt-5 space-y-5">
          {CATEGORIES.map((cat) => {
            const items = availableTasks.filter((t) => t.category === cat);
            if (items.length === 0) return null;
            return (
              <div key={cat}>
                <p className="lot-mono mb-2.5 text-[10.5px] uppercase tracking-[0.16em] text-[#5F7398]">
                  {cat}
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => {
                    const active = selectedTask === item.taskType;
                    const count = drafts.filter((d) => d.taskType === item.taskType).length;
                    return (
                      <button
                        key={item.taskType}
                        type="button"
                        onClick={() => {
                          setSelectedTask(item.taskType);
                          if (isStaff) {
                            setCreateVisibility(
                              item.taskType === "objective_memorandum"
                                ? "attorney_only"
                                : "shared"
                            );
                          }
                        }}
                        className={`lot-hover-card flex h-full flex-col justify-between rounded-xl border p-4 text-left ${
                          active
                            ? "border-[#00A8FF] bg-[rgba(8,124,255,0.12)]"
                            : "border-[rgba(130,170,255,0.14)] bg-[#02050B]/55 hover:border-[rgba(130,170,255,0.34)] hover:bg-[#081C38]/55"
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[13.5px] font-medium text-[#F2F6FF]">
                              {item.label}
                            </span>
                            {count > 0 && (
                              <span className="lot-chip ai">{count}</span>
                            )}
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[#93A6C7]">
                            {item.description}
                          </p>
                        </div>
                        <div className="mt-3 flex items-center justify-between pt-2 border-t border-[rgba(130,170,255,0.1)]">
                          <span className="lot-mono text-[10px] uppercase tracking-[0.08em] text-[#5F7398]">
                            {FORMAT_LABELS[item.defaultFormatStyle]}
                          </span>
                          {active && (
                            <span className="lot-mono text-[10px] uppercase tracking-[0.08em] text-[#00A8FF]">
                              Selected
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Task Summary & Generate Action Bar */}
        <div className="mt-5 rounded-xl border border-[rgba(130,170,255,0.22)] bg-[#02050B]/70 p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14.5px] font-semibold text-white">
                  {selectedSpec.label}
                </span>
                <span className="lot-chip ai">
                  {FORMAT_LABELS[selectedSpec.defaultFormatStyle]}
                </span>
              </div>
              <p className="mt-1.5 max-w-[68ch] text-[12.5px] leading-relaxed text-[#93A6C7]">
                {selectedSpec.description}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {isStaff && (
                <select
                  aria-label="Draft visibility"
                  value={createVisibility}
                  onChange={(e) =>
                    setCreateVisibility(
                      e.target.value as "attorney_only" | "shared"
                    )
                  }
                  className="lot-input w-auto py-2 text-[12px]"
                >
                  <option value="shared">Shared with Client</option>
                  <option value="attorney_only">Attorney Only (Private)</option>
                </select>
              )}
              <button
                type="button"
                disabled={generating || analysisRunning}
                onClick={() => void handleGenerate()}
                className="lot-btn lot-btn-primary"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {generating ? "Drafting..." : `Draft ${selectedSpec.shortLabel}`}
              </button>
            </div>
          </div>

          <div
            aria-hidden={!showOptions}
            className={`lot-accordion${showOptions ? " open" : ""}`}
          >
            <div className="lot-accordion-inner">
              <div className="mt-3 grid grid-cols-1 gap-2 border-t border-sky-400/15 pt-3 sm:grid-cols-2">
                <input
                  type="text"
                  tabIndex={showOptions ? 0 : -1}
                  placeholder="Court / Forum Name (optional)"
                  value={headerDraft.courtName ?? ""}
                  onChange={(e) =>
                    setHeaderDraft((p) => ({ ...p, courtName: e.target.value }))
                  }
                  className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  tabIndex={showOptions ? 0 : -1}
                  placeholder="Case / Matter Number (optional)"
                  value={headerDraft.caseNumber ?? ""}
                  onChange={(e) =>
                    setHeaderDraft((p) => ({ ...p, caseNumber: e.target.value }))
                  }
                  className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  tabIndex={showOptions ? 0 : -1}
                  placeholder="Author / Attorney Name"
                  value={headerDraft.authorName ?? ""}
                  onChange={(e) =>
                    setHeaderDraft((p) => ({ ...p, authorName: e.target.value }))
                  }
                  className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  tabIndex={showOptions ? 0 : -1}
                  placeholder="Law Firm / Organization"
                  value={headerDraft.firmOrOrg ?? ""}
                  onChange={(e) =>
                    setHeaderDraft((p) => ({ ...p, firmOrOrg: e.target.value }))
                  }
                  className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  tabIndex={showOptions ? 0 : -1}
                  placeholder="Recipient / Judge Name"
                  value={headerDraft.recipientName ?? ""}
                  onChange={(e) =>
                    setHeaderDraft((p) => ({ ...p, recipientName: e.target.value }))
                  }
                  className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  tabIndex={showOptions ? 0 : -1}
                  placeholder="Document Date (YYYY-MM-DD)"
                  value={headerDraft.documentDate ?? ""}
                  onChange={(e) =>
                    setHeaderDraft((p) => ({ ...p, documentDate: e.target.value }))
                  }
                  className="rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
                <textarea
                  rows={2}
                  tabIndex={showOptions ? 0 : -1}
                  placeholder="Custom drafting instructions (e.g., focus on breach of warranty, include jury demand, specific bequest details for Will...)"
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  className="sm:col-span-2 rounded border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
              </div>
            </div>
          </div>
        </div>

        {error && (
          <p className="mt-2 rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
            {error}
          </p>
        )}
      </div>

      {/* Saved Drafts Switcher */}
      {drafts.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
            Saved Drafts ({drafts.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {drafts.map((d) => {
              const isSelected = d.id === activeDraft?.id;
              const spec = LEGAL_TASK_CATALOG[d.taskType];
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setActiveDraftId(d.id)}
                  className={`ja-btn inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[11px] ${
                    isSelected
                      ? "border-[#00A8FF] bg-[#087CFF]/20 text-white"
                      : "border-sky-400/20 bg-[#02050B]/70 text-[#93A6C7] hover:text-white"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-[#00A8FF]" />
                  <span className="max-w-[180px] truncate font-medium">
                    {spec.shortLabel}
                  </span>
                  {isStaff && d.visibility === "attorney_only" && (
                    <Lock className="h-3 w-3 text-[#C9A45C]" aria-label="Attorney only" />
                  )}
                  {d.status === "ready_for_submission" && (
                    <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Draft Editor & Submittable Export Bar */}
      {activeDraft ? (
        <div className="space-y-3 rounded-xl border border-sky-400/25 bg-[#02050B]/75 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 pb-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#00A8FF]">
                  {LEGAL_TASK_CATALOG[activeDraft.taskType].label}
                </span>
                <span className="text-[10px] text-slate-400">
                  {FORMAT_LABELS[activeDraft.formatStyle]} · {activeDraft.providerUsed}
                </span>
                {isStaff ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void handleSave(
                        undefined,
                        editVisibility === "attorney_only"
                          ? "shared"
                          : "attorney_only"
                      )
                    }
                    title="Toggle whether the client can view this draft"
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      editVisibility === "attorney_only"
                        ? "border-[#C9A45C]/45 bg-[#C9A45C]/15 text-[#C9A45C]"
                        : "border-sky-400/35 bg-sky-500/15 text-[#00A8FF]"
                    }`}
                  >
                    {editVisibility === "attorney_only" ? (
                      <>
                        <Lock className="h-3 w-3" /> Attorney Only
                      </>
                    ) : (
                      <>
                        <Eye className="h-3 w-3" /> Shared with Client
                      </>
                    )}
                  </button>
                ) : !canEditActiveDraft ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-[#00A8FF]">
                    <Eye className="h-3 w-3" /> Shared by Counsel (Read-Only)
                  </span>
                ) : null}
                {editStatus === "ready_for_submission" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <FileCheck2 className="h-3 w-3" /> Ready to Submit
                  </span>
                )}
              </div>
              <input
                type="text"
                readOnly={!canEditActiveDraft}
                value={editTitle}
                onChange={(e) => {
                  setEditTitle(e.target.value);
                  setDirty(true);
                }}
                aria-label="Draft document title"
                className="mt-2 w-full rounded border border-sky-400/25 bg-[#061329] px-2.5 py-1.5 text-sm font-semibold text-white read-only:opacity-80"
              />
            </div>

            {canEditActiveDraft && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving || !dirty}
                  onClick={() => void handleSave()}
                  className="ja-btn inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-[#081C38] px-2.5 py-1.5 text-[11px] font-medium text-white disabled:opacity-45"
                >
                  {saving ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Save className="h-3 w-3 text-[#00A8FF]" />
                  )}
                  Save
                </button>
                {isStaff && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void handleSave(
                        editStatus === "ready_for_submission"
                          ? "draft"
                          : "ready_for_submission"
                      )
                    }
                    className="ja-btn inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25"
                  >
                    <Check className="h-3 w-3" />
                    {editStatus === "ready_for_submission"
                      ? "Mark Draft"
                      : "Approve for Submission"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDelete(activeDraft.id)}
                  title="Delete draft"
                  className="ja-btn inline-flex items-center rounded-md border border-rose-400/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Submittable Format Exports */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-400/20 bg-[#061329] p-2.5">
            <span className="text-[11px] font-semibold text-slate-200">
              Export Submittable Format:
            </span>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport("pdf")}
              className="ja-btn inline-flex items-center gap-1.5 rounded-md bg-[#087CFF] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-50"
            >
              {exporting === "pdf" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              Filing PDF (.pdf)
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport("docx")}
              className="ja-btn inline-flex items-center gap-1.5 rounded-md border border-sky-400/35 bg-[#081C38] px-2.5 py-1 text-[11px] font-semibold text-white hover:border-[#00A8FF] disabled:opacity-50"
            >
              {exporting === "docx" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3 text-[#00A8FF]" />
              )}
              Word (.docx)
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport("txt")}
              className="ja-btn inline-flex items-center gap-1.5 rounded-md border border-sky-400/25 bg-[#081C38] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#00A8FF] disabled:opacity-50"
            >
              {exporting === "txt" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3 text-slate-300" />
              )}
              Plain Text (.txt)
            </button>
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="ja-btn inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#081C38] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#00A8FF]"
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <ClipboardCopy className="h-3 w-3 text-slate-300" />
              )}
              {copied ? "Copied" : "Copy Text"}
            </button>
          </div>

          {/* Inline Metadata / Caption Quick Edit */}
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-sky-400/15 bg-[#061329]/70 p-2.5 sm:grid-cols-2">
            {activeDraft.formatStyle === "court_filing" && (
              <>
                <input
                  type="text"
                  readOnly={!canEditActiveDraft}
                  value={editMeta.courtName ?? ""}
                  onChange={(e) => {
                    setEditMeta((m) => ({ ...m, courtName: e.target.value }));
                    setDirty(true);
                  }}
                  placeholder="Court Name"
                  className="rounded border border-sky-400/20 bg-[#02050B] px-2 py-1 text-[11px] text-white read-only:opacity-80"
                />
                <input
                  type="text"
                  readOnly={!canEditActiveDraft}
                  value={editMeta.caseNumber ?? ""}
                  onChange={(e) => {
                    setEditMeta((m) => ({ ...m, caseNumber: e.target.value }));
                    setDirty(true);
                  }}
                  placeholder="Case Number"
                  className="rounded border border-sky-400/20 bg-[#02050B] px-2 py-1 text-[11px] text-white read-only:opacity-80"
                />
                <input
                  type="text"
                  readOnly={!canEditActiveDraft}
                  value={editMeta.captionPlaintiff ?? ""}
                  onChange={(e) => {
                    setEditMeta((m) => ({ ...m, captionPlaintiff: e.target.value }));
                    setDirty(true);
                  }}
                  placeholder="Plaintiff / Claimant"
                  className="rounded border border-sky-400/20 bg-[#02050B] px-2 py-1 text-[11px] text-white read-only:opacity-80"
                />
                <input
                  type="text"
                  readOnly={!canEditActiveDraft}
                  value={editMeta.captionDefendant ?? ""}
                  onChange={(e) => {
                    setEditMeta((m) => ({ ...m, captionDefendant: e.target.value }));
                    setDirty(true);
                  }}
                  placeholder="Defendant / Respondent"
                  className="rounded border border-sky-400/20 bg-[#02050B] px-2 py-1 text-[11px] text-white read-only:opacity-80"
                />
              </>
            )}
            <input
              type="text"
              readOnly={!canEditActiveDraft}
              value={editMeta.authorName ?? ""}
              onChange={(e) => {
                setEditMeta((m) => ({ ...m, authorName: e.target.value }));
                setDirty(true);
              }}
              placeholder="Author / Counsel Name"
              className="rounded border border-sky-400/20 bg-[#02050B] px-2 py-1 text-[11px] text-white read-only:opacity-80"
            />
            <input
              type="text"
              readOnly={!canEditActiveDraft}
              value={editMeta.firmOrOrg ?? ""}
              onChange={(e) => {
                setEditMeta((m) => ({ ...m, firmOrOrg: e.target.value }));
                setDirty(true);
              }}
              placeholder="Firm / Organization"
              className="rounded border border-sky-400/20 bg-[#02050B] px-2 py-1 text-[11px] text-white read-only:opacity-80"
            />
          </div>

          {/* Section Editors */}
          <div className="space-y-3">
            {editSections.map((sec, idx) => (
              <div
                key={sec.id}
                className="rounded-lg border border-sky-400/20 bg-[#061329]/80 p-2.5"
              >
                <input
                  type="text"
                  readOnly={!canEditActiveDraft}
                  value={sec.heading}
                  onChange={(e) => {
                    const next = [...editSections];
                    next[idx] = { ...sec, heading: e.target.value };
                    setEditSections(next);
                    setDirty(true);
                  }}
                  className="mb-1.5 w-full rounded border border-sky-400/15 bg-[#02050B] px-2 py-1 text-xs font-bold text-[#00A8FF] read-only:opacity-85"
                />
                <textarea
                  rows={5}
                  readOnly={!canEditActiveDraft}
                  value={sec.body}
                  onChange={(e) => {
                    const next = [...editSections];
                    next[idx] = { ...sec, body: e.target.value };
                    setEditSections(next);
                    setDirty(true);
                  }}
                  className="w-full rounded border border-sky-400/15 bg-[#02050B] p-2 text-xs leading-relaxed text-slate-100 read-only:opacity-85"
                />
              </div>
            ))}
          </div>

          {/* Submittable Checklist & Source Citations */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-lg border border-sky-400/15 bg-[#061329]/60 p-2.5">
              <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                Submittable Format Checklist
              </p>
              <ul className="mt-1.5 space-y-1 text-[11px] text-slate-300">
                {LEGAL_TASK_CATALOG[activeDraft.taskType].submittableElements.map(
                  (item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                      <span>{item}</span>
                    </li>
                  )
                )}
              </ul>
            </div>

            <div className="rounded-lg border border-sky-400/15 bg-[#061329]/60 p-2.5">
              <p className="font-mono-code text-[10px] uppercase text-[#93A6C7]">
                Verified Record Citations ({activeDraft.citations.length})
              </p>
              {activeDraft.citations.length === 0 ? (
                <p className="mt-1.5 text-[11px] text-slate-400">
                  No direct document quotes anchored yet.
                </p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activeDraft.citations.map((c, i) => (
                    <button
                      key={`${c.documentId}-${c.pageNumber}-${i}`}
                      type="button"
                      onClick={() => onSelectAnchor(c)}
                      className="rounded border border-sky-400/30 bg-[#081C38] px-2 py-1 text-[10px] text-[#00A8FF] hover:border-[#00A8FF] hover:text-white"
                    >
                      {c.documentName} · p.{c.pageNumber}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="lot-empty-card py-8">
          <FilePlus2 className="mx-auto mb-2.5 h-6 w-6 text-[#5F7398]" />
          <div className="big">No draft open yet</div>
          <p>
            {isStaff
              ? "Select any of the 11 legal document cards above and click Draft to generate an editable, filing-ready document."
              : "Select a self-help template above and click Draft to build a document grounded in your uploaded files."}
          </p>
        </div>
      )}

      {/* Case Packets & Evidence Binders */}
      <div className="lot-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="lot-mono text-[10.5px] uppercase tracking-[0.16em] text-[#5F7398]">
              Case Packets &amp; Evidence Binders
            </p>
            <p className="mt-1 text-[12.5px] text-[#93A6C7]">
              Download compiled bundles containing original exhibits, timeline, and verification audit.
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            disabled={packetBusy !== null}
            onClick={() => void handleExportPacket("binder")}
            className="lot-hover-card flex h-full flex-col items-start justify-between rounded-xl border border-[rgba(130,170,255,0.16)] bg-[#02050B]/60 p-4 text-left hover:border-[#C9A45C] disabled:opacity-50"
          >
            <div className="flex items-center gap-2">
              {packetBusy === "binder" ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#C9A45C]" />
              ) : (
                <Scale className="h-4 w-4 shrink-0 text-[#C9A45C]" />
              )}
              <span className="text-[13px] font-semibold text-white">
                Courtroom Binder (PDF)
              </span>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-[#93A6C7]">
              Hearing copy with tabbed original exhibits &amp; presenter notes.
            </p>
          </button>

          <button
            type="button"
            disabled={packetBusy !== null}
            onClick={() => void handleExportPacket("intake")}
            className="lot-hover-card flex h-full flex-col items-start justify-between rounded-xl border border-[rgba(130,170,255,0.16)] bg-[#02050B]/60 p-4 text-left hover:border-[#2BD9A0] disabled:opacity-50"
          >
            <div className="flex items-center gap-2">
              {packetBusy === "intake" ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#2BD9A0]" />
              ) : (
                <FolderCheck className="h-4 w-4 shrink-0 text-[#2BD9A0]" />
              )}
              <span className="text-[13px] font-semibold text-white">
                Intake Packet (PDF)
              </span>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-[#93A6C7]">
              Full case audit: conflicts, deadlines, facts &amp; file hashes.
            </p>
          </button>

          <button
            type="button"
            onClick={handleExportMarkdown}
            className="lot-hover-card flex h-full flex-col items-start justify-between rounded-xl border border-[rgba(130,170,255,0.16)] bg-[#02050B]/60 p-4 text-left hover:border-[#00A8FF]"
          >
            <div className="flex items-center gap-2">
              <Download className="h-4 w-4 shrink-0 text-[#00A8FF]" />
              <span className="text-[13px] font-semibold text-white">
                Case Brief (.md)
              </span>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-[#93A6C7]">
              Plain Markdown summary of facts, risks, and files.
            </p>
          </button>
        </div>
      </div>
    </div>
  );
}
