import { hasAttorneyOnCase, addAuditEvent } from "@/lib/domain/db";
import { openWorkItem } from "@/lib/domain/case-activity";
import type { RestrictedPaper } from "@/lib/domain/responsibilities";
import type { MatterWorkspace, WorkItem } from "@/lib/domain/types";

/*
 * When a client asks for a paper that only the legal team prepares, the request
 * goes to them once, with the case around it. Asking again while it is open
 * reports where it stands instead of sending another.
 */

const quote = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 600);

function context(ws: MatterWorkspace, words: string): string {
  const { matter } = ws;
  const open = ws.contradictions.filter((c) => !c.resolved && c.severity !== "info").length;
  const pending = ws.questions.filter((q) => q.status === "pending").length;
  const dates = (ws.deadlines ?? []).filter((d) => !d.completed && d.basis?.confirmed).slice(0, 3);
  return [
    `Client's words: "${quote(words)}"`,
    `Case: ${matter.title}, ${matter.disputeType}, ${matter.jurisdiction}.`,
    `On file: ${ws.documents.length} files, ${ws.metrics.verifiedQuoteFacts} facts tied to a passage, ${open} open conflicts, ${pending} unanswered questions.`,
    dates.length
      ? `Confirmed dates: ${dates.map((d) => `${d.dueDate} ${d.title}`).join("; ")}.`
      : "No confirmed deadlines on file.",
    "Steve has not drafted anything for the client.",
  ].join("\n");
}

const STATUS: Record<WorkItem["status"], string> = {
  pending: "It is waiting for them to pick it up.",
  awaiting_attorney: "It is waiting for them to pick it up.",
  in_progress: "They are working on it.",
  awaiting_client: "They need something from you first. Check **Messages**.",
  completed: "They have dealt with it.",
};

/** Tells the legal team once, and says honestly where the request stands. */
export async function referToAttorney(
  ws: MatterWorkspace,
  user: { id: string; fullName: string },
  paper: RestrictedPaper,
  words: string
): Promise<string> {
  const item = await openWorkItem({
    matterId: ws.matter.id,
    kind: "document_request",
    title: `Client asked for ${paper.label}`,
    detail: context(ws, words),
    status: "awaiting_attorney",
    refType: "paper",
    refId: paper.key,
    createdByUserId: user.id,
  });
  if (item.isNew) {
    await addAuditEvent(
      ws.matter.id,
      "client",
      "ATTORNEY_DOCUMENT_REQUESTED",
      `${user.fullName} asked Steve for ${paper.label}. The request was sent to the legal team and nothing was drafted.`
    );
  }
  const staffed = await hasAttorneyOnCase(ws.matter.id);
  const opening = `I can't prepare ${paper.label}. Your legal team decides whether one is needed, then writes and sends it.`;
  if (!staffed) {
    return `${opening}\n\n${item.isNew ? "I saved your request on the case." : "Your request is already saved on the case."} No attorney is on this case yet, so nobody will see it until one joins. Choose **Hire an Attorney** to ask for one.`;
  }
  return item.isNew
    ? `${opening}\n\nI sent them your request with the case details. Use **Messages** to ask them about it.`
    : `${opening}\n\nThey already have your request. ${STATUS[item.status]}`;
}
