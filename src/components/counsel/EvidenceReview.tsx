"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, FileText, MessageCircleQuestion, Pencil, X } from "lucide-react";
import { ClientRolePanel } from "@/components/workspace/ClientRolePanel";
import { OpposingPartyPanel } from "@/components/workspace/OpposingPartyPanel";
import { formatDay, formatUsd } from "@/lib/client/case-overview";
import { formatTimestampDay } from "@/lib/attorney/practice";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import { useTabLine } from "@/lib/client/use-tab-line";
import type {
  ExtractedFact,
  MatterWorkspace,
  SourceQuoteAnchor,
  VerificationStatus,
} from "@/lib/domain/types";

export type EvidenceSection = "facts" | "conflicts" | "answers" | "elements" | "strategy" | "activity";

const STATUS: Record<VerificationStatus, [string, string]> = {
  attorney_approved: ["Approved", "ok"],
  verified_quote: ["Quote matched", "ai"],
  client_claim_unverified: ["Client says, unverified", "warn"],
  unverified_inference: ["No matching quote", "bad"],
  uncertain_scan_quote: ["Hard-to-read scan", "warn"],
  needs_client_clarification: ["Waiting on client", "warn"],
  attorney_rejected: ["Rejected", ""],
};
const FILTERS = [
  ["open", "To review"],
  ["attorney_approved", "Approved"],
  ["attorney_rejected", "Rejected"],
  ["all", "All"],
] as const;
const ACTOR: Record<string, string> = {
  ai_pipeline: "AI",
  system: "System",
  client: "Client",
  attorney: "Legal team",
};
const PRIORITY: Record<string, string> = { immediate: "Now", short_term: "Soon" };

interface EvidenceReviewProps {
  workspace: MatterWorkspace;
  section: EvidenceSection;
  onSectionChange: (section: EvidenceSection) => void;
  /** Time since the last review action, kept for the pilot measurements. */
  reviewTime: () => number;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}

/** Where counsel checks what the record says before relying on it. */
export function EvidenceReview({
  workspace,
  section,
  onSectionChange,
  reviewTime,
  onInspectAnchor,
  onWorkspaceUpdated,
}: EvidenceReviewProps) {
  const { matter, facts, contradictions, questions, elements } = workspace;
  const base = `/api/matters/${matter.id}`;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("open");
  const headRef = useTabLine<HTMLDivElement>(section, '[aria-selected="true"]');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else headRef.current?.scrollIntoView({ block: "nearest" });
  }, [section]);

  const factById = useMemo(() => new Map(facts.map((f) => [f.id, f])), [facts]);
  const statements = workspace.clientStatements ?? [];
  const shown = facts.filter((f) =>
    filter === "all"
      ? true
      : filter === "open"
        ? !["attorney_approved", "attorney_rejected"].includes(f.verificationStatus)
        : f.verificationStatus === filter
  );

  async function change(url: string, method: "PATCH" | "POST", body: unknown, key: string) {
    setBusy(key);
    setError(null);
    const result = await sendCaseChange(url, method, body, "That wasn't saved. Please try again.");
    setBusy(null);
    if (result.workspace) onWorkspaceUpdated(result.workspace);
    else setError(result.error!);
    return Boolean(result.workspace);
  }

  const source = (anchor?: SourceQuoteAnchor) =>
    anchor && (
      <button type="button" onClick={() => onInspectAnchor(anchor)} className="cp-link">
        <FileText className="h-4 w-4" aria-hidden="true" />
        {anchor.documentName}, page {anchor.pageNumber}
      </button>
    );

  const tabs: Array<[EvidenceSection, string, number?]> = [
    ["facts", "Facts", facts.length],
    ["conflicts", "Conflicts and gaps", contradictions.filter((c) => !c.resolved).length],
    ["answers", "Client answers", statements.length + questions.length],
    ["elements", "Proof by issue", elements.length],
    ["strategy", "Leverage and risks"],
    ["activity", "Activity"],
  ];

  return (
    <div className="ev">
      <div ref={headRef} className="ev-tabs" role="tablist" aria-label="Evidence">
        {tabs.map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            onClick={() => onSectionChange(id)}
          >
            {label}
            {count ? <span>{count}</span> : null}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}

      {section === "facts" && (
        <>
          <div className="ev-filter" role="group" aria-label="Show facts">
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
          {shown.length === 0 && (
            <p className="cp-quiet">
              {facts.length === 0
                ? "Facts appear here once documents have been read."
                : "No facts to show here."}
            </p>
          )}
          <ul className="ev-list">
            {shown.map((f) => (
              <FactRow
                key={f.id}
                fact={f}
                busy={busy === f.id}
                source={source(f.anchor)}
                onChange={(status, extra) =>
                  change(
                    `${base}/facts/${f.id}`,
                    "PATCH",
                    { verificationStatus: status, ...extra, reviewDurationMs: reviewTime() },
                    f.id
                  )
                }
              />
            ))}
          </ul>
        </>
      )}

      {section === "conflicts" && (
        <ul className="ev-list">
          {contradictions.length === 0 && (
            <li>
              <p className="cp-quiet">No conflicts or missing proof were found.</p>
            </li>
          )}
          {contradictions.map((c) => (
            <li key={c.id} className={c.resolved ? "done" : undefined}>
              <div>
                <h3>{c.title}</h3>
                <p>{c.description}</p>
                <div className="ev-sources">
                  {[...new Set(c.relatedFactIds)].map((id) => (
                    <React.Fragment key={id}>{source(factById.get(id)?.anchor)}</React.Fragment>
                  ))}
                </div>
              </div>
              <div className="ev-actions">
                <span className={`cp-status ${c.resolved ? "ok" : c.severity === "critical" ? "bad" : "warn"}`}>
                  <i aria-hidden="true" />
                  {c.resolved ? "Resolved" : c.severity === "critical" ? "Critical" : "Check"}
                </span>
                <button
                  type="button"
                  disabled={busy === c.id}
                  onClick={() =>
                    void change(`${base}/contradictions/${c.id}`, "PATCH", { resolved: !c.resolved }, c.id)
                  }
                  className="cp-link"
                >
                  {c.resolved ? "Reopen" : "Mark resolved"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {section === "answers" && (
        <ul className="ev-list">
          {statements.length + questions.length === 0 && (
            <li>
              <p className="cp-quiet">The client hasn&apos;t been asked anything yet.</p>
            </li>
          )}
          {statements.map((s) => (
            <li key={s.id}>
              <div>
                <h3>{s.question}</h3>
                <blockquote>{s.response}</blockquote>
                <p className="cp-quiet">
                  Client&apos;s own words, {formatTimestampDay(s.createdAt)}
                </p>
              </div>
              <span className={`cp-status ${s.status === "reviewed" ? "ok" : "warn"}`}>
                <i aria-hidden="true" />
                {s.status === "reviewed" ? "Reviewed" : "Unverified"}
              </span>
            </li>
          ))}
          {questions
            .filter((q) => !statements.some((s) => s.question === q.question))
            .map((q) => (
              <QuestionRow
                key={q.id}
                question={q.question}
                reason={q.reason}
                answer={q.clientAnswer}
                busy={busy === q.id}
                onAnswer={(clientAnswer) =>
                  change(`${base}/questions/${q.id}`, "POST", { clientAnswer, durationMs: 20000 }, q.id)
                }
              />
            ))}
        </ul>
      )}

      {section === "elements" && (
        <ul className="ev-list">
          {elements.length === 0 && (
            <li>
              <p className="cp-quiet">What has to be proven appears here once documents have been read.</p>
            </li>
          )}
          {elements.map((e) => (
            <li key={e.id}>
              <div>
                <h3>{e.label}</h3>
                <p>{e.summary}</p>
                {e.missingDetails.length > 0 && <p>Still needed: {e.missingDetails.join("; ")}</p>}
                <div className="ev-sources">
                  {[...new Set(e.supportingFactIds)].map((id) => (
                    <React.Fragment key={id}>{source(factById.get(id)?.anchor)}</React.Fragment>
                  ))}
                </div>
              </div>
              <span
                className={`cp-status ${e.status === "supported" ? "ok" : e.status === "partial_or_disputed" ? "warn" : "bad"}`}
              >
                <i aria-hidden="true" />
                {e.status === "supported" ? "Supported" : e.status === "partial_or_disputed" ? "Partly supported" : "Missing"}
              </span>
            </li>
          ))}
        </ul>
      )}

      {section === "strategy" && (
        <div className="ev-strategy">
          <div className="ev-parties">
            <ClientRolePanel
              matterId={matter.id}
              assessment={matter.clientRole}
              onWorkspaceUpdated={onWorkspaceUpdated}
              onInspectAnchor={onInspectAnchor}
            />
            <OpposingPartyPanel
              matterId={matter.id}
              opposingParty={matter.opposingParty}
              opposingAliases={matter.opposingAliases}
              assessment={matter.opposingPartyAssessment}
              onWorkspaceUpdated={onWorkspaceUpdated}
              onInspectAnchor={onInspectAnchor}
            />
          </div>
          <dl className="ev-terms">
            {(
              [
                ["Governing law", matter.governingLaw],
                ["Time to fix a breach", matter.curePeriodDays === undefined ? undefined : `${matter.curePeriodDays} days`],
                ["Liability limit", formatUsd(matter.liabilityCapCents)],
                ["Where disputes go", matter.venueOrArbitration],
              ] as Array<[string, string | null | undefined]>
            )
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          {!matter.legalPlan ? (
            <p className="cp-quiet">Leverage and risks appear here after the documents are analyzed.</p>
          ) : (
            <>
              <p>{matter.legalPlan.executiveThesis}</p>
              <div className="ev-columns">
                <PlanList title="Leverage" items={matter.legalPlan.winningLeverage} />
                <PlanList title="Risks" items={matter.legalPlan.keyVulnerabilities} />
              </div>
              <h3>Suggested steps</h3>
              <ol className="ev-steps">
                {matter.legalPlan.steps.map((s, i) => (
                  <li key={i}>
                    <strong>{s.title}</strong>
                    {PRIORITY[s.priority] && <span className="cp-status warn">{PRIORITY[s.priority]}</span>}
                    <p>{s.rationale}</p>
                    {s.actionItems.length > 0 && (
                      <ul>
                        {s.actionItems.map((a) => (
                          <li key={a}>{a}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}

      {section === "activity" && (
        <ul className="ev-log">
          {workspace.auditEvents.map((e) => (
            <li key={e.id}>
              <time dateTime={e.createdAt}>
                {new Date(e.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
              </time>
              <strong>{ACTOR[e.actor] ?? "System"}</strong>
              <span>{e.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlanList({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p className="cp-quiet">None noted yet.</p>
      ) : (
        <ul>
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FactRow({
  fact: f,
  busy,
  source,
  onChange,
}: {
  fact: ExtractedFact;
  busy: boolean;
  source: React.ReactNode;
  onChange: (
    status: VerificationStatus,
    extra?: { summary?: string; attorneyNote?: string; clarificationQuestion?: string }
  ) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<"edit" | "ask" | null>(null);
  const [text, setText] = useState("");
  const [label, tone] = STATUS[f.verificationStatus];
  const amount = formatUsd(f.amountCents);
  const facts = [f.eventDate && formatDay(f.eventDate, { alwaysYear: true }), amount].filter(Boolean);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok =
      mode === "edit"
        ? await onChange("attorney_approved", { summary: text, attorneyNote: "Edited and approved by the legal team." })
        : await onChange("needs_client_clarification", { clarificationQuestion: text });
    if (ok) setMode(null);
  }

  return (
    <li className={f.verificationStatus === "attorney_rejected" ? "done" : undefined}>
      <div>
        <h3>{f.title}</h3>
        {facts.length > 0 && <p className="ev-when">{facts.join(", ")}</p>}
        <p>{f.summary}</p>
        {f.attorneyNote && <p className="cp-quiet">Note: {f.attorneyNote}</p>}
        {source ?? (
          <p className="cp-quiet">
            {f.sourceType === "client_narrative" ? "From the client, with no document yet." : "No exact passage found."}
          </p>
        )}
        {mode && (
          <form onSubmit={submit} className="sh-form">
            <label>
              {mode === "edit" ? "Corrected wording" : "Question for the client"}
              <textarea
                autoFocus
                required
                rows={3}
                maxLength={2000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="lot-input"
              />
            </label>
            <div className="ev-actions">
              <button type="submit" disabled={busy || !text.trim()} className="lot-btn lot-btn-primary at-btn">
                {busy ? "Saving…" : mode === "edit" ? "Save and approve" : "Send through Steve"}
              </button>
              <button type="button" disabled={busy} onClick={() => setMode(null)} className="cp-link">
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
      <div className="ev-actions">
        <span className={`cp-status ${tone}`}>
          <i aria-hidden="true" />
          {label}
        </span>
        {f.verificationStatus !== "attorney_approved" && (
          <button type="button" disabled={busy} onClick={() => void onChange("attorney_approved")} className="cp-link ev-approve">
            <Check className="h-4 w-4" aria-hidden="true" />
            Approve
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setText(f.summary);
            setMode("edit");
          }}
          className="cp-link"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
          Correct
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setText(`Can you tell us more about this, or send a document that shows it: ${f.title}?`);
            setMode("ask");
          }}
          className="cp-link"
        >
          <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />
          Ask client
        </button>
        {f.verificationStatus !== "attorney_rejected" && (
          <button type="button" disabled={busy} onClick={() => void onChange("attorney_rejected")} className="cp-link">
            <X className="h-4 w-4" aria-hidden="true" />
            Reject
          </button>
        )}
      </div>
    </li>
  );
}

function QuestionRow({
  question,
  reason,
  answer,
  busy,
  onAnswer,
}: {
  question: string;
  reason: string;
  answer?: string;
  busy: boolean;
  onAnswer: (answer: string) => Promise<boolean>;
}) {
  const [recording, setRecording] = useState(false);
  const [text, setText] = useState("");
  return (
    <li>
      <div>
        <h3>{question}</h3>
        {answer ? <blockquote>{answer}</blockquote> : <p>{reason}</p>}
        {recording && !answer && (
          <form
            className="sh-form"
            onSubmit={(e) => {
              e.preventDefault();
              void onAnswer(text).then((ok) => {
                if (ok) setRecording(false);
              });
            }}
          >
            <label>
              What the client told you
              <textarea
                autoFocus
                required
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="lot-input"
              />
            </label>
            <div className="ev-actions">
              <button type="submit" disabled={busy || !text.trim()} className="lot-btn lot-btn-primary at-btn">
                {busy ? "Saving…" : "Save answer"}
              </button>
              <button type="button" onClick={() => setRecording(false)} className="cp-link">
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
      <div className="ev-actions">
        <span className={`cp-status ${answer ? "ok" : "ai"}`}>
          <i aria-hidden="true" />
          {answer ? "Answered" : "Awaiting Client"}
        </span>
        {!answer && !recording && (
          <button type="button" onClick={() => setRecording(true)} className="cp-link">
            Record an answer
          </button>
        )}
      </div>
    </li>
  );
}
