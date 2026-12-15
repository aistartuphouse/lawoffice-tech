"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FileUp,
  FolderUp,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { UserAccount } from "@/lib/domain/types";
import { uploadMatterFiles } from "@/lib/client/upload-files";

interface QueuedUploadItem {
  file: File;
  relativePath: string;
}

interface IntakeWizardProps {
  user: UserAccount;
  onBackToDashboard: () => void;
  onOpenAttorneyReview: (matterId: string) => void;
}

const IGNORED_FILES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

async function readEntryFiles(
  entry: FileSystemEntry,
  prefix = ""
): Promise<QueuedUploadItem[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    if (IGNORED_FILES.has(file.name.toLowerCase())) return [];
    const rel = prefix ? `${prefix}/${file.name}` : file.name;
    return [{ file, relativePath: rel }];
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const allEntries: FileSystemEntry[] = [];
    // readEntries may return batches of 100 on Chrome; loop until empty
    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (batch.length === 0) break;
      allEntries.push(...batch);
    }
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const nested = await Promise.all(
      allEntries.map((child) => readEntryFiles(child, nextPrefix))
    );
    return nested.flat();
  }

  return [];
}

export function IntakeWizard({
  user,
  onBackToDashboard,
  onOpenAttorneyReview,
}: IntakeWizardProps) {
  const [startMs] = useState(() => Date.now());
  const [queued, setQueued] = useState<QueuedUploadItem[]>([]);

  // Minimal case inputs
  const isProviderRole =
    user.role === "attorney" || user.role === "staff" || user.role === "admin";
  const defaultIntakeTarget = isProviderRole ? "client" : "self";
  const selfDefaultName = user.organization || user.fullName || "";
  const [intakeTarget, setIntakeTarget] = useState<"client" | "self">(
    defaultIntakeTarget
  );
  const [caseTitle, setCaseTitle] = useState("");
  const [opposingParty, setOpposingParty] = useState("");
  const [hasUrgentDeadline, setHasUrgentDeadline] = useState(false);
  const [hardDeadlineDate, setHardDeadlineDate] = useState("");
  const [hardDeadlineReason, setHardDeadlineReason] = useState("");
  const [showOptional, setShowOptional] = useState(false);
  const [clientName, setClientName] = useState(
    defaultIntakeTarget === "self" ? selfDefaultName : ""
  );
  const [clientEmail, setClientEmail] = useState(
    defaultIntakeTarget === "self" ? user.email : ""
  );
  const [jurisdiction, setJurisdiction] = useState("");
  const [claimedAmountDollars, setClaimedAmountDollars] = useState("");
  const [clientSummary, setClientSummary] = useState("");
  const [engagementAcknowledged, setEngagementAcknowledged] = useState(true);

  // Submission & completion state
  const [submitting, setSubmitting] = useState(false);
  const [progressLabel, setProgressLabel] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [canRetryTask, setCanRetryTask] = useState(false);
  const [createdMatterId, setCreatedMatterId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const clientNameInputRef = useRef<HTMLInputElement>(null);
  const clientEmailInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute("webkitdirectory", "");
      folderInputRef.current.setAttribute("directory", "");
    }
  }, []);

  function appendFiles(items: QueuedUploadItem[]) {
    if (items.length === 0) return;
    setQueued((prev) => {
      const existingKeys = new Set(
        prev.map((q) => `${q.relativePath}:${q.file.size}`)
      );
      const next = [...prev];
      for (const item of items) {
        if (IGNORED_FILES.has(item.file.name.toLowerCase())) continue;
        const key = `${item.relativePath}:${item.file.size}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          next.push(item);
        }
      }
      return next;
    });
  }

  function handleFileList(files: FileList | null) {
    if (!files) return;
    const items: QueuedUploadItem[] = Array.from(files).map((f) => ({
      file: f,
      relativePath:
        (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
        f.name,
    }));
    appendFiles(items);
  }

  async function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setErrorMsg(null);
    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const entries: FileSystemEntry[] = [];
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry?.();
        if (entry) entries.push(entry);
      }
      if (entries.length > 0) {
        const collected = (
          await Promise.all(entries.map((entry) => readEntryFiles(entry)))
        ).flat();
        appendFiles(collected);
        return;
      }
    }
    handleFileList(e.dataTransfer.files);
  }

  function handleIntakeTargetChange(nextTarget: "client" | "self") {
    setIntakeTarget(nextTarget);
    setErrorMsg(null);
    if (nextTarget === "client") {
      if (
        clientName.trim() === selfDefaultName.trim() ||
        clientName.trim() === user.fullName.trim()
      ) {
        setClientName("");
      }
      if (clientEmail.trim().toLowerCase() === user.email.trim().toLowerCase()) {
        setClientEmail("");
      }
    } else {
      if (!clientName.trim()) setClientName(selfDefaultName);
      if (!clientEmail.trim()) setClientEmail(user.email);
    }
  }

  async function runCreateAndUpload() {
    setErrorMsg(null);
    setCanRetryTask(false);

    if (queued.length === 0) {
      setErrorMsg("Please drop or select at least one file or folder to scan.");
      return;
    }

    const trimmedClientName = clientName.trim();
    const trimmedClientEmail = clientEmail.trim();
    if (!trimmedClientName) {
      setErrorMsg("Please enter the client or business name.");
      clientNameInputRef.current?.focus();
      return;
    }
    if (
      trimmedClientEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedClientEmail)
    ) {
      setErrorMsg("Please enter a valid client email address.");
      clientEmailInputRef.current?.focus();
      return;
    }

    if (!engagementAcknowledged) {
      setErrorMsg("Please acknowledge the intake & non-representation notice.");
      return;
    }

    setSubmitting(true);
    try {
      let targetMatterId = createdMatterId;
      if (!targetMatterId) {
        setProgressLabel("Creating isolated matter workspace & checking conflicts...");
        const effectiveClient = trimmedClientName;
        const inferredFolder = queued[0]?.relativePath.includes("/")
          ? queued[0].relativePath.split("/")[0]
          : "";
        const effectiveTitle =
          caseTitle.trim() ||
          (opposingParty.trim()
            ? `${effectiveClient} v. ${opposingParty.trim()}`
            : inferredFolder
            ? `${effectiveClient} — ${inferredFolder}`
            : `${effectiveClient} — Case Matter`);

        const createRes = await fetch("/api/matters", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            intakeFor: intakeTarget,
            title: effectiveTitle,
            clientName: effectiveClient,
            clientEmail: trimmedClientEmail || undefined,
            opposingParty: opposingParty.trim() || undefined,
            jurisdiction: jurisdiction.trim() || undefined,
            claimedAmountDollars: claimedAmountDollars.trim() || undefined,
            hardDeadlineDate:
              hasUrgentDeadline && hardDeadlineDate ? hardDeadlineDate : undefined,
            hardDeadlineReason:
              hasUrgentDeadline && hardDeadlineReason
                ? hardDeadlineReason
                : undefined,
            clientSummary: clientSummary.trim() || undefined,
            engagementAcknowledged,
            triageDurationMs: Date.now() - startMs,
          }),
        });
        const createData = await createRes.json().catch(() => ({}));
        if (!createRes.ok || !createData.matter?.id) {
          console.error(
            `[IntakeWizard] Create matter task failed (${createRes.status}):`,
            createData
          );
          setErrorMsg(
            createRes.status >= 400 &&
              createRes.status < 500 &&
              typeof createData.error === "string"
              ? createData.error
              : "Something went wrong while completing this task. Please try again."
          );
          setCanRetryTask(true);
          return;
        }
        targetMatterId = createData.matter.id as string;
        setCreatedMatterId(targetMatterId);
      }

      setProgressLabel(
        `Uploading ${queued.length} file(s) & archiving originals...`
      );

      const uploadRes = await uploadMatterFiles(
        targetMatterId,
        queued,
        (label) => setProgressLabel(label)
      );
      const uploadData = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok) {
        console.error(
          `[IntakeWizard] File upload task failed (${uploadRes.status}):`,
          uploadData
        );
        setErrorMsg(
          typeof uploadData.error === "string"
            ? uploadData.error
            : uploadRes.status === 413
            ? "Upload exceeded the server request size limit. Configure Google Cloud Storage (GCS_BUCKET_NAME) to upload files larger than 4 MB."
            : "Something went wrong while completing this task. Please try again."
        );
        setCanRetryTask(true);
        return;
      }

      // The AI scan continues in the background; the case page shows progress.
      setQueued([]);
      setCreatedMatterId(null);
      onOpenAttorneyReview(targetMatterId);
    } catch (err) {
      console.error("[IntakeWizard] Case intake task failed:", err);
      setErrorMsg("Something went wrong while completing this task. Please try again.");
      setCanRetryTask(true);
    } finally {
      setSubmitting(false);
      setProgressLabel("");
    }
  }

  async function handleCreateAndScan(e: React.FormEvent) {
    e.preventDefault();
    await runCreateAndUpload();
  }

  const totalBytes = queued.reduce((s, q) => s + q.file.size, 0);
  const folderCount = new Set(
    queued
      .filter((q) => q.relativePath.includes("/"))
      .map((q) => q.relativePath.split("/")[0])
  ).size;

  return (
    <div className="ja-fade-in mx-auto max-w-4xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-[#061329] px-5 py-4 shadow-lg">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="ja-btn mb-1.5 inline-flex items-center gap-1 rounded-md border border-sky-400/20 bg-[#02050B]/70 px-2.5 py-1 text-xs text-[#93A6C7] hover:border-[#00A8FF] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#00A8FF]" />
            Back to Dashboard
          </button>
          <h2 className="text-xl font-bold text-white">
            Start a New Case — Drop Your Files &amp; Folders
          </h2>
          <p className="text-xs text-[#93A6C7]">
            Drop whatever folders, contracts, emails, invoices, or photos you have. Messy folders are welcome—we&apos;ll sort through everything and prepare a clear summary for review.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-200"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            {errorMsg}
          </span>
          {canRetryTask && !submitting && (
            <button
              type="button"
              onClick={() => void runCreateAndUpload()}
              className="rounded-md border border-rose-300/40 bg-rose-900/60 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-800/75"
            >
              Retry Task
            </button>
          )}
        </div>
      )}

      <form
        onSubmit={handleCreateAndScan}
        className="space-y-5 rounded-xl border border-sky-400/20 bg-[#061329] p-6"
      >
        {/* Dropzone for both Files and Folders */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            setIsDragging(false);
            void handleDrop(e);
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-all duration-200 ${
            isDragging
              ? "scale-[1.01] border-[#00A8FF] bg-[#081C38]/75 shadow-lg shadow-[#087CFF]/20"
              : "border-sky-400/35 bg-[#02050B]/70 hover:border-[#00A8FF] hover:bg-[#081C38]/40"
          }`}
        >
          <UploadCloud className="h-11 w-11 text-[#00A8FF] transition-transform duration-200" />
          <p className="mt-3 text-base font-semibold text-white">
            Drag &amp; drop entire folders or individual files right here
          </p>
          <p className="ja-wrap mt-1 font-mono-code text-xs text-[#93A6C7]">
            Supports .pdf · .docx · .eml · .csv · .txt · .md · .png/.jpg (duplicates are merged automatically)
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-[#081C38] px-4 py-2 text-xs font-semibold text-white hover:border-[#00A8FF]"
            >
              <FileUp className="h-4 w-4 text-[#00A8FF]" />
              Select Files
            </button>
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="ja-btn inline-flex items-center gap-1.5 rounded-lg border border-[#00A8FF]/50 bg-[#087CFF]/15 px-4 py-2 text-xs font-semibold text-[#00A8FF] hover:bg-[#087CFF]/25"
            >
              <FolderUp className="h-4 w-4" />
              Select Folder
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={(e) => handleFileList(e.target.files)}
            className="hidden"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            onChange={(e) => handleFileList(e.target.files)}
            className="hidden"
          />
        </div>

        {/* Queued Files & Folder List */}
        {queued.length > 0 && (
          <div className="rounded-xl border border-sky-400/20 bg-[#081C38]/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono-code text-xs uppercase tracking-wider text-[#00A8FF]">
                Ready to Scan: {queued.length} file
                {queued.length === 1 ? "" : "s"}
                {folderCount > 0 ? ` across ${folderCount} folder(s)` : ""} ·{" "}
                {(totalBytes / 1024).toFixed(1)} KB
              </p>
              <button
                type="button"
                onClick={() => setQueued([])}
                className="text-xs text-[#93A6C7] hover:text-rose-300"
              >
                Clear All
              </button>
            </div>

            <ul className="mt-2.5 max-h-48 space-y-1.5 overflow-y-auto text-xs text-slate-200">
              {queued.map((item, idx) => (
                <li
                  key={`${item.relativePath}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded bg-[#02050B]/70 px-3 py-1.5"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <FileUp className="h-3.5 w-3.5 shrink-0 text-[#00A8FF]" />
                    <span className="ja-wrap font-mono-code text-[11px]">
                      {item.relativePath}
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono-code text-[11px] text-[#93A6C7]">
                      {(item.file.size / 1024).toFixed(1)} KB
                    </span>
                    <button
                      type="button"
                      title="Remove file"
                      onClick={() =>
                        setQueued((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-[#93A6C7] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Explicit Client Details */}
        <div className="space-y-3 rounded-xl border border-sky-400/20 bg-[#081C38]/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Client Details
              </h3>
              <p className="text-[11px] text-[#93A6C7]">
                Identify the client this case belongs to.
              </p>
            </div>
            <div
              role="group"
              aria-label="Who is this case for?"
              className="inline-flex rounded-lg border border-sky-400/20 bg-[#02050B] p-0.5 text-[11px]"
            >
              <button
                type="button"
                onClick={() => handleIntakeTargetChange("client")}
                className={`ja-btn rounded-md px-2.5 py-1 font-semibold ${
                  intakeTarget === "client"
                    ? "bg-[#087CFF] text-white"
                    : "text-[#93A6C7] hover:text-white"
                }`}
              >
                For a client
              </button>
              <button
                type="button"
                onClick={() => handleIntakeTargetChange("self")}
                className={`ja-btn rounded-md px-2.5 py-1 font-semibold ${
                  intakeTarget === "self"
                    ? "bg-[#087CFF] text-white"
                    : "text-[#93A6C7] hover:text-white"
                }`}
              >
                For myself / my org
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="intake-client-name"
                className="block text-xs font-medium text-[#93A6C7]"
              >
                Client / Business Name <span className="text-rose-400">*</span>
              </label>
              <input
                ref={clientNameInputRef}
                id="intake-client-name"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Cascadia Cloud Systems LLC or Jordan Rivera"
                className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="intake-client-email"
                className="block text-xs font-medium text-[#93A6C7]"
              >
                Client Email (Optional)
              </label>
              <input
                ref={clientEmailInputRef}
                id="intake-client-email"
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="e.g. client@company.com"
                className="mt-1 w-full rounded-lg border border-sky-400/25 bg-[#02050B] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
              />
            </div>
          </div>

          <p className="text-[11px] text-[#93A6C7]">
            {intakeTarget === "client"
              ? `Case title, AI analysis, and exported packets will identify the client entered above—not your account (${user.fullName}).`
              : `Pre-filled from your account (${user.fullName}). Switch to “For a client” if you are opening this case for someone else.`}
          </p>
        </div>

        {/* Minimal Essential Inputs */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#93A6C7]">
              Case Name (Optional — auto-named if blank)
            </label>
            <input
              value={caseTitle}
              onChange={(e) => setCaseTitle(e.target.value)}
              placeholder="e.g. Unpaid Vendor Invoices — Redwood Retail"
              className="mt-1 w-full rounded-lg border border-sky-400/20 bg-[#02050B] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#93A6C7]">
              Opposing Party (Optional — for instant conflict check)
            </label>
            <input
              value={opposingParty}
              onChange={(e) => setOpposingParty(e.target.value)}
              placeholder="e.g. Redwood Retail Group Inc."
              className="mt-1 w-full rounded-lg border border-sky-400/20 bg-[#02050B] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00A8FF] focus:outline-none"
            />
          </div>
        </div>

        {/* Urgent Deadline Toggle */}
        <div className="rounded-lg border border-amber-400/20 bg-amber-950/15 p-3.5">
          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-amber-200">
            <input
              type="checkbox"
              checked={hasUrgentDeadline}
              onChange={(e) => setHasUrgentDeadline(e.target.checked)}
              className="h-4 w-4 accent-amber-400"
            />
            <span>
              Flag an urgent court, summons, or cure deadline for immediate attorney escalation
            </span>
          </label>
          {hasUrgentDeadline && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] text-amber-200/80">
                  Deadline Date
                </label>
                <input
                  type="date"
                  value={hardDeadlineDate}
                  onChange={(e) => setHardDeadlineDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-amber-400/25 bg-[#02050B] px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-amber-200/80">
                  Reason (e.g. Served Summons, Cure Notice)
                </label>
                <input
                  value={hardDeadlineReason}
                  onChange={(e) => setHardDeadlineReason(e.target.value)}
                  placeholder="Describe deadline trigger"
                  className="mt-1 w-full rounded-lg border border-amber-400/25 bg-[#02050B] px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Optional Context */}
        <div>
          <button
            type="button"
            onClick={() => setShowOptional((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00A8FF] hover:underline"
          >
            {showOptional ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            {showOptional
              ? "Hide optional case context"
              : "Add optional context (jurisdiction, claimed amount, summary)"}
          </button>

          {showOptional && (
            <div className="mt-3 space-y-3 rounded-lg border border-sky-400/15 bg-[#02050B]/50 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] text-[#93A6C7]">
                    State / Jurisdiction
                  </label>
                  <input
                    value={jurisdiction}
                    onChange={(e) => setJurisdiction(e.target.value)}
                    placeholder="e.g. California"
                    className="mt-1 w-full rounded-lg border border-sky-400/20 bg-[#02050B] px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#93A6C7]">
                    Claimed Amount (USD)
                  </label>
                  <input
                    value={claimedAmountDollars}
                    onChange={(e) => setClaimedAmountDollars(e.target.value)}
                    placeholder="e.g. 38000"
                    className="mt-1 w-full rounded-lg border border-sky-400/20 bg-[#02050B] px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-[#93A6C7]">
                  Short Plain-Language Summary (optional — AI extracts facts from your files)
                </label>
                <textarea
                  rows={2}
                  value={clientSummary}
                  onChange={(e) => setClientSummary(e.target.value)}
                  placeholder="Optional background notes for the reviewing attorney..."
                  className="mt-1 w-full rounded-lg border border-sky-400/20 bg-[#02050B] px-3 py-1.5 text-xs text-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* Non-representation disclosure */}
        <label className="flex items-start gap-2.5 rounded-lg border border-sky-400/15 bg-[#081C38]/60 p-3 text-xs text-[#93A6C7]">
          <input
            type="checkbox"
            checked={engagementAcknowledged}
            onChange={(e) => setEngagementAcknowledged(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#087CFF]"
          />
          <span>
            {isProviderRole ? (
              <>
                I confirm I am authorized to upload and organize these client records for{" "}
                <strong className="text-white">
                  conflict screening and legal case analysis
                </strong>
                .
              </>
            ) : intakeTarget === "client" ? (
              <>
                I confirm I am authorized to submit these records on behalf of the named client, and that uploading records organizes them for evaluation and{" "}
                <strong className="text-white">
                  does not create an attorney-client relationship
                </strong>{" "}
                until a licensed attorney confirms engagement.
              </>
            ) : (
              <>
                I understand that uploading records organizes them for attorney evaluation and{" "}
                <strong className="text-white">
                  does not create an attorney-client relationship
                </strong>{" "}
                until a licensed attorney confirms engagement.
              </>
            )}
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="ja-btn rounded-lg px-3 py-1.5 text-xs text-[#93A6C7] hover:bg-[#081C38] hover:text-white"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={submitting || queued.length === 0}
            className="ja-btn inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-6 py-3 text-sm font-semibold text-white shadow-lg hover:opacity-95 disabled:opacity-45"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {progressLabel || "Creating Case..."}
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Scan Files & Build Attorney Brief
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
