"use client";

import React, { useState } from "react";
import { Check, Download, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { formatTimestampDay } from "@/lib/attorney/practice";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type {
  LegalDraft,
  LegalDraftMetadata,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserRole,
} from "@/lib/domain/types";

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

/** A prepared document: read it, check its sources, correct it, approve it, export it. */
export function DraftDocument({
  draft,
  matterId,
  userRole,
  onInspectAnchor,
  onWorkspaceUpdated,
}: {
  draft: LegalDraft;
  matterId: string;
  userRole: UserRole;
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
  const [confirming, setConfirming] = useState<"delete" | "approve" | null>(null);
  const url = `/api/matters/${matterId}/drafts/${draft.id}`;
  const approved = draft.status === "ready_for_submission";
  const isMemo = draft.taskType === "attorney_case_memo";

  async function change(body: Record<string, unknown>, key: string, failure: string) {
    setBusy(key);
    setError(null);
    const result = await sendCaseChange(url, "PATCH", body, failure);
    setBusy(null);
    if (result.workspace) {
      onWorkspaceUpdated(result.workspace);
      setEditing(null);
      setConfirming(null);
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
        <span className={`cp-status ${approved ? "ok" : "warn"}`}>
          <i aria-hidden="true" />
          {approved
            ? `Approved ${draft.approvedAt ? formatTimestampDay(draft.approvedAt) : ""}`
            : "Draft, not approved"}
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
          <button type="button" onClick={() => setConfirming("delete")} className="cp-link">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete
          </button>
          {!approved &&
            (userRole === "attorney" ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirming("approve")}
                className="lot-btn lot-btn-primary at-btn"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Approve
              </button>
            ) : (
              <span className="cp-quiet">An attorney has to approve this.</span>
            ))}
        </div>
      </div>

      {confirming && (
        <div role="alertdialog" aria-label="Please confirm" className="cp-notice warn">
          <span>
            {confirming === "delete"
              ? "Delete this document? This can't be undone."
              : `Approving confirms you have checked the facts, sources and wording.${
                  draft.visibility === "shared" ? " The client will be able to read it." : ""
                }`}
          </span>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              confirming === "delete"
                ? void remove()
                : void change(
                    { status: "ready_for_submission" },
                    "approve",
                    "It wasn't approved. Please try again."
                  )
            }
          >
            {confirming === "delete" ? "Delete" : "Approve"}
          </button>
          <button type="button" disabled={busy !== null} onClick={() => setConfirming(null)}>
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
                <div className="dd-section-tools">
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
                </div>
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
