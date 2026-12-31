"use client";

import React, { useState } from "react";
import { Download, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type {
  LegalDraft,
  LegalDraftMetadata,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserRole,
} from "@/lib/domain/types";
import { draftStanding } from "@/lib/drafting/review-steps";
import { DraftReviewPanel } from "./DraftReviewPanel";

const HEADER_FIELDS: Array<[keyof LegalDraftMetadata, string]> = [
  ["courtName", "Court"],
  ["caseNumber", "Docket number"],
  ["captionPlaintiff", "Plaintiff"],
  ["captionDefendant", "Defendant"],
  ["recipientName", "Recipient"],
  ["recipientAddress", "Recipient address"],
  ["authorName", "Author"],
  ["authorTitle", "Author title"],
  ["firmOrOrg", "Firm"],
  ["documentDate", "Date"],
];

/** Which header lines each kind of document really prints. */
const SHOWN: Record<LegalDraft["formatStyle"], Array<keyof LegalDraftMetadata>> = {
  court_filing: ["courtName", "caseNumber", "captionPlaintiff", "captionDefendant", "authorName", "authorTitle", "firmOrOrg"],
  memo_header: ["recipientName", "authorName", "firmOrOrg", "documentDate"],
  letterhead: ["recipientName", "recipientAddress", "authorName", "authorTitle", "firmOrOrg", "documentDate"],
  instrument: ["authorName", "firmOrOrg", "documentDate"],
};

/** A prepared document: read it, check its sources, correct it, take it through review, export it. */
export function DraftDocument({
  draft,
  workspace,
  userRole,
  currentUserId,
  onInspectAnchor,
  onWorkspaceUpdated,
}: {
  draft: LegalDraft;
  workspace: MatterWorkspace;
  userRole: UserRole;
  currentUserId: string;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}) {
  /** A section id, or "header". */
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [heading, setHeading] = useState("");
  const [title, setTitle] = useState(draft.title);
  const [meta, setMeta] = useState<LegalDraftMetadata>(draft.metadata);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const url = `/api/matters/${workspace.matter.id}/drafts/${draft.id}`;
  const approved = draft.status === "ready_for_submission";
  const filed = Boolean(draft.review?.filed);
  const standing = draftStanding(draft);
  const isMemo = draft.taskType === "attorney_case_memo";

  async function change(body: Record<string, unknown>, key: string, failure: string) {
    setBusy(key);
    setError(null);
    const result = await sendCaseChange(url, "PATCH", { version: draft.version ?? 1, ...body }, failure);
    setBusy(null);
    if (result.workspace) {
      onWorkspaceUpdated(result.workspace);
      setEditing(null);
      setConfirming(false);
    } else setError(result.error ?? failure);
  }

  async function remove() {
    setBusy("delete");
    const result = await sendCaseChange(url, "DELETE", undefined, "The document wasn't deleted. Please try again.");
    setBusy(null);
    if (result.workspace) onWorkspaceUpdated(result.workspace);
    else setError(result.error!);
  }

  const withFootnotes = (body: string) =>
    body.split(/(\[\d{1,3}\])/g).map((part, i) => {
      const n = /^\[(\d+)\]$/.exec(part)?.[1];
      const anchor = n ? draft.citations[Number(n) - 1] : undefined;
      return anchor ? (
        <button
          key={i}
          type="button"
          onClick={() => onInspectAnchor(anchor)}
          title={`${anchor.documentName}, page ${anchor.pageNumber}`}
          aria-label={`Source ${n}: ${anchor.documentName}, page ${anchor.pageNumber}`}
          className="cw-note"
        >
          {part}
        </button>
      ) : (
        part
      );
    });

  return (
    <article className="dd" aria-label={draft.title}>
      <div className="dd-bar">
        <span className={`cp-status ${standing.tone}`}>
          <i aria-hidden="true" />
          {standing.label}
        </span>
        {!isMemo && (
          <label className="cp-check">
            <input
              type="checkbox"
              checked={draft.visibility === "shared"}
              disabled={busy !== null}
              onChange={(e) =>
                void change(
                  { visibility: e.target.checked ? "shared" : "attorney_only" },
                  "share",
                  "That wasn't changed. Please try again."
                )
              }
            />
            {approved ? "Client can read this" : "Give to the client once approved"}
          </label>
        )}
        <div className="dd-tools">
          {(["pdf", "docx", "txt"] as const).map((format) => (
            <a key={format} href={`${url}/export?format=${format}`} download className="cp-link">
              <Download className="h-4 w-4" aria-hidden="true" />
              {{ pdf: "PDF", docx: "Word", txt: "Text" }[format]}
            </a>
          ))}
          {!filed && (
            <button type="button" onClick={() => setConfirming(true)} className="cp-link">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete
            </button>
          )}
        </div>
      </div>

      <DraftReviewPanel
        key={draft.version}
        draft={draft}
        workspace={workspace}
        userRole={userRole}
        currentUserId={currentUserId}
        onInspectAnchor={onInspectAnchor}
        onWorkspaceUpdated={onWorkspaceUpdated}
      />

      {confirming && (
        <div role="alertdialog" aria-label="Please confirm" className="cp-notice warn">
          <span>Delete this document? This can&apos;t be undone.</span>
          <button type="button" disabled={busy !== null} onClick={() => void remove()}>
            Delete
          </button>
          <button type="button" disabled={busy !== null} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}

      <div className="dd-paper">
        {!approved && <p className="dd-mark">Draft for attorney review</p>}
        {draft.providerUsed === "deterministic" && !filed && (
          <p className="cp-quiet dd-warn">
            AI wasn&apos;t available when this was written, so it follows a standard template. Check every section closely.
          </p>
        )}
        {(approved || draft.review?.verified) && !filed && (
          <p className="cp-quiet dd-warn">Any change makes a new version that has to be verified and approved again.</p>
        )}
        {editing === "header" ? (
          <form
            className="sh-form"
            onSubmit={(e) => {
              e.preventDefault();
              void change({ title, metadata: meta }, "header", "Your changes weren't saved. Please try again.");
            }}
          >
            <label>
              Title
              <input required maxLength={240} value={title} onChange={(e) => setTitle(e.target.value)} className="lot-input" />
            </label>
            <div className="sh-form-row">
              {HEADER_FIELDS.filter(([key]) => SHOWN[draft.formatStyle].includes(key)).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    maxLength={300}
                    value={meta[key] ?? ""}
                    onChange={(e) => setMeta((m) => ({ ...m, [key]: e.target.value }))}
                    className="lot-input"
                  />
                </label>
              ))}
            </div>
            <EditButtons busy={busy !== null} onCancel={() => setEditing(null)} />
          </form>
        ) : (
          <header>
            {draft.formatStyle === "court_filing" && (
              <p className="dd-caption">
                {[
                  draft.metadata.courtName,
                  draft.metadata.captionPlaintiff &&
                    draft.metadata.captionDefendant &&
                    `${draft.metadata.captionPlaintiff} v. ${draft.metadata.captionDefendant}`,
                  draft.metadata.caseNumber,
                ]
                  .filter(Boolean)
                  .map((line) => (
                    <span key={String(line)}>{line}</span>
                  ))}
              </p>
            )}
            <h2>{draft.title}</h2>
            {!filed && (
              <button
                type="button"
                onClick={() => {
                  setTitle(draft.title);
                  setMeta(draft.metadata);
                  setEditing("header");
                }}
                className="cp-link"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit heading
              </button>
            )}
          </header>
        )}

        {draft.sections.map((s) => (
          <section key={s.id}>
            {editing === s.id ? (
              <form
                className="sh-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void change(
                    {
                      sections: draft.sections.map((x) =>
                        x.id === s.id ? { ...x, heading, body: text } : x
                      ),
                    },
                    s.id,
                    "Your changes weren't saved. Please try again."
                  );
                }}
              >
                <label>
                  Heading
                  <input required maxLength={240} value={heading} onChange={(e) => setHeading(e.target.value)} className="lot-input" />
                </label>
                <label>
                  Text
                  <textarea
                    rows={Math.min(24, Math.max(6, Math.ceil(text.length / 90)))}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="lot-input"
                  />
                </label>
                <small>Keep the numbers in brackets, such as [1]. They link to the sources.</small>
                <EditButtons busy={busy !== null} onCancel={() => setEditing(null)} />
              </form>
            ) : (
              <>
                <h3>{s.heading}</h3>
                {s.body.split(/\n+/).map((p, i) => (
                  <p key={i}>{withFootnotes(p)}</p>
                ))}
                {!filed && <div className="dd-section-tools">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      setHeading(s.heading);
                      setText(s.body);
                      setEditing(s.id);
                    }}
                    className="cp-link"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void change(
                        { regenerateSectionId: s.id },
                        `again-${s.id}`,
                        "The section wasn't rewritten. Please try again."
                      )
                    }
                    className="cp-link"
                  >
                    <RefreshCw
                      className={`h-4 w-4${busy === `again-${s.id}` ? " animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    {busy === `again-${s.id}` ? "Rewriting…" : "Rewrite from the record"}
                  </button>
                </div>}
              </>
            )}
          </section>
        ))}

        {draft.citations.length > 0 && (
          <footer>
            <h3>Sources</h3>
            <ol>
              {draft.citations.map((c, i) => (
                <li key={i}>
                  <button type="button" onClick={() => onInspectAnchor(c)}>
                    {c.documentName}, page {c.pageNumber}
                  </button>
                </li>
              ))}
            </ol>
          </footer>
        )}
      </div>
    </article>
  );
}

function EditButtons({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
  return (
    <div className="ad-dialog-actions">
      <button type="button" disabled={busy} onClick={onCancel} className="lot-btn lot-btn-ghost at-btn">
        Cancel
      </button>
      <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
  );
}
