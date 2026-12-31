"use client";

import React, { useMemo, useState } from "react";
import { BadgeCheck, Check } from "lucide-react";
import { formatTimestampDay } from "@/lib/attorney/practice";
import { mayVerifyDrafts } from "@/lib/auth/duties";
import { formatDay } from "@/lib/client/case-overview";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type { LegalDraft, MatterWorkspace, SourceQuoteAnchor, UserRole } from "@/lib/domain/types";
import { draftProblems } from "@/lib/drafting/checks";
import { currentVerification, isPreparer, missingSources } from "@/lib/drafting/review-steps";

const CONFIRM = [
  ["files", "I read the files this document relies on."],
  ["citations", "Every citation says what the document claims it says."],
  ["law", "Every case and statute cited exists, is current and supports the point. If none is cited, I checked that none is needed."],
  ["claims", "Every other statement is right, including those Steve wrote."],
] as const;

/** Who checked this version, who approved it, and what comes next. */
export function DraftReviewPanel({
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
  const [open, setOpen] = useState<"verify" | "return" | "approve" | "file" | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const version = draft.version ?? 1;
  const review = draft.review;
  const verified = currentVerification(draft);
  const approved = draft.status === "ready_for_submission";
  const wrote = isPreparer(draft, currentUserId);
  const problems = useMemo(() => draftProblems(draft, workspace), [draft, workspace]);
  const missing = useMemo(() => missingSources(draft, workspace), [draft, workspace]);
  const gaps = problems.filter((p) => p.kind === "Gap");
  const canReview = mayVerifyDrafts({ role: userRole }) && !review?.filed;

  async function send(step: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError(null);
    const result = await sendCaseChange(
      `/api/matters/${workspace.matter.id}/drafts/${draft.id}/review`,
      "POST",
      { step, version, note, ...extra },
      "That wasn't saved. Please try again."
    );
    setBusy(false);
    if (!result.workspace) return setError(result.error!);
    onWorkspaceUpdated(result.workspace);
    setOpen(null);
    setNote("");
    setChecked([]);
    setConfirmed({});
  }

  const day = (iso: string) => formatTimestampDay(iso) ?? "";
  const steps: Array<[string, string, boolean]> = [
    ["Prepared", `Version ${version}`, true],
    [
      "Human-verified",
      review?.verified?.stale
        ? "A source changed since. It has to be verified again."
        : verified
          ? `${verified.byName}, ${day(verified.at)}, ${verified.sources.length} ${verified.sources.length === 1 ? "source" : "sources"}`
          : "Not yet",
      Boolean(verified),
    ],
    [
      "Approved",
      approved
        ? `${review?.approved ? `${review.approved.byName}, ` : ""}${draft.approvedAt ? day(draft.approvedAt) : ""}`
        : "Not yet",
      approved,
    ],
    [
      "Filed or sent",
      review?.filed
        ? `${review.filed.where}, ${formatDay(review.filed.on, { alwaysYear: true })}${review.filed.confirmation ? `, ${review.filed.confirmation}` : ""}`
        : "Not recorded",
      Boolean(review?.filed),
    ],
  ];

  return (
    <section className="dr" aria-label="Review steps">
      <ol className="dr-steps">
        {steps.map(([name, text, done]) => (
          <li key={name} className={done ? "done" : undefined}>
            <i aria-hidden="true">{done && <Check />}</i>
            <span>
              <strong>{name}</strong>
              <span className="sr-only">{done ? ", done. " : ", not done. "}</span>
              {text}
            </span>
          </li>
        ))}
      </ol>

      {review?.returned && (
        <div className="cp-notice warn">
          <span>
            {review.returned.byName} returned version {review.returned.version}: {review.returned.note}
          </span>
        </div>
      )}

      {canReview && !open && (
        <div className="dr-next">
          {!approved && !verified && (
            wrote ? (
              <p>You worked on this document, so someone else on the case has to verify it.</p>
            ) : (
              <button type="button" onClick={() => setOpen("verify")} className="lot-btn lot-btn-primary at-btn">
                <BadgeCheck className="h-4 w-4" aria-hidden="true" />
                Verify this version
              </button>
            )
          )}
          {!approved && verified && (
            userRole !== "attorney" ? (
              <p>An attorney has to approve this.</p>
            ) : verified.byUserId === currentUserId ? (
              <p>You verified this version, so another attorney has to approve it.</p>
            ) : (
              <button type="button" onClick={() => setOpen("approve")} className="lot-btn lot-btn-primary at-btn">
                <Check className="h-4 w-4" aria-hidden="true" />
                Approve
              </button>
            )
          )}
          {approved && !review?.verified?.stale && userRole === "attorney" && (
            <button type="button" onClick={() => setOpen("file")} className="cp-link">
              Record filing or sending
            </button>
          )}
          {!review?.returned && (
            <button type="button" onClick={() => setOpen("return")} className="cp-link">
              Return for correction
            </button>
          )}
        </div>
      )}

      {open === "verify" && (
        <form
          className="sh-form dr-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send("verify", { checkedSources: checked, confirmed });
          }}
        >
          <h3>Verify version {version}</h3>
          {draft.citations.length === 0 ? (
            <p>This document cites no files.</p>
          ) : (
            <fieldset>
              <legend>Open each source, then tick it.</legend>
              {draft.citations.map((c, i) => (
                <div key={i} className="dr-source">
                  <label className="cp-check">
                    <input
                      type="checkbox"
                      checked={checked.includes(i + 1)}
                      onChange={(e) =>
                        setChecked((v) => (e.target.checked ? [...v, i + 1] : v.filter((n) => n !== i + 1)))
                      }
                    />
                    Source {i + 1} is right
                  </label>
                  <button type="button" onClick={() => onInspectAnchor(c)} className="cp-link">
                    {c.documentName}, page {c.pageNumber}
                  </button>
                  {missing.includes(i + 1) && <em>This passage is no longer in the file.</em>}
                </div>
              ))}
            </fieldset>
          )}
          {problems.length > 0 && (
            <div className="dr-problems">
              <strong>
                {problems.length === 1 ? "1 statement has" : `${problems.length} statements have`} no source in the files
              </strong>
              <ul>
                {problems.map((p, i) => (
                  <li key={i}>
                    {p.kind}, {p.section}: {p.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <fieldset>
            <legend>Confirm</legend>
            {CONFIRM.map(([key, label]) => (
              <label key={key} className="cp-check">
                <input
                  type="checkbox"
                  required
                  checked={confirmed[key] ?? false}
                  onChange={(e) => setConfirmed((v) => ({ ...v, [key]: e.target.checked }))}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <label>
            Note {problems.length === 0 && "(optional)"}
            <textarea
              rows={3}
              maxLength={2000}
              required={problems.length > 0}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="lot-input"
            />
          </label>
          {(gaps.length > 0 || missing.length > 0) && (
            <p className="ad-inline-error">This version still has gaps, so it can&apos;t be verified. Return it for correction.</p>
          )}
          <Buttons
            busy={busy}
            disabled={gaps.length > 0 || missing.length > 0 || checked.length < draft.citations.length}
            label="Mark Human-verified"
            onCancel={() => setOpen(null)}
          />
        </form>
      )}
      {open === "return" && (
        <form
          className="sh-form dr-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send("return");
          }}
        >
          <label>
            What needs to change?
            <textarea required rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="lot-input" />
          </label>
          <Buttons busy={busy} label="Return document" onCancel={() => setOpen(null)} />
        </form>
      )}
      {open === "approve" && (
        <div role="alertdialog" aria-label="Please confirm" className="cp-notice warn">
          <span>
            You are signing off on version {version}, verified by {verified?.byName}.
            {draft.visibility === "shared" && " The client will be able to read it."} It isn&apos;t filed or sent by this.
          </span>
          <button type="button" disabled={busy} onClick={() => void send("approve")}>
            Approve
          </button>
          <button type="button" disabled={busy} onClick={() => setOpen(null)}>
            Cancel
          </button>
        </div>
      )}
      {open === "file" && (
        <form
          className="sh-form dr-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send("file", Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          <p>This keeps a record of a filing you made yourself. Nothing is sent from here.</p>
          <label>
            Where was it filed or sent?
            <input name="where" required maxLength={300} className="lot-input" />
          </label>
          <div className="sh-form-row">
            <label>
              Date
              <input name="on" type="date" required className="lot-input" />
            </label>
            <label>
              Confirmation number (optional)
              <input name="confirmation" maxLength={200} className="lot-input" />
            </label>
          </div>
          <Buttons busy={busy} label="Save record" onCancel={() => setOpen(null)} />
        </form>
      )}
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}
    </section>
  );
}

function Buttons({
  busy,
  disabled = false,
  label,
  onCancel,
}: {
  busy: boolean;
  disabled?: boolean;
  label: string;
  onCancel: () => void;
}) {
  return (
    <div className="ad-dialog-actions">
      <button type="button" disabled={busy} onClick={onCancel} className="lot-btn lot-btn-ghost at-btn">
        Cancel
      </button>
      <button type="submit" disabled={busy || disabled} className="lot-btn lot-btn-primary at-btn">
        {busy ? "Saving…" : label}
      </button>
    </div>
  );
}
