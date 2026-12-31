"use client";

import React, { useEffect, useState } from "react";
import { MessageCircleQuestion, Scale } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type { LikelihoodFactor, MatterWorkspace } from "@/lib/domain/types";

interface Estimate {
  state: "working" | "ready" | "insufficient" | "failed";
  percent?: number;
}

const WORDS: Record<Estimate["state"], string> = {
  working: "Working it out…",
  ready: "",
  insufficient: "Not enough evidence yet",
  failed: "Not available right now",
};

/** Steve's estimate, asked for again when the case changes. It costs nothing when the evidence is the same. */
function useEstimate(workspace: MatterWorkspace, wanted: boolean) {
  const { id, updatedAt } = workspace.matter;
  const [estimate, setEstimate] = useState<Estimate>({ state: "working" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController();
    setEstimate((e) => (e.state === "ready" ? e : { state: "working" }));
    fetch(`/api/matters/${id}/likelihood/estimate`, { method: "POST", signal: stop.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`status ${res.status}`);
        setEstimate((await res.json()) as Estimate);
      })
      .catch(() => {
        if (!stop.signal.aborted) setEstimate({ state: "failed" });
      });
    return () => stop.abort();
  }, [id, updatedAt, wanted, attempt]);
  return { estimate, retry: () => setAttempt((n) => n + 1) };
}

/** How likely the client is to win: a reviewed assessment when there is one, otherwise Steve's estimate. */
export function LikelihoodPanel({
  workspace,
  assessor,
  onWorkspaceUpdated,
  onAskSteve,
}: {
  workspace: MatterWorkspace;
  /** Asks Steve a question. Left out where he can't be asked. */
  onAskSteve?: (question: string) => void;
  /** The attorney looking at the case. Left out for everyone who only reads it. */
  assessor?: string;
  onWorkspaceUpdated?: (ws: MatterWorkspace) => void;
}) {
  const [open, setOpen] = useState<"assess" | "review" | null>(null);
  const view = workspace.likelihood;
  const reviewed = view?.state === "ready" && view.percent !== undefined;
  const reading = Boolean(workspace.analysisJob?.running);
  const { estimate, retry } = useEstimate(workspace, Boolean(view) && !reviewed && !reading);
  if (!view) return null;
  const { assessment } = view;
  const percent = reviewed ? view.percent : estimate.state === "ready" ? estimate.percent : undefined;
  const ready = percent !== undefined;
  const words = ready ? `${percent}%` : WORDS[estimate.state];
  const canReview =
    assessor && assessment?.status === "awaiting_review" && !view.stale && assessment.preparedById !== assessor;
  return (
    <section aria-labelledby="cw-likelihood" className="cw-section cw-likelihood">
      <h2 id="cw-likelihood">Likelihood of Success</h2>
      <p className="cw-likelihood-value" role="status">
        {words}
        {ready && !reviewed && <small>Steve&apos;s estimate from the files so far, not legal advice</small>}
      </p>
      {ready ? (
        <div
          role="meter"
          aria-labelledby="cw-likelihood"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${percent} percent. ${reviewed ? (view.outcome ?? "") : "Steve's estimate."}`}
          className="cw-meter"
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      ) : (
        // A meter without a value would be read out as zero.
        <div role="img" aria-label={`No percentage yet. ${words}.`} className="cw-meter none" />
      )}
      <div className="cw-meter-scale" aria-hidden="true">
        <span>0%</span>
        <span>100%</span>
      </div>
      {/* What an attorney recorded: for everyone once it is reviewed, and for counsel before that. */}
      {(reviewed || (assessor && assessment)) && (
        <>
          {view.outcome && <p>Success here means: {view.outcome}</p>}
          <p className="cw-likelihood-note">{view.reason}</p>
        </>
      )}
      {reviewed && view.reviewedByName && (
        <p className="cw-likelihood-note">
          Reviewed by {view.reviewedByName}
          {view.reviewedAt && `, ${new Date(view.reviewedAt).toLocaleDateString("en-US", { dateStyle: "medium" })}`}.
        </p>
      )}
      {!reviewed && estimate.state === "failed" && !reading && (
        <button type="button" onClick={retry} className="cp-link">
          Try again
        </button>
      )}
      {onAskSteve && (
        <button
          type="button"
          onClick={() =>
            onAskSteve(
              assessor ? "How can we increase the likelihood of success in this case?" : "How can I increase my likelihood of success?"
            )
          }
          className="lot-btn lot-btn-ghost at-btn cw-ask"
        >
          <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />
          Ask Steve how to increase it
        </button>
      )}
      {assessor && onWorkspaceUpdated && (
        <div className="cw-actions">
          {canReview && (
            <button type="button" onClick={() => setOpen("review")} className="lot-btn lot-btn-primary at-btn">
              Review the assessment
            </button>
          )}
          <button type="button" onClick={() => setOpen("assess")} className="lot-btn lot-btn-ghost at-btn">
            <Scale className="h-4 w-4" aria-hidden="true" />
            {assessment ? "Assess again" : "Assess this case"}
          </button>
        </div>
      )}
      {open === "assess" && onWorkspaceUpdated && (
        <AssessDialog workspace={workspace} onClose={() => setOpen(null)} onSaved={onWorkspaceUpdated} />
      )}
      {open === "review" && onWorkspaceUpdated && (
        <ReviewDialog workspace={workspace} onClose={() => setOpen(null)} onSaved={onWorkspaceUpdated} />
      )}
    </section>
  );
}

type Row = { side: LikelihoodFactor["side"]; text: string; factId: string };
interface DialogProps {
  workspace: MatterWorkspace;
  onClose: () => void;
  onSaved: (ws: MatterWorkspace) => void;
}

function useSave({ workspace, onClose, onSaved }: DialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(body: unknown) {
    setBusy(true);
    setError(null);
    const result = await sendCaseChange(
      `/api/matters/${workspace.matter.id}/likelihood`,
      "POST",
      body,
      "It wasn't saved. Please try again."
    );
    setBusy(false);
    if (!result.workspace) return setError(result.error ?? "It wasn't saved. Please try again.");
    onSaved(result.workspace);
    onClose();
  }
  return { busy, error, save };
}

function AssessDialog(props: DialogProps) {
  const { workspace, onClose } = props;
  const { busy, error, save } = useSave(props);
  const before = workspace.likelihood?.assessment;
  const [rows, setRows] = useState<Row[]>(
    before?.factors ?? [
      { side: "client", text: "", factId: "" },
      { side: "opposing", text: "", factId: "" },
    ]
  );
  const sources = workspace.facts.filter(
    (f) => f.anchor && f.anchor.matchConfidence !== "none" && !f.stale && f.verificationStatus !== "attorney_rejected"
  );
  const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <Dialog
      title="Assess likelihood of success"
      subtitle="Weigh both sides on cited evidence. Another attorney reviews it before anyone can see a number."
      wide
      busy={busy}
      onClose={onClose}
    >
      <form
        className="sh-form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
          void save({ outcome: v.outcome, limitations: v.limitations, percent: Number(v.percent), factors: rows });
        }}
      >
        {before?.status === "returned" && before.reviewNote && (
          <p className="cp-notice warn">
            <span>
              {before.reviewedByName} asked for a change: {before.reviewNote}
            </span>
          </p>
        )}
        <label>
          The outcome being assessed
          <input
            name="outcome"
            required
            minLength={10}
            maxLength={300}
            defaultValue={before?.outcome}
            placeholder="A court or arbitrator awards at least part of the unpaid fees"
            className="lot-input"
          />
        </label>
        {rows.map((r, i) => (
          <fieldset key={i} className="lk-factor">
            <legend>Point {i + 1}</legend>
            <label>
              Helps
              <select value={r.side} onChange={(e) => set(i, { side: e.target.value as Row["side"] })} className="lot-input">
                <option value="client">Our client</option>
                <option value="opposing">The other side</option>
              </select>
            </label>
            <label>
              Why it matters
              <input value={r.text} required maxLength={500} onChange={(e) => set(i, { text: e.target.value })} className="lot-input" />
            </label>
            <label>
              Source
              <select value={r.factId} required onChange={(e) => set(i, { factId: e.target.value })} className="lot-input">
                <option value="">Choose a finding</option>
                {sources.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title} ({f.anchor!.documentName}, page {f.anchor!.pageNumber})
                  </option>
                ))}
              </select>
            </label>
            {rows.length > 2 && (
              <button type="button" onClick={() => setRows((x) => x.filter((_, n) => n !== i))} className="cp-link">
                Remove this point
              </button>
            )}
          </fieldset>
        ))}
        <button
          type="button"
          onClick={() => setRows((r) => [...r, { side: "client", text: "", factId: "" }])}
          className="cp-link"
        >
          Add a point
        </button>
        <label>
          Your estimate, 0 to 100
          <input name="percent" type="number" min={0} max={100} step={1} required defaultValue={before?.percent} className="lot-input" />
        </label>
        <label>
          What could change it
          <textarea name="limitations" rows={3} required minLength={10} maxLength={2000} defaultValue={before?.limitations} className="lot-input" />
        </label>
        {error && <p role="alert" className="ad-inline-error">{error}</p>}
        <div className="ad-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="lot-btn lot-btn-ghost at-btn">Cancel</button>
          <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
            {busy ? "Saving…" : "Send for review"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ReviewDialog(props: DialogProps) {
  const { workspace, onClose } = props;
  const { busy, error, save } = useSave(props);
  const [note, setNote] = useState("");
  const a = workspace.likelihood!.assessment!;
  const list = (side: Row["side"]) => (
    <ul className="lk-points">
      {a.factors
        .filter((f) => f.side === side)
        .map((f) => {
          const anchor = workspace.facts.find((x) => x.id === f.factId)?.anchor;
          return (
            <li key={f.factId}>
              {f.text}
              {anchor && (
                <small>
                  “{anchor.verbatimQuote}” ({anchor.documentName}, page {anchor.pageNumber})
                </small>
              )}
            </li>
          );
        })}
    </ul>
  );
  const decide = (decision: "approve" | "return") => void save({ decision, assessmentId: a.id, note });
  return (
    <Dialog title="Review the assessment" subtitle={`Prepared by ${a.preparedByName}`} wide busy={busy} onClose={onClose}>
      <p>
        <strong>{a.percent}%</strong> that: {a.outcome}
      </p>
      <h3>For our client</h3>
      {list("client")}
      <h3>For the other side</h3>
      {list("opposing")}
      <h3>What could change it</h3>
      <p>{a.limitations}</p>
      <div className="sh-form">
        <label>
          Note (needed to send it back)
          <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="lot-input" />
        </label>
      </div>
      {error && <p role="alert" className="ad-inline-error">{error}</p>}
      <div className="ad-dialog-actions">
        <button type="button" disabled={busy || !note.trim()} onClick={() => decide("return")} className="lot-btn lot-btn-ghost at-btn">
          Send back
        </button>
        <button type="button" disabled={busy} onClick={() => decide("approve")} className="lot-btn lot-btn-primary at-btn">
          Approve
        </button>
      </div>
    </Dialog>
  );
}
