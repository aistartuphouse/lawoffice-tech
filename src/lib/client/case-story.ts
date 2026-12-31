/*
 * Turns a case's records into the plain-language story on its main page: the
 * summary, the numbered key facts, why each file matters, what makes the case
 * stronger, and one timeline of everything with a date.
 */
import { endSentence } from "@/lib/domain/sentence";
import { knownValue } from "@/lib/domain/case-title";
import type {
  ClientNextStep,
  DocumentKind,
  ExtractedFact,
  MatterWorkspace,
  SourceQuoteAnchor,
  TimelineEntry,
  UploadedDocument,
  WorkItem,
} from "@/lib/domain/types";
import {
  canClientEditDeadline,
  clientVisibleFacts,
  counselVisibleFacts,
  daysUntil,
  formatDay,
  formatUsd,
  getCaseStrength,
  type CaseAudience,
} from "./case-overview";
import { needsUpload, resolveClientNextSteps } from "@/lib/pipeline/client-steps";
import { compareEventDates, describeEventDate, isFullDate } from "@/lib/evidence/dates";
import { isPlaceholder, milestone } from "@/lib/evidence/milestones";
import { factSupport, SUPPORT_WORDS } from "@/lib/evidence/support";
import { deadlineStanding, type DueStanding } from "@/lib/domain/urgency";

const usable = (f?: ExtractedFact): SourceQuoteAnchor | undefined =>
  f?.anchor && f.anchor.matchConfidence !== "none" ? f.anchor : undefined;

export function visibleFacts(ws: MatterWorkspace, audience: CaseAudience) {
  return audience === "client"
    ? clientVisibleFacts(ws.facts)
    : counselVisibleFacts(ws.facts);
}

/** The statement with where it comes from, so a reader can check it. */
function sourced(ws: MatterWorkspace, f: ExtractedFact): string {
  const anchor = usable(f);
  const support = factSupport(f, ws.contradictions);
  const from = anchor
    ? `${anchor.documentName}, page ${anchor.pageNumber}${support === "verified" ? "" : `; ${SUPPORT_WORDS[support]}`}`
    : f.verificationStatus === "attorney_approved"
      ? "confirmed by the legal team"
      : SUPPORT_WORDS[support];
  return `${endSentence(f.summary || f.title)} (${from})`;
}

/* ---------- Summary ---------- */

export interface SummarySection {
  heading: string;
  lines: string[];
}

/** Sections with nothing to say are left out, never filled with placeholders. */
export function buildCaseSummary(
  ws: MatterWorkspace,
  audience: CaseAudience = "client"
): SummarySection[] {
  const { matter } = ws;
  const you = audience === "client";
  const facts = visibleFacts(ws, audience);
  const opposing = knownValue(matter.opposingParty);
  const place = knownValue(matter.jurisdiction);
  const sections: SummarySection[] = [];
  const add = (heading: string, lines: Array<string | false | undefined | null>) => {
    const kept = lines.filter((l): l is string => Boolean(l && l.trim()));
    if (kept.length) sections.push({ heading, lines: kept });
  };

  const type = matter.disputeType.toLowerCase().replace(/\s*dispute$/, "");
  add("Background", [
    matter.clientSummary && endSentence(matter.clientSummary),
    !matter.clientSummary &&
      endSentence(`This is a ${type || "legal"} dispute${opposing ? ` with ${opposing}` : ""}${place ? ` in ${place}` : ""}`),
  ]);

  const side = matter.clientRole?.role;
  add("Who is involved", [
    `${matter.clientName}${side === "plaintiff" ? " is bringing the claim" : side === "defendant" ? " is responding to the claim" : you ? " is your side of the case" : " is the client"}.`,
    opposing && `${opposing} is on the other side.`,
  ]);

  add(
    "What happened",
    facts
      .filter((f) => f.eventDate && f.category !== "contract_term" && f.category !== "party")
      .sort((a, b) => compareEventDates(a.eventDate, b.eventDate))
      .slice(0, 8)
      .map((f) => `${describeEventDate(f.eventDate, f.dateText)}: ${sourced(ws, f)}`)
  );

  add("Agreements and terms", [
    ...facts
      .filter((f) => f.category === "contract_term" || f.category === "signature")
      .slice(0, 5)
      .map((f) => sourced(ws, f)),
    matter.curePeriodDays !== undefined &&
      `The agreement gives ${matter.curePeriodDays} days to fix a problem after written notice.`,
    knownValue(matter.governingLaw) && `It is governed by the law of ${matter.governingLaw!.replace(/^(the )?(laws? of )?(the )?(state of )?/i, "")}.`,
    knownValue(matter.venueOrArbitration) && endSentence(`Disputes go to: ${matter.venueOrArbitration}`),
  ]);

  const amount = formatUsd(matter.claimedAmountCents);
  add("Money", [
    amount && `The amount in dispute is ${amount}.`,
    matter.liabilityCapCents !== undefined &&
      `The agreement may limit recovery to ${formatUsd(matter.liabilityCapCents)}.`,
    ...facts
      .filter((f) => f.category === "payment" || f.category === "damages")
      .slice(0, 4)
      .map((f) => sourced(ws, f)),
  ]);

  const backed = facts.filter((f) => usable(f)).length;
  const files = currentDocuments(ws).length;
  add("Evidence so far", [
    files > 0 &&
      `${files === 1 ? "1 file is" : `${files} files are`} on the case${backed ? `, and ${backed === 1 ? "1 fact is" : `${backed} facts are`} tied to an exact passage` : ""}.`,
  ]);

  add(
    "Open issues",
    ws.contradictions
      .filter((c) => !c.resolved && c.severity !== "info")
      .slice(0, 4)
      .map((c) => endSentence(c.description || c.title))
  );

  add("Still needed", [
    ...ws.questions
      .filter((q) => q.status === "pending")
      .slice(0, 3)
      .map((q) => q.question),
    ...ws.elements.flatMap((e) => e.missingDetails).slice(0, 4).map(endSentence),
  ]);

  const next = (ws.deadlines || [])
    .filter((d) => !d.completed && d.suggestionStatus !== "declined" && d.entryType !== "client_personal")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 4);
  add(
    "Important dates",
    next.map((d) => `${formatDay(d.dueDate, { alwaysYear: true })}: ${endSentence(d.title)} ${endSentence(d.basis?.source ?? "Not confirmed yet")}`)
  );

  const told = (ws.clientStatements ?? []).slice(-5);
  add(
    you ? "What you told Steve" : "What the client told Steve (unverified)",
    told.map((s) => endSentence(s.response))
  );
  return sections;
}

/* ---------- Key facts ---------- */

export interface KeyFact {
  id: string;
  number: number;
  text: string;
  anchor?: SourceQuoteAnchor;
  /** Shown instead of a footnote when no document backs the fact. */
  basis?: string;
  /** A person on the legal team confirmed it. */
  confirmed?: boolean;
}

const FACT_RANK: Record<ExtractedFact["category"], number> = {
  contract_term: 0,
  signature: 1,
  payment: 2,
  damages: 3,
  notice: 4,
  deadline: 5,
  event: 6,
  party: 7,
};

export function buildKeyFacts(
  ws: MatterWorkspace,
  audience: CaseAudience = "client"
): KeyFact[] {
  return visibleFacts(ws, audience)
    .slice()
    .sort(
      (a, b) =>
        Number(!usable(a)) - Number(!usable(b)) ||
        FACT_RANK[a.category] - FACT_RANK[b.category] ||
        compareEventDates(a.eventDate, b.eventDate)
    )
    .map((f, i) => ({
      id: f.id,
      number: i + 1,
      text: endSentence(f.summary.trim() || f.title),
      anchor: usable(f),
      confirmed: f.verificationStatus === "attorney_approved" || undefined,
      basis: usable(f)
        ? undefined
        : f.sourceType === "client_narrative"
          ? audience === "client"
            ? "You told us this. A document would back it up."
            : "Client statement, unverified"
          : f.verificationStatus === "attorney_approved"
            ? audience === "client"
              ? "Confirmed by your legal team"
              : "Confirmed by an attorney"
            : "No exact passage found yet",
    }));
}

/* ---------- Files ---------- */

const KIND_LABEL: Record<DocumentKind, string> = {
  contract: "Contract",
  correspondence: "Correspondence",
  invoice_ledger: "Invoice or ledger",
  demand_notice: "Demand or notice",
  evidence_image: "Photo or image",
  other: "Document",
};

export function documentKindLabel(doc: UploadedDocument): string {
  return KIND_LABEL[doc.docKind] ?? "Document";
}

/** Files on the case now: no duplicates, and nothing a newer version replaced. */
export function currentDocuments(ws: Pick<MatterWorkspace, "documents">) {
  const replaced = new Set(ws.documents.map((d) => d.replacesDocumentId).filter(Boolean));
  return ws.documents.filter(
    (d) => d.ingestionStatus !== "duplicate" && !replaced.has(d.id)
  );
}

export function documentFacts(
  ws: MatterWorkspace,
  documentId: string,
  audience: CaseAudience
): ExtractedFact[] {
  return visibleFacts(ws, audience).filter((f) => usable(f)?.documentId === documentId);
}

/** Why this file is on the case, from what was actually found in it. */
export function describeDocument(
  ws: MatterWorkspace,
  doc: UploadedDocument,
  audience: CaseAudience = "client"
): string {
  if (doc.description) return doc.description;
  if (doc.ingestionStatus === "pending_ai_scan") return "Being read now.";
  if (
    doc.ingestionStatus === "corrupt_unreadable" ||
    doc.ingestionStatus === "unsupported" ||
    doc.ingestionStatus === "ocr_needed"
  ) {
    return "We couldn't read this file, so nothing in it counts toward the case yet. A clearer copy would help.";
  }
  const facts = documentFacts(ws, doc.id, audience);
  if (facts.length === 0) return "Nothing in this file has been tied to a fact in the case yet.";
  const factIds = new Set(facts.map((f) => f.id));
  const supports = ws.elements
    .filter((e) => e.status === "supported" && e.supportingFactIds.some((id) => factIds.has(id)))
    .map((e) => e.label.replace(/^\s*\d+[.)]\s*/, "").trim().toLowerCase());
  const titles = facts.slice(0, 3).map((f) => f.title);
  const shows = `Shows ${new Intl.ListFormat("en").format(titles)}${facts.length > 3 ? `, and ${facts.length - 3} more` : ""}.`;
  return supports.length
    ? `${shows} It supports ${new Intl.ListFormat("en").format(supports.slice(0, 2))}.`
    : shows;
}

/* ---------- Strength ---------- */

export interface StrengthExplanation {
  supported: number;
  partial: number;
  missing: number;
  total: number;
  label: string;
  backed: string[];
  needs: string[];
  /** Every part of the case, best backed first, with what would help. */
  parts: Array<{
    name: string;
    status: "backed" | "partly" | "open";
    needs: string[];
  }>;
}

const PART_ORDER = ["backed", "partly", "open"];

/** Null when there isn't enough to go on. Counts evidence, never odds. */
export function explainStrength(ws: MatterWorkspace): StrengthExplanation | null {
  const s = getCaseStrength(ws);
  if (!s) return null;
  const name = (label: string) => label.replace(/^\s*\d+[.)]\s*/, "").trim();
  const share = (s.supported + s.partial / 2) / s.total;
  const needsOf = (e: MatterWorkspace["elements"][number]) =>
    e.status === "supported"
      ? []
      : e.missingDetails.length
        ? e.missingDetails.map((m) => endSentence(m))
        : [`More proof of ${name(e.label).toLowerCase()}.`];
  return {
    ...s,
    label:
      share >= 0.75 ? "Well documented" : share >= 0.4 ? "Partly documented" : "Needs more evidence",
    backed: ws.elements.filter((e) => e.status === "supported").map((e) => name(e.label)),
    needs: ws.elements.flatMap(needsOf),
    parts: ws.elements
      .map((e) => ({
        name: name(e.label),
        status:
          e.status === "supported"
            ? ("backed" as const)
            : e.status === "partial_or_disputed"
              ? ("partly" as const)
              : ("open" as const),
        needs: needsOf(e),
      }))
      .sort((a, b) => PART_ORDER.indexOf(a.status) - PART_ORDER.indexOf(b.status)),
  };
}

/* ---------- Timeline ---------- */

export type TimelineTone = "event" | "good" | "bad" | "task" | "deadline" | "court";

export interface TimelineItem {
  key: string;
  kind: "event" | "added" | "deadline" | "task" | "request";
  sourceId: string;
  /** YYYY, YYYY-MM or YYYY-MM-DD, as exact as the source is. Empty when there is none. */
  date: string;
  /** The date in words, such as "early 2004". */
  when: string;
  title: string;
  description: string;
  tone: TimelineTone;
  label: string;
  /** Set for events found in the files. */
  category?: ExtractedFact["category"];
  completed: boolean;
  past: boolean;
  /** Only for a confirmed date that is close or past. */
  standing?: DueStanding;
  /** Where a due date comes from. */
  source?: string;
  /** What the files sent so far amount to. */
  progress?: string;
  anchor?: SourceQuoteAnchor;
  /** What a click on the main button does, besides opening evidence. */
  action?: "upload" | "steve" | "calendar" | "review";
  /** Can be marked done or changed by this reader. */
  editable?: boolean;
  entry?: TimelineEntry;
}

const EVENT_LABEL: Record<ExtractedFact["category"], [string, TimelineTone]> = {
  party: ["Party", "event"],
  contract_term: ["Agreement", "event"],
  signature: ["Signed", "good"],
  event: ["Event", "event"],
  payment: ["Payment", "event"],
  notice: ["Notice", "event"],
  deadline: ["Deadline", "deadline"],
  damages: ["Loss", "bad"],
};

const ADVERSE = /\b(breach|default|unpaid|missed|fail(ed|ure)?|late|reject|terminat|overdue|refus)/i;

/** Everything with a date on the case, oldest first. */
export function buildTimeline(
  ws: MatterWorkspace,
  options: { audience: CaseAudience; userId: string; now?: Date }
): TimelineItem[] {
  const { audience, userId, now = new Date() } = options;
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  // A month or a year is over once the whole of it is.
  const isPast = (date: string) => date.slice(0, 10) < today.slice(0, date.length);
  const items: TimelineItem[] = [];

  for (const f of visibleFacts(ws, audience)) {
    if (!f.eventDate || isPlaceholder(f.title)) continue;
    const kind = milestone(f);
    const [usual, usualTone] = EVENT_LABEL[f.category];
    const label = kind?.label ?? usual;
    const tone = f.category === "signature" && !kind?.agreed ? "event" : usualTone;
    items.push({
      key: `fact-${f.id}`,
      kind: "event",
      sourceId: f.id,
      date: f.eventDate,
      when: describeEventDate(f.eventDate, f.dateText),
      title: f.title,
      description: f.summary,
      tone: ADVERSE.test(f.title) ? "bad" : tone,
      label,
      category: f.category,
      completed: false,
      past: isPast(f.eventDate),
      anchor: usable(f),
    });
  }

  for (const e of ws.timelineEntries ?? []) {
    if (e.kind !== "event" || !e.eventDate || e.status === "declined" || isPlaceholder(e.title)) continue;
    items.push({
      key: `entry-${e.id}`,
      kind: "added",
      sourceId: e.id,
      date: e.eventDate,
      when: describeEventDate(e.eventDate, e.dateText),
      title: e.title,
      description: e.description,
      tone: "event",
      label: e.status === "accepted" ? "Added event" : "Added, not yet verified",
      completed: false,
      past: isPast(e.eventDate),
      editable: audience === "counsel" || e.createdByUserId === userId,
      entry: e,
    });
  }

  const deadlines = (ws.deadlines ?? []).filter(
    (d) =>
      d.suggestionStatus !== "declined" &&
      (audience === "client" || d.entryType !== "client_personal")
  );
  const { hardDeadlineDate, hardDeadlineReason } = ws.matter;
  if (hardDeadlineDate && !ws.deadlines?.some((d) => d.dueDate === hardDeadlineDate)) {
    items.push({
      key: "hard-deadline",
      kind: "deadline",
      sourceId: "hard-deadline",
      date: hardDeadlineDate,
      when: describeEventDate(hardDeadlineDate),
      title: hardDeadlineReason || "Date reported when the case was opened",
      description: "",
      source: "Reported when the case was opened. Not confirmed yet.",
      tone: "deadline",
      label: "Date to confirm",
      completed: false,
      past: isPast(hardDeadlineDate),
    });
  }
  for (const d of deadlines) {
    const court = d.kind === "hearing" || d.kind === "filing";
    const own = d.entryType === "client_personal";
    const suggested = d.suggestionStatus === "pending_review";
    items.push({
      key: `deadline-${d.id}`,
      kind: own ? "task" : "deadline",
      sourceId: d.id,
      date: d.dueDate,
      when: describeEventDate(d.dueDate),
      title: d.title,
      description: d.description ?? "",
      standing: deadlineStanding(d, now),
      source: own
        ? undefined
        : d.basis?.maybeMet
          ? `${d.basis.source} Another record suggests this was already done.`
          : d.basis?.source,
      tone: own ? "task" : court ? "court" : "deadline",
      label: suggested
        ? audience === "client"
          ? "Date you suggested"
          : "Suggested by the client"
        : own
          ? "Your reminder"
          : !d.basis?.confirmed
            ? "Date to confirm"
            : court
              ? "Court date"
              : "Deadline",
      completed: d.completed,
      past: isPast(d.dueDate),
      editable:
        audience === "client" ? canClientEditDeadline(d, userId) : !suggested,
      action: audience === "counsel" && !own && (suggested || !d.basis?.confirmed) ? "review" : undefined,
    });
  }

  if (audience === "client") {
    for (const s of resolveClientNextSteps(ws)) {
      if (!s.dueDate || items.some((i) => i.date === s.dueDate && i.title === s.title)) continue;
      items.push({
        key: `step-${s.id}`,
        kind: "task",
        sourceId: s.id,
        date: s.dueDate,
        when: describeEventDate(s.dueDate),
        title: s.title,
        description: s.whyItMatters,
        tone: "task",
        label: "To do",
        completed: Boolean(s.completed),
        past: isPast(s.dueDate),
        ...stepAction(s),
      });
    }
  }

  for (const w of ws.workItems ?? []) {
    if (!w.dueDate) continue;
    items.push({
      key: `work-${w.id}`,
      kind: "request",
      sourceId: w.id,
      date: w.dueDate,
      when: describeEventDate(w.dueDate),
      title: w.title,
      description: w.detail,
      tone: "task",
      label: workStatusLabel(w, now),
      completed: w.status === "completed",
      past: isPast(w.dueDate),
      progress: w.uploads?.message,
      action: audience === "client" ? requestAction(w) : "review",
    });
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

/** A step that asks for a file is settled by the file, so it can't be ticked off. */
const stepAction = (s: ClientNextStep) =>
  needsUpload(s)
    ? { action: "upload" as const, progress: s.uploads?.message }
    : { editable: true };

export function requestAction(w: WorkItem): "upload" | "steve" {
  return w.kind === "missing_documents" || w.kind === "signature" ? "upload" : "steve";
}

/** Open things to do that have no date, so they can't be placed on the path. */
export function undatedTasks(ws: MatterWorkspace, audience: CaseAudience): TimelineItem[] {
  const base = { date: "", when: "", tone: "task" as const, completed: false, past: false };
  const items: TimelineItem[] = [];
  if (audience === "client") {
    for (const s of resolveClientNextSteps(ws)) {
      if (s.dueDate || s.id === "step-answer-questions") continue;
      items.push({
        ...base,
        key: `step-${s.id}`,
        kind: "task",
        sourceId: s.id,
        title: s.title,
        description: s.whyItMatters,
        label: "To do",
        completed: Boolean(s.completed),
        ...stepAction(s),
      });
    }
  }
  for (const w of ws.workItems ?? []) {
    if (w.dueDate || (audience === "client" && w.status === "awaiting_attorney")) continue;
    items.push({
      ...base,
      key: `work-${w.id}`,
      kind: "request",
      sourceId: w.id,
      title: w.title,
      description: w.detail,
      label: workStatusLabel(w),
      completed: w.status === "completed",
      progress: w.uploads?.message,
      action: audience === "client" ? requestAction(w) : "review",
    });
  }
  return items.sort((a, b) => Number(a.completed) - Number(b.completed));
}

/**
 * What still has to be done: dated things in date order, then the rest. A
 * client sees only their own part here. Case deadlines are the firm's to meet.
 */
export function openTasks(
  ws: MatterWorkspace,
  options: { audience: CaseAudience; userId: string; now?: Date }
): TimelineItem[] {
  return [
    ...buildTimeline(ws, options).filter(
      (i) => i.kind === "task" || i.kind === "request" || (i.kind === "deadline" && options.audience === "counsel")
    ),
    ...undatedTasks(ws, options.audience),
  ].filter((i) => !i.completed);
}

/** Confirmed dates still to come, which the legal team looks after. */
export function firmDates(ws: MatterWorkspace, options: { userId: string; now?: Date }): TimelineItem[] {
  return buildTimeline(ws, { ...options, audience: "client" }).filter(
    (i) => i.kind === "deadline" && !i.completed && !i.past && i.label !== "Date to confirm" && i.label !== "Date you suggested"
  );
}

/** Only a confirmed date, or one the legal team set on a request, can be late. */
export function dueState(item: Pick<TimelineItem, "completed" | "standing" | "label">): DueStanding | undefined {
  if (item.completed) return undefined;
  return item.standing ?? (item.label === "Overdue" ? "late" : undefined);
}

export const DUE_WORD: Record<DueStanding, string> = { urgent: "Urgent", late: "Past due" };

export function workStatusLabel(w: WorkItem, now: Date = new Date()): string {
  // The date was set by the legal team. Once the reply is in, nobody is late.
  if (w.status === "pending" || w.status === "awaiting_client") {
    if (w.dueDate && isFullDate(w.dueDate) && (daysUntil(w.dueDate, now) ?? 0) < 0) return "Overdue";
  }
  return {
    pending: "Pending",
    in_progress: "In Progress",
    awaiting_client: "Awaiting Client",
    awaiting_attorney: "Awaiting Attorney",
    completed: "Completed",
  }[w.status];
}
