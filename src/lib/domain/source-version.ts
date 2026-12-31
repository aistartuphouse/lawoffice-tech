import crypto from "node:crypto";
import type { MatterWorkspace } from "./types";

/**
 * A fingerprint of everything a summary or an assessment is built from. It
 * changes when the record changes and stays the same when someone only opens
 * the case or sends a copy of a file already on it.
 */
export function sourceVersion(ws: MatterWorkspace): string {
  const { matter } = ws;
  const sorted = <T extends { id: string }>(list: T[] | undefined, pick: (x: T) => unknown[]) =>
    (list ?? [])
      .map((x) => [x.id, ...pick(x)])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const parts = [
    [
      matter.title, matter.clientName, matter.opposingParty, matter.jurisdiction, matter.disputeType,
      matter.claimedAmountCents, matter.hardDeadlineDate, matter.hardDeadlineReason, matter.clientSummary,
      matter.governingLaw, matter.venueOrArbitration, matter.curePeriodDays, matter.liabilityCapCents,
      matter.courtName, matter.docketNumber, matter.clientRole?.role,
    ],
    sorted(ws.documents.filter((d) => d.ingestionStatus !== "duplicate"), (d) => [
      d.sha256, d.filename, d.ingestionStatus, d.description, d.replacesDocumentId,
    ]),
    sorted(ws.facts, (f) => [f.title, f.summary, f.eventDate, f.dateText, f.verificationStatus, f.stale, f.anchor?.verbatimQuote]),
    sorted(ws.elements, (e) => [e.label, e.status, e.summary, e.missingDetails]),
    sorted(ws.contradictions, (c) => [c.title, c.description, c.resolved]),
    sorted(ws.questions, (q) => [q.question, q.status, q.clientAnswer]),
    sorted(ws.clientStatements, (s) => [s.response]),
    sorted(ws.timelineEntries, (t) => [t.version, t.status, t.title, t.eventDate]),
    sorted(ws.deadlines, (d) => [d.title, d.dueDate, d.completed, d.suggestionStatus, d.confirmedAt]),
  ];
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
