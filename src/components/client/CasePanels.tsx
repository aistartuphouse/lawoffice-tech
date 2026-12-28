"use client";

import React, { useId, useMemo, useState } from "react";
import { ChevronDown, Download, FileText, FolderOpen, Pencil, Upload } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import {
  SUMMARY_INTRO,
  buildCaseSummary,
  buildKeyFacts,
  currentDocuments,
  describeDocument,
  documentFacts,
  documentKindLabel,
  explainStrength,
  openTasks,
} from "@/lib/client/case-story";
import { formatDay, type CaseAudience } from "@/lib/client/case-overview";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import { useFold } from "@/lib/client/use-fold";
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
  onAskSteve,
}: PanelProps & { onViewPdf: () => void; onAskSteve?: () => void }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const sections = buildCaseSummary(workspace, audience);
  const shown = open ? sections : sections.slice(0, 1);
  return (
    <section aria-labelledby="cw-summary" className="cw-section">
      <h2 id="cw-summary">Case Summary</h2>
      {audience === "client" && (
        <p className="cw-intro">
          {onAskSteve ? (
            <>
              {SUMMARY_INTRO.replace(/tell Steve\.$/, "")}
              <button type="button" onClick={onAskSteve} className="cw-inline">
                tell Steve
              </button>
              .
            </>
          ) : (
            SUMMARY_INTRO
          )}
        </p>
      )}
      <div id={bodyId} className="cw-summary">
        {shown.map((s) => (
          <div key={s.heading}>
            {open && <h3>{s.heading}</h3>}
            {s.lines.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
          </div>
        ))}
      </div>
      {sections.length > 1 && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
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

export function StrengthPanel({ workspace }: { workspace: MatterWorkspace }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const s = explainStrength(workspace);
  const round = 2 * Math.PI * 42;
  const part = (n: number) => (s ? (round * n) / s.total : 0);
  return (
    <section aria-labelledby="cw-strength" className="cw-section">
      <h2 id="cw-strength">Case Strength</h2>
      {!s ? (
        <p>
          There isn&apos;t enough information yet to show this. Upload your agreement, messages and
          payment records, and it will fill in by itself.
        </p>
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
              <circle
                cx="50"
                cy="50"
                r="42"
                className="full"
                strokeDasharray={`${part(s.supported)} ${round}`}
              />
              <text x="50" y="49">
                {s.supported}/{s.total}
              </text>
              <text x="50" y="64" className="small">
                backed
              </text>
            </svg>
            <div>
              <p className="cw-strength-label">{s.label}</p>
              <p>
                {s.supported} of {s.total} parts of this case are backed by documents
                {s.partial > 0 && `, and ${s.partial} ${s.partial === 1 ? "is" : "are"} partly backed`}.
                This counts evidence. It does not predict who will win.
              </p>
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
              {s.backed.length > 0 && (
                <>
                  <h3>Backed by documents</h3>
                  <ul>
                    {s.backed.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </>
              )}
              {s.needs.length > 0 && (
                <>
                  <h3>What would help next</h3>
                  <ul>
                    {s.needs.slice(0, 6).map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </>
              )}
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
  if (tasks.length === 0) return null;
  return (
    <section aria-labelledby="cw-todo" className="cw-section">
      <h2 id="cw-todo">
        To do <span className="cw-count">{tasks.length}</span>
      </h2>
      <ul ref={listRef as React.RefObject<HTMLUListElement>} id={listId} aria-labelledby="cw-todo" className="jr-list">
        {(full ? tasks : tasks.slice(0, FIRST_TASKS)).map((t) => {
          const overdue = t.past && t.date !== "";
          return (
            <li key={t.key}>
              <button
                type="button"
                onClick={() => onOpen(t.sourceId)}
                className={overdue ? "overdue" : t.tone}
              >
                <strong>
                  {t.date ? formatDay(t.date) : "Any time"}
                  {overdue && <em> Overdue</em>}
                </strong>
                <span>{t.title}</span>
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
      <h2 id="cw-facts">Key Facts</h2>
      {facts.length === 0 ? (
        <p>
          {workspace.analysisJob?.running
            ? "Facts will appear here as your documents are read."
            : "No facts yet. Upload a document to begin."}
        </p>
      ) : (
        <ol ref={listRef as React.RefObject<HTMLOListElement>} className="cw-facts">
          {shown.map((f) => (
            <li key={f.id}>
              {f.text}{" "}
              {f.anchor ? (
                <button
                  type="button"
                  onClick={() => onInspectAnchor(f.anchor!)}
                  aria-label={`Source ${f.number}: ${f.anchor.documentName}, page ${f.anchor.pageNumber}`}
                  title={`${f.anchor.documentName}, page ${f.anchor.pageNumber}`}
                  aria-pressed={
                    activeAnchor?.documentId === f.anchor.documentId &&
                    activeAnchor.pageNumber === f.anchor.pageNumber &&
                    activeAnchor.charStart === f.anchor.charStart
                  }
                  className="cw-note"
                >
                  [{f.number}]
                </button>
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
  onOpen,
  onInspectAnchor,
  onUpload,
  onReplace,
  onWorkspaceUpdated,
  onClose,
}: PanelProps & {
  delivered: DeliveredDocument[];
  readOnly?: boolean;
  uploading: boolean;
  onOpen: (docId: string) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onUpload: () => void;
  onReplace: (docId: string) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onClose: () => void;
}) {
  const files = currentDocuments(workspace);
  return (
    <Dialog
      title="File Index"
      subtitle="Every file on the case, and why it matters. Originals are always kept."
      wide
      onClose={onClose}
    >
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
      {delivered.length > 0 && (
        <>
          <h3 className="fi-group">From your legal team</h3>
          <ul className="fi-list">
            {delivered.map((d) => (
              <li key={d.id}>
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
          <FolderOpen className="at-state-icon" aria-hidden="true" />
          <p>No files on this case yet.</p>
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
              onOpen={onOpen}
              onInspectAnchor={onInspectAnchor}
              onReplace={onReplace}
              onWorkspaceUpdated={onWorkspaceUpdated}
            />
          ))}
        </ul>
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
  onOpen,
  onInspectAnchor,
  onReplace,
  onWorkspaceUpdated,
}: PanelProps & {
  doc: UploadedDocument;
  readOnly: boolean;
  uploading: boolean;
  onOpen: (docId: string) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onReplace: (docId: string) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    }
  }

  return (
    <li>
      <div className="fi-main">
        <button type="button" onClick={() => onOpen(doc.id)} className="fi-name">
          {doc.filename}
        </button>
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
                  {f.eventDate ? `, ${f.eventDate}` : ""})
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
      </div>
    </li>
  );
}
