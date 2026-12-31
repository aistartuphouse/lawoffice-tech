"use client";

import React, { useState } from "react";
import { formatTimestampDay } from "@/lib/attorney/practice";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import type { MatterWorkspace } from "@/lib/domain/types";

/** What the client told us, in their own words, and what they were asked. New answers come first. */
export function ClientAnswers({
  workspace,
  onWorkspaceUpdated,
}: {
  workspace: MatterWorkspace;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const statements = [...(workspace.clientStatements ?? [])].sort(
    (a, b) => Number(a.status === "reviewed") - Number(b.status === "reviewed")
  );
  const questions = workspace.questions.filter((q) => !statements.some((s) => s.question === q.question));

  async function record(questionId: string, clientAnswer: string) {
    setBusy(questionId);
    setError(null);
    const result = await sendCaseChange(
      `/api/matters/${workspace.matter.id}/questions/${questionId}`,
      "POST",
      { clientAnswer, durationMs: 20000 },
      "That wasn't saved. Please try again."
    );
    setBusy(null);
    if (result.workspace) onWorkspaceUpdated(result.workspace);
    else setError(result.error!);
    return Boolean(result.workspace);
  }

  return (
    <>
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}
      <ul className="ev-list">
        {statements.length + questions.length === 0 && (
          <li>
            <p className="cp-quiet">The client hasn&apos;t answered any questions yet.</p>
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
        {questions.map((q) => (
          <QuestionRow
            key={q.id}
            question={q.question}
            reason={q.reason}
            answer={q.clientAnswer}
            busy={busy === q.id}
            onAnswer={(answer) => record(q.id, answer)}
          />
        ))}
      </ul>
    </>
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
