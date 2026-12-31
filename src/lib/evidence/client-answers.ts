import type { MatterWorkspace } from "@/lib/domain/types";

export interface ClientAnswer {
  question: string;
  answer: string;
  /** The legal team has read it. It is still only what the client said. */
  read: boolean;
}

/**
 * Everything the client has answered, to Steve or to the legal team. These are
 * the client's own words and never proof, so they go only where they can be
 * labeled that way: Steve's chat and his suggestions. The likelihood estimate and
 * the analysis it rests on don't use them.
 */
export function clientAnswers(ws: MatterWorkspace): ClientAnswer[] {
  const statements = ws.clientStatements ?? [];
  const asked = new Set(statements.map((s) => s.questionKey));
  return [
    ...statements.map((s) => ({ question: s.question, answer: s.response, read: s.status === "reviewed" })),
    // Written down by the legal team, so there is no statement of the client's own.
    ...ws.questions
      .filter((q) => q.clientAnswer && !asked.has(`clarification:${q.id}`))
      .map((q) => ({ question: q.question, answer: q.clientAnswer!, read: true })),
  ];
}

/** The answers for a prompt. `clean` defuses anything in them that poses as a block marker. */
export function answersBlock(ws: MatterWorkspace, clean: (text: string) => string): string {
  const line = (text: string) => clean(text).replace(/\s+/g, " ").trim();
  const lines = clientAnswers(ws).map(
    (a) => `- UNVERIFIED${a.read ? " (read by the legal team, not proved)" : ""} | Asked: ${line(a.question)} | Client said: ${line(a.answer)}`
  );
  return `[CLIENT_ANSWERS]\n${lines.join("\n") || "None yet."}\n[/CLIENT_ANSWERS]`;
}
