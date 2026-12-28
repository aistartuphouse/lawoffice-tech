"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  FileUp,
  FolderUp,
  Loader2,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { LinkedClient, UserAccount } from "@/lib/domain/types";
import {
  ASSIGNABLE_ACCESS,
  type AdminUserProfile,
  type DirectoryUser,
} from "@/lib/admin/directory";
import { uploadMatterFiles } from "@/lib/client/upload-files";
import { IntakeClientPicker } from "./IntakeClientPicker";
import {
  IntakeParticipantPicker,
  type IntakeParticipant,
} from "./IntakeParticipantPicker";

interface QueuedUploadItem {
  file: File;
  relativePath: string;
}

interface IntakeWizardProps {
  user: UserAccount;
  /** The attorney's own clients. Left out for clients and admins. */
  clients?: LinkedClient[];
  initialClientId?: string;
  /** For administrators: the user whose page the case was started from. */
  initialParticipantId?: string;
  onBackToDashboard: () => void;
  onOpenAttorneyReview: (
    matterId: string,
    created: {
      clientName: string;
      linkedClient?: LinkedClient;
      participants: DirectoryUser[];
    }
  ) => void;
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
  clients,
  initialClientId,
  initialParticipantId,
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
  // Existing or new client. Until the attorney picks, an existing client is
  // suggested when there are any to choose from.
  const [clientChoice, setClientChoice] = useState<"existing" | "new" | null>(null);
  const [selectedClientId, setSelectedClientId] = useState(initialClientId);
  const [existingClientCaseName, setExistingClientCaseName] = useState<string>();
  const usesExistingClient =
    intakeTarget === "client" &&
    Boolean(clients?.length) &&
    (clientChoice ?? "existing") === "existing";
  const selectedClient = usesExistingClient
    ? clients?.find((c) => c.id === selectedClientId)
    : undefined;
  const knownClientForEmail =
    intakeTarget === "client" && !usesExistingClient && clientEmail.trim()
      ? clients?.find(
          (c) => c.email.toLowerCase() === clientEmail.trim().toLowerCase()
        )
      : undefined;
  // Administrators choose who the case is for from every account.
  const [participants, setParticipants] = useState<IntakeParticipant[]>([]);
  const [preselectFailed, setPreselectFailed] = useState(false);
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

  function addParticipant(added: DirectoryUser) {
    setParticipants((prev) =>
      prev.some((p) => p.user.id === added.id)
        ? prev
        : [...prev, { user: added, accessRole: ASSIGNABLE_ACCESS[added.role][0] }]
    );
    if (added.role === "client") {
      setClientName((prev) => (prev.trim() ? prev : added.fullName));
      setClientEmail((prev) => (prev.trim() ? prev : added.email));
    }
  }

  function changeParticipants(next: IntakeParticipant[]) {
    // Details filled in from a client's account leave with them.
    for (const { user: gone } of participants) {
      if (gone.role !== "client" || next.some((p) => p.user.id === gone.id)) continue;
      if (clientName === gone.fullName) setClientName("");
      if (clientEmail === gone.email) setClientEmail("");
    }
    setParticipants(next);
  }

  useEffect(() => {
    // The administrator owns the case already, so there is nobody to add.
    if (!initialParticipantId || initialParticipantId === user.id) return;
    const controller = new AbortController();
    fetch(`/api/admin/users/${encodeURIComponent(initialParticipantId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`status ${res.status}`);
        const data = (await res.json()) as { user: AdminUserProfile };
        if (!data.user.isActive) throw new Error("account is deactivated");
        addParticipant(data.user);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error("[IntakeWizard] Could not preselect the user:", err);
        setPreselectFailed(true);
      });
    return () => controller.abort();
  }, [initialParticipantId, user.id]);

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
      setErrorMsg("Add at least one file or folder first.");
      return;
    }

    if (usesExistingClient && !selectedClient) {
      setErrorMsg("Please choose the client this case belongs to.");
      document.getElementById("intake-client-search")?.focus();
      return;
    }
    const trimmedClientName = (
      selectedClient
        ? existingClientCaseName ?? selectedClient.fullName
        : clientName
    ).trim();
    const trimmedClientEmail = selectedClient?.email ?? clientEmail.trim();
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
      setErrorMsg("Please tick the box above the Create Case button to continue.");
      return;
    }

    setSubmitting(true);
    try {
      let targetMatterId = createdMatterId;
      if (!targetMatterId) {
        setProgressLabel("Creating the case…");
        const effectiveClient = trimmedClientName;

        const createRes = await fetch("/api/matters", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            intakeFor: intakeTarget,
            // Left blank, the case is named from its parties and renamed as they become clear.
            title: caseTitle.trim() || undefined,
            clientName: effectiveClient,
            clientEmail: trimmedClientEmail || undefined,
            clientUserId: selectedClient?.id,
            ...(participants.length > 0 && {
              participants: participants.map((p) => ({
                userId: p.user.id,
                accessRole: p.accessRole,
              })),
            }),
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
        queued.length === 1 ? "Uploading 1 file…" : `Uploading ${queued.length} files…`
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
            ? "Those files are too large to send at once. Your case is saved. Try fewer or smaller files."
            : "Something went wrong while completing this task. Please try again."
        );
        setCanRetryTask(true);
        return;
      }

      // The AI scan continues in the background; the case page shows progress.
      setQueued([]);
      setCreatedMatterId(null);
      onOpenAttorneyReview(targetMatterId, {
        clientName: trimmedClientName,
        linkedClient: selectedClient,
        participants: participants.map((p) => p.user),
      });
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

  return (
    <div className="in-page">
      <button type="button" onClick={onBackToDashboard} className="cp-link">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back
      </button>
      <h1 className="lot-view-title cp-page-title">Start a New Case</h1>

      {errorMsg && (
        <div role="alert" className="cp-notice bad">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <span>{errorMsg}</span>
          {canRetryTask && !submitting && (
            <button type="button" onClick={() => void runCreateAndUpload()}>
              Try again
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleCreateAndScan}>
        <section aria-labelledby="intake-files">
          <h2 id="intake-files">Files</h2>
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
            className={`in-drop${isDragging ? " over" : ""}`}
          >
            <UploadCloud aria-hidden="true" />
            <p>
              <strong>Drop files or whole folders here</strong>
              PDF, Word, email, spreadsheet, text or photo. They don&apos;t need to be in order.
            </p>
            <div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="lot-btn lot-btn-ghost at-btn"
              >
                <FileUp className="h-4 w-4" aria-hidden="true" />
                Choose files
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="lot-btn lot-btn-ghost at-btn"
              >
                <FolderUp className="h-4 w-4" aria-hidden="true" />
                Choose a folder
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              aria-label="Choose files"
              onChange={(e) => handleFileList(e.target.files)}
              className="hidden"
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              aria-label="Choose a folder"
              onChange={(e) => handleFileList(e.target.files)}
              className="hidden"
            />
          </div>

          {queued.length > 0 && (
            <>
              <p className="in-count">
                <strong>
                  {queued.length === 1 ? "1 file" : `${queued.length} files`} ready, {sizeLabel(totalBytes)}
                </strong>
                <button type="button" onClick={() => setQueued([])} className="cp-link">
                  Remove all
                </button>
              </p>
              <ul className="in-files">
                {queued.map((item, idx) => (
                  <li key={`${item.relativePath}-${idx}`}>
                    <span>{item.relativePath}</span>
                    <small>{sizeLabel(item.file.size)}</small>
                    <button
                      type="button"
                      aria-label={`Remove ${item.relativePath}`}
                      title="Remove file"
                      onClick={() => setQueued((prev) => prev.filter((_, i) => i !== idx))}
                      className="cp-icon-btn"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="intake-client">
          <div className="in-head">
            <h2 id="intake-client">Client</h2>
            <div role="group" aria-label="Who is this case for?" className="in-switch">
              <button
                type="button"
                aria-pressed={intakeTarget === "client"}
                onClick={() => handleIntakeTargetChange("client")}
              >
                {isProviderRole ? "A client" : "Someone else"}
              </button>
              <button
                type="button"
                aria-pressed={intakeTarget === "self"}
                onClick={() => handleIntakeTargetChange("self")}
              >
                Me or my company
              </button>
            </div>
          </div>

          {intakeTarget === "client" && clients && clients.length > 0 && (
            <IntakeClientPicker
              clients={clients}
              choice={usesExistingClient ? "existing" : "new"}
              selected={selectedClient}
              // The case already exists: its files must not go to someone else.
              locked={Boolean(createdMatterId)}
              onChoiceChange={(choice) => {
                setClientChoice(choice);
                setErrorMsg(null);
              }}
              onSelect={(client) => {
                setSelectedClientId(client?.id);
                setExistingClientCaseName(undefined);
                setErrorMsg(null);
              }}
            />
          )}

          <div hidden={usesExistingClient && !selectedClient} className="cp-field-grid">
            <div className="cp-field">
              <label htmlFor="intake-client-name">Client or business name</label>
              <input
                ref={clientNameInputRef}
                id="intake-client-name"
                value={
                  selectedClient
                    ? existingClientCaseName ?? selectedClient.fullName
                    : clientName
                }
                onChange={(e) =>
                  selectedClient
                    ? setExistingClientCaseName(e.target.value)
                    : setClientName(e.target.value)
                }
                className="lot-input"
              />
            </div>
            <div className="cp-field">
              <label htmlFor="intake-client-email">
                {selectedClient ? "Client email" : "Client email (optional)"}
              </label>
              <input
                ref={clientEmailInputRef}
                id="intake-client-email"
                type="email"
                value={selectedClient?.email ?? clientEmail}
                readOnly={Boolean(selectedClient)}
                onChange={(e) => setClientEmail(e.target.value)}
                className="lot-input"
              />
            </div>
          </div>

          {knownClientForEmail && !createdMatterId && (
            <p role="status" className="cp-notice warn">
              <span>{knownClientForEmail.fullName} already has this email and is in your client list.</span>
              <button
                type="button"
                onClick={() => {
                  setClientChoice("existing");
                  setSelectedClientId(knownClientForEmail.id);
                  setExistingClientCaseName(undefined);
                }}
              >
                Use this client
              </button>
            </p>
          )}
          {selectedClient && (
            <p>
              {selectedClient.fullName} will see this case as soon as it is created. Your private notes and
              strategy stay hidden from them.
            </p>
          )}
        </section>

        {user.role === "admin" && (
          <section aria-label="People on this case">
            {preselectFailed && (
              <p role="alert" className="cp-notice warn">
                <span>We couldn&apos;t add the user you started from. Search for them below.</span>
              </p>
            )}
            <IntakeParticipantPicker
              participants={participants}
              currentUserId={user.id}
              locked={Boolean(createdMatterId)}
              onAdd={addParticipant}
              onChange={changeParticipants}
            />
          </section>
        )}

        <section aria-labelledby="intake-case">
          <h2 id="intake-case">Case</h2>
          <div className="cp-field-grid">
            <div className="cp-field">
              <label htmlFor="intake-opposing">Other side (optional)</label>
              <input
                id="intake-opposing"
                value={opposingParty}
                onChange={(e) => setOpposingParty(e.target.value)}
                aria-describedby="intake-opposing-hint"
                className="lot-input"
              />
              <small id="intake-opposing-hint">Lets us check for conflicts of interest right away.</small>
            </div>
            <div className="cp-field">
              <label htmlFor="intake-title">Case name (optional)</label>
              <input
                id="intake-title"
                value={caseTitle}
                onChange={(e) => setCaseTitle(e.target.value)}
                aria-describedby="intake-title-hint"
                className="lot-input"
              />
              <small id="intake-title-hint">Leave it blank and we will name it for you.</small>
            </div>
          </div>

          <label className="in-check">
            <input
              type="checkbox"
              checked={hasUrgentDeadline}
              onChange={(e) => setHasUrgentDeadline(e.target.checked)}
            />
            <span>There is a court date, summons or other urgent deadline</span>
          </label>
          {hasUrgentDeadline && (
            <div className="cp-field-grid">
              <div className="cp-field">
                <label htmlFor="intake-deadline">Deadline</label>
                <input
                  id="intake-deadline"
                  type="date"
                  value={hardDeadlineDate}
                  onChange={(e) => setHardDeadlineDate(e.target.value)}
                  className="lot-input"
                />
              </div>
              <div className="cp-field">
                <label htmlFor="intake-deadline-reason">What is due?</label>
                <input
                  id="intake-deadline-reason"
                  value={hardDeadlineReason}
                  onChange={(e) => setHardDeadlineReason(e.target.value)}
                  placeholder="For example: answer to a summons"
                  className="lot-input"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            aria-expanded={showOptional}
            onClick={() => setShowOptional((v) => !v)}
            className="cp-link"
          >
            {showOptional ? "Hide more details" : "Add more details"}
            <ChevronDown className={`cp-chevron${showOptional ? " open" : ""}`} aria-hidden="true" />
          </button>
          {showOptional && (
            <div className="cp-field-grid">
              <div className="cp-field">
                <label htmlFor="intake-state">State</label>
                <input
                  id="intake-state"
                  value={jurisdiction}
                  onChange={(e) => setJurisdiction(e.target.value)}
                  className="lot-input"
                />
              </div>
              <div className="cp-field">
                <label htmlFor="intake-amount">Amount in dispute (US dollars)</label>
                <input
                  id="intake-amount"
                  inputMode="decimal"
                  value={claimedAmountDollars}
                  onChange={(e) => setClaimedAmountDollars(e.target.value)}
                  className="lot-input"
                />
              </div>
              <div className="cp-field">
                <label htmlFor="intake-summary">What happened, in a few sentences</label>
                <textarea
                  id="intake-summary"
                  rows={3}
                  value={clientSummary}
                  onChange={(e) => setClientSummary(e.target.value)}
                  className="lot-input"
                />
              </div>
            </div>
          )}
        </section>

        <label className="in-check">
          <input
            type="checkbox"
            checked={engagementAcknowledged}
            onChange={(e) => setEngagementAcknowledged(e.target.checked)}
          />
          <span>
            {isProviderRole ? (
              <>
                I confirm I am authorized to upload and organize these client records for{" "}
                <strong>conflict screening and legal case analysis</strong>.
              </>
            ) : intakeTarget === "client" ? (
              <>
                I confirm I am authorized to submit these records on behalf of the named client, and that
                uploading records organizes them for evaluation and{" "}
                <strong>does not create an attorney-client relationship</strong> until a licensed attorney
                confirms engagement.
              </>
            ) : (
              <>
                I understand that uploading records organizes them for attorney evaluation and{" "}
                <strong>does not create an attorney-client relationship</strong> until a licensed attorney
                confirms engagement.
              </>
            )}
          </span>
        </label>

        <div className="ad-dialog-actions">
          <button type="button" onClick={onBackToDashboard} className="lot-btn lot-btn-ghost at-btn">
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || queued.length === 0}
            className="lot-btn lot-btn-primary at-btn"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitting ? progressLabel || "Creating the case…" : "Create Case"}
          </button>
        </div>
      </form>
    </div>
  );
}

function sizeLabel(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
