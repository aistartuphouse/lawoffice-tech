"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Circle,
  Contrast,
  Download,
  FileText,
  Pencil,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { DrawnCheck, EmptyArt } from "@/components/ui/Brand";
import { Dialog } from "@/components/ui/Dialog";
import {
  buildCaseSummary,
  buildKeyFacts,
  currentDocuments,
  describeDocument,
  documentFacts,
  documentKindLabel,
  explainStrength,
  dueState,
  DUE_WORD,
  openTasks,
} from "@/lib/client/case-story";
import type { CaseAudience } from "@/lib/client/case-overview";
import { URGENCY_RULE } from "@/lib/domain/urgency";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import { useFold } from "@/lib/client/use-fold";
import { Citation } from "./Citation";
import { FileTypeIcon } from "./UploadTray";
import { describeEventDate } from "@/lib/evidence/dates";
import type { MatterWorkspace, SourceQuoteAnchor, UploadedDocument } from "@/lib/domain/types";

interface PanelProps {
  workspace: MatterWorkspace;
  audience: CaseAudience;
}

/* ---------- Summary ---------- */

export function SummaryPanel({
  workspace,
  audience,
  onViewPdf,
}: PanelProps & { onViewPdf: () => void }) {
  const { listRef, buttonRef, open, full, toggle } = useFold(1);
  const bodyId = useId();
  const sections = buildCaseSummary(workspace, audience);
  const shown = full ? sections : sections.slice(0, 1);
  return (
    <section aria-labelledby="cw-summary" className="cw-section">
      <h2 id="cw-summary">Case Summary</h2>
      <div ref={listRef as React.RefObject<HTMLDivElement>} id={bodyId} className="cw-summary">
        {shown.map((s, at) => (
          <div key={s.heading}>
            {(open || at > 0) && <h3>{s.heading}</h3>}
            {s.lines.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
          </div>
        ))}
      </div>
      {sections.length > 1 && (
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
          className="cp-link"
        >
          {open ? "Show less" : "Read the full summary"}
          <ChevronDown className={`cp-chevron${open ? " open" : ""}`} aria-hidden="true" />
        </button>
      )}
      <div className="cw-actions">
        <button type="button" onClick={onViewPdf} className="lot-btn lot-btn-ghost at-btn">
          <FileText className="h-4 w-4" aria-hidden="true" />
          View Case Summary PDF
        </button>
        <a
          href={`/api/matters/${workspace.matter.id}/summary`}
          download
          className="lot-btn lot-btn-ghost at-btn"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Download Case Summary
        </a>
      </div>
    </section>
  );
}

/* ---------- Strength ---------- */

const PART: Record<"backed" | "partly" | "open", { label: string; icon: LucideIcon }> = {
  backed: { label: "Backed", icon: Circle },
  partly: { label: "Partly backed", icon: Contrast },
  open: { label: "Not backed yet", icon: Circle },
};

export function StrengthPanel({ workspace }: { workspace: MatterWorkspace }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const s = explainStrength(workspace);
  /** What it was when the case was opened, so a change can be put into words. */
  const first = useRef(s?.supported);
  const was = first.current;
  if (was === undefined && s) first.current = s.supported;
  const counts = s && { backed: s.supported, partly: s.partial, open: s.missing };
  const round = 2 * Math.PI * 42;
  const part = (n: number) => (s ? (round * n) / s.total : 0);
  return (
    <section aria-labelledby="cw-strength" className="cw-section">
      <h2 id="cw-strength">Case Strength</h2>
      {!s ? (
        <>
          <p>
            {workspace.analysisJob?.running
              ? "Your files are being read. This fills in by itself when that is done."
              : "Nothing has been counted yet. Upload your agreement, messages and payment records, and this fills in by itself."}
          </p>
          <ul className="cw-legend">
            {(["backed", "partly", "open"] as const).map((k) => {
              const { label, icon: Icon } = PART[k];
              return (
                <li key={k} className={k}>
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                  <b>0</b>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <div className="cw-strength">
            <svg viewBox="0 0 100 100" role="img" aria-label={`${s.supported} of ${s.total} parts backed by documents, ${s.partial} partly backed`}>
              <circle cx="50" cy="50" r="42" className="track" />
              <circle
                cx="50"
                cy="50"
                r="42"
                className="partial"
                strokeDasharray={`${part(s.supported + s.partial)} ${round}`}
              />
              {/* Its round ends would still draw a dot at zero. */}
              {s.supported > 0 && (
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  className="full"
                  strokeDasharray={`${part(s.supported)} ${round}`}
                />
              )}
              <text x="50" y="49">
                {s.supported}/{s.total}
              </text>
              <text x="50" y="64" className="small">
                backed
              </text>
            </svg>
            <div>
              <p className="cw-strength-label">{s.label}</p>
              <ul className="cw-legend">
                {(["backed", "partly", "open"] as const).map((k) => {
                  const { label, icon: Icon } = PART[k];
                  return (
                    <li key={k} className={k}>
                      <Icon aria-hidden="true" />
                      <span>{label}</span>
                      <b>{counts![k]}</b>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="cw-strength-note">
              {was !== undefined && was !== s.supported && (
                <p role="status" className="cw-strength-change">
                  {s.supported > was ? "Up" : "Down"} from {was} to {s.supported} backed since you opened
                  this page.
                </p>
              )}
              <button
                type="button"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen((v) => !v)}
                className="cp-link"
              >
                {open ? "Hide details" : "See what counts and what would help"}
                <ChevronDown className={`cp-chevron${open ? " open" : ""}`} aria-hidden="true" />
              </button>
            </div>
          </div>
          {open && (
            <div id={bodyId} className="cw-strength-more">
              <ul className="cw-parts">
                {s.parts.map((p, i) => {
                  const { label, icon: Icon } = PART[p.status];
                  return (
                    <li key={i} className={p.status}>
                      <Icon aria-hidden="true" />
                      <div>
                        <h3>{p.name}</h3>
                        <small>{label}</small>
                        {p.needs.length > 0 && (
                          <>
                            <p>What would help:</p>
                            <ul>
                              {p.needs.slice(0, 3).map((n, j) => (
                                <li key={j}>{n}</li>
                              ))}
                            </ul>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ---------- To do ---------- */

const FIRST_TASKS = 3;

export function TodoPanel({
  workspace,
  audience,
  userId,
  onOpen,
}: PanelProps & { userId: string; onOpen: (refId: string) => void }) {
  const { listRef, buttonRef, open, full, toggle } = useFold(FIRST_TASKS);
  const listId = useId();
  const tasks = useMemo(
    () => openTasks(workspace, { audience, userId }),
    [workspace, audience, userId]
  );
  const heading = audience === "client" ? "Your tasks" : "To do";
  if (tasks.length === 0) {
    // Before the files are read there may be nothing here yet, which isn't the same as done.
    if (audience !== "client" || workspace.analysisJob?.running || workspace.documents.length === 0) return null;
    return (
      <section aria-labelledby="cw-todo" className="cw-section cw-clear">
        <DrawnCheck size={34} />
        <div>
          <h2 id="cw-todo">You&apos;re all caught up.</h2>
          <p>Nothing on this case is waiting for you. New requests will appear here.</p>
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby="cw-todo" className="cw-section">
      <h2 id="cw-todo">
        {heading}{" "}
        <span key={tasks.length} className="cw-count">
          {tasks.length}
        </span>
      </h2>
      <ul ref={listRef as React.RefObject<HTMLUListElement>} id={listId} aria-labelledby="cw-todo" className="jr-list cw-todo">
        {(full ? tasks : tasks.slice(0, FIRST_TASKS)).map((t) => {
          const state = dueState(t);
          return (
            <li key={t.key}>
              <button
                type="button"
                onClick={() => onOpen(t.sourceId)}
                className={state === "late" ? "overdue" : t.tone}
                title={t.standing ? `${URGENCY_RULE} ${t.source ?? ""}` : undefined}
              >
                <span>
                  {t.title}
                  {t.progress && <small>{t.progress}</small>}
                </span>
                {(t.date || state) && (
                  <strong>
                    {t.when}
                    {state && <em> {DUE_WORD[state]}</em>}
                  </strong>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {tasks.length > FIRST_TASKS && (
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={toggle}
          className="cp-link"
        >
          {open ? "Show fewer" : `Show all ${tasks.length}`}
          <ChevronDown className={`cp-chevron${open ? " open" : ""}`} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

/* ---------- Key facts ---------- */

const FIRST_FACTS = 3;

export function KeyFactsPanel({
  workspace,
  audience,
  activeAnchor,
  onInspectAnchor,
}: PanelProps & {
  activeAnchor: SourceQuoteAnchor | null;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
}) {
  const { listRef, buttonRef, open, full, toggle } = useFold(FIRST_FACTS);
  const facts = buildKeyFacts(workspace, audience);
  const shown = full ? facts : facts.slice(0, FIRST_FACTS);
  return (
    <section aria-labelledby="cw-facts" className="cw-section">
      <div className="cw-beside">
        <h2 id="cw-facts">Key Facts</h2>
        {facts.length > 0 && (
          <p>
            {audience === "client"
              ? "Select a number to see its source. Tell Steve if a fact is wrong."
              : "Select a number to see its source. Correct facts under Evidence."}
          </p>
        )}
      </div>
      {facts.length === 0 ? (
        <p>
          {workspace.analysisJob?.running
            ? "Facts will appear here as your documents are read."
            : "Facts will appear here once a document has been uploaded and read."}
        </p>
      ) : (
        <ol ref={listRef as React.RefObject<HTMLOListElement>} className="cw-facts">
          {shown.map((f) => (
            <li key={f.id}>
              {f.text}{" "}
              {f.anchor ? (
                <Citation
                  number={f.number}
                  anchor={f.anchor}
                  pressed={
                    activeAnchor?.documentId === f.anchor.documentId &&
                    activeAnchor.pageNumber === f.anchor.pageNumber &&
                    activeAnchor.charStart === f.anchor.charStart
                  }
                  onOpen={() => onInspectAnchor(f.anchor!)}
                />
              ) : (
                f.basis && <small className={f.confirmed ? "good" : undefined}>{f.basis}</small>
              )}
            </li>
          ))}
        </ol>
      )}
      {facts.length > FIRST_FACTS && (
        <button ref={buttonRef} type="button" aria-expanded={open} onClick={toggle} className="cp-link">
          {open ? "Show fewer facts" : `Show all ${facts.length} facts`}
          <ChevronDown className={`cp-chevron${open ? " open" : ""}`} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

/* ---------- File index ---------- */

export interface DeliveredDocument {
  id: string;
  title: string;
  approvedAt?: string;
}

export function FileIndexDialog({
  workspace,
  audience,
  delivered,
  readOnly = false,
  uploading,
  justAdded = [],
  onOpen,
  onInspectAnchor,
  onUpload,
  onReplace,
  onWorkspaceUpdated,
  onClose,
  userId,
}: PanelProps & {
  delivered: DeliveredDocument[];
  userId: string;
  readOnly?: boolean;
  uploading: boolean;
  /** Files from the upload that just finished. */
  justAdded?: string[];
  onOpen: (docId: string) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onUpload: () => void;
  onReplace: (docId: string) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onClose: () => void;
}) {
  const files = currentDocuments(workspace);
  const [removed, setRemoved] = useState<{ id: string; filename: string } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function restore(file: { id: string; filename: string }) {
    setRestoring(true);
    setError(null);
    const result = await sendCaseChange(
      `/api/matters/${workspace.matter.id}/documents/${file.id}`,
      "PATCH",
      { restore: true },
      "The file wasn't put back. Please try again."
    );
    setRestoring(false);
    if (!result.workspace) return setError(result.error ?? "The file wasn't put back. Please try again.");
    onWorkspaceUpdated(result.workspace);
    setRemoved(null);
  }

  return (
    <Dialog
      title="File Index"
      subtitle="Every file on the case, and why it matters. Originals are always kept."
      wide
      onClose={onClose}
    >
      {!readOnly && (
        <p className="cw-hint">
          {audience === "client"
            ? "You can upload a file, replace it with a newer version, describe it, or delete one you uploaded. Steve can help with each of these."
            : "Upload, replace, describe or delete a file here, or ask Steve. Deleted files can be put back."}
        </p>
      )}
      {!readOnly && (
        <button
          type="button"
          disabled={uploading}
          onClick={onUpload}
          className="lot-btn lot-btn-primary at-btn"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          {uploading ? "Uploading…" : "Upload Document"}
        </button>
      )}
      {removed && (
        <p role="status" className="cp-notice">
          <span>Deleted {removed.filename}.</span>
          <button type="button" disabled={restoring} onClick={() => void restore(removed)}>
            {restoring ? "Putting it back…" : "Undo"}
          </button>
        </p>
      )}
      {error && <p role="alert" className="ad-inline-error">{error}</p>}
      {delivered.length > 0 && (
        <>
          <h3 className="fi-group">From your legal team</h3>
          <ul className="fi-list">
            {delivered.map((d) => (
              <li key={d.id}>
                <FileTypeIcon name=".pdf" />
                <div className="fi-main">
                  <button type="button" onClick={() => onOpen(d.id)} className="fi-name">
                    {d.title}
                  </button>
                  <p>
                    {d.approvedAt
                      ? `Approved ${new Date(d.approvedAt).toLocaleDateString("en-US", { dateStyle: "medium" })}`
                      : "Prepared for your case"}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <h3 className="fi-group">Case files</h3>
        </>
      )}
      {files.length === 0 ? (
        <div className="at-state">
          <EmptyArt name="documents" />
          <p>
            <strong>{audience === "client" ? "Your case documents will appear here." : "Case documents will appear here."}</strong>
          </p>
          <p>Contracts, emails, invoices, notices and photos all help.</p>
        </div>
      ) : (
        <ul className="fi-list">
          {files.map((d) => (
            <FileRow
              key={d.id}
              doc={d}
              workspace={workspace}
              audience={audience}
              readOnly={readOnly}
              uploading={uploading}
              added={justAdded.includes(d.id)}
              onOpen={onOpen}
              onInspectAnchor={onInspectAnchor}
              onReplace={onReplace}
              onWorkspaceUpdated={onWorkspaceUpdated}
              userId={userId}
              onRemoved={(file, ws) => {
                setRemoved(file);
                onWorkspaceUpdated(ws);
              }}
            />
          ))}
        </ul>
      )}
      {!readOnly && (workspace.removedFiles?.length ?? 0) > 0 && (
        <details className="fi-removed">
          <summary>
            {workspace.removedFiles!.length === 1 ? "1 deleted file" : `${workspace.removedFiles!.length} deleted files`}
          </summary>
          <ul>
            {workspace.removedFiles!.map((f) => (
              <li key={f.id}>
                {f.filename}{" "}
                <button type="button" disabled={restoring} onClick={() => void restore(f)} className="cp-link">
                  Put it back
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Dialog>
  );
}

function FileRow({
  doc,
  workspace,
  audience,
  readOnly,
  uploading,
  added,
  onOpen,
  onInspectAnchor,
  onReplace,
  onWorkspaceUpdated,
  userId,
  onRemoved,
}: PanelProps & {
  doc: UploadedDocument;
  userId: string;
  onRemoved: (doc: UploadedDocument, ws: MatterWorkspace) => void;
  readOnly: boolean;
  uploading: boolean;
  added: boolean;
  onOpen: (docId: string) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onReplace: (docId: string) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const mayDelete = !readOnly && (audience === "counsel" || doc.uploadedByUserId === userId);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [saved]);
  const facts = documentFacts(workspace, doc.id, audience);
  const about = describeDocument(workspace, doc, audience);
  const earlier: UploadedDocument[] = [];
  for (
    let d = workspace.documents.find((x) => x.id === doc.replacesDocumentId);
    d && !earlier.includes(d);
    d = workspace.documents.find((x) => x.id === d!.replacesDocumentId)
  ) {
    earlier.push(d);
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const result = await sendCaseChange(
      `/api/matters/${workspace.matter.id}/documents/${doc.id}`,
      "DELETE",
      { confirm: true },
      "The file wasn't deleted. Please try again."
    );
    setBusy(false);
    if (result.workspace) onRemoved(doc, result.workspace);
    else setError(result.error ?? "The file wasn't deleted. Please try again.");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const result = await sendCaseChange(
      `/api/matters/${workspace.matter.id}/documents/${doc.id}`,
      "PATCH",
      { description: text },
      "The description wasn't saved. Please try again."
    );
    setBusy(false);
    if (result.error) setError(result.error);
    else {
      if (result.workspace) onWorkspaceUpdated(result.workspace);
      setEditing(false);
      setSaved(true);
    }
  }

  return (
    <li className={added ? "added" : undefined}>
      <FileTypeIcon name={doc.filename} />
      <div className="fi-main">
        <button type="button" onClick={() => onOpen(doc.id)} className="fi-name">
          {doc.filename}
        </button>
        {added && <span className="fi-new">Just added</span>}
        <p className="fi-meta">
          {documentKindLabel(doc)}, uploaded{" "}
          {new Date(doc.uploadedAt).toLocaleDateString("en-US", { dateStyle: "medium" })}
        </p>
        {editing ? (
          <form onSubmit={save} className="fi-edit">
            <textarea
              autoFocus
              rows={3}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label={`Why ${doc.filename} matters`}
              className="lot-input"
            />
            {error && (
              <p role="alert" className="ad-inline-error">
                {error}
              </p>
            )}
            <div>
              <button type="submit" disabled={busy} className="lot-btn lot-btn-sm lot-btn-primary">
                {busy ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(false)}
                className="lot-btn lot-btn-sm lot-btn-ghost"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <p>{about}</p>
        )}
        {deleting && (
          <div role="alertdialog" aria-label={`Delete ${doc.filename}?`} className="fi-confirm">
            <p>
              Delete this file from the case?
              {facts.length > 0 && ` ${facts.length === 1 ? "1 fact rests" : `${facts.length} facts rest`} on it and will lose the source.`}{" "}
              The legal team can put it back.
            </p>
            {error && <p role="alert" className="ad-inline-error">{error}</p>}
            <div>
              <button type="button" autoFocus disabled={busy} onClick={() => void remove()} className="lot-btn lot-btn-sm lot-btn-primary">
                {busy ? "Deleting…" : "Delete file"}
              </button>
              <button type="button" disabled={busy} onClick={() => setDeleting(false)} className="lot-btn lot-btn-sm lot-btn-ghost">
                Keep it
              </button>
            </div>
          </div>
        )}
        {saved && (
          <p role="status" className="fi-saved">
            <DrawnCheck size={18} />
            Saved
          </p>
        )}
        {facts.length > 0 && (
          <details>
            <summary>
              {facts.length === 1 ? "1 fact" : `${facts.length} facts`} from this file
            </summary>
            <ul>
              {facts.map((f) => (
                <li key={f.id}>
                  <button type="button" onClick={() => onInspectAnchor(f.anchor!)} className="cw-inline">
                    {f.title}
                  </button>{" "}
                  (page {f.anchor!.pageNumber}
                  {f.eventDate ? `, ${describeEventDate(f.eventDate, f.dateText)}` : ""})
                </li>
              ))}
            </ul>
          </details>
        )}
        {earlier.length > 0 && (
          <details>
            <summary>{earlier.length === 1 ? "1 earlier version" : `${earlier.length} earlier versions`}</summary>
            <ul>
              {earlier.map((d) => (
                <li key={d.id}>
                  <a href={`/api/matters/${d.matterId}/documents/${d.id}?version=original`} download={d.filename}>
                    {d.filename}
                  </a>{" "}
                  ({new Date(d.uploadedAt).toLocaleDateString("en-US", { dateStyle: "medium" })})
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div className="fi-actions">
        <button type="button" onClick={() => onOpen(doc.id)} className="lot-btn lot-btn-sm lot-btn-ghost">
          Open
        </button>
        {!readOnly && !editing && (
          <button
            type="button"
            onClick={() => {
              setText(about);
              setEditing(true);
            }}
            className="cp-link"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Edit description
          </button>
        )}
        {!readOnly && (
          <button type="button" disabled={uploading} onClick={() => onReplace(doc.id)} className="cp-link">
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload new version
          </button>
        )}
        {mayDelete && !deleting && (
          <button type="button" onClick={() => setDeleting(true)} className="cp-link">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete
          </button>
        )}
      </div>
    </li>
  );
}
