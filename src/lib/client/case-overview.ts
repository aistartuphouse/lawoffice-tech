/**
 * Pure helpers that turn a client's workspace into what the case overview shows.
 *
 * Everything here is derived from records the client is allowed to see. The
 * attorney strategy plan (`matter.legalPlan`) is stripped from client responses
 * on purpose, so leverage and gaps come from the dispute elements, verified
 * facts and open inconsistencies instead.
 */
import type {
  ClientStepPriority,
  ExtractedFact,
  Matter,
  MatterDeadline,
  MatterWorkspace,
  SourceQuoteAnchor,
} from "@/lib/domain/types";
import { resolveClientNextSteps } from "@/lib/pipeline/client-steps";

/* ---------- Dates ---------- */

function parseIsoDay(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whole days from today to a YYYY-MM-DD date; negative when it has passed. */
export function daysUntil(iso: string, now: Date = new Date()): number | null {
  const parts = parseIsoDay(iso);
  if (!parts) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const target = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((target - today) / 86_400_000);
}

/** "Jan 8" for this year, "Jan 8, 2027" otherwise. Unparseable input is returned as is. */
export function formatDay(
  iso: string,
  options: { alwaysYear?: boolean; now?: Date } = {}
): string {
  const parts = parseIsoDay(iso);
  if (!parts) return iso;
  const now = options.now ?? new Date();
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString(
    "en-US",
    {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      ...(options.alwaysYear || parts[0] !== now.getFullYear()
        ? { year: "numeric" }
        : {}),
    }
  );
}

/** "Updated today", "Updated yesterday" or "Updated March 10, 2026" from a timestamp. */
export function formatUpdated(timestamp: string, now: Date = new Date()): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "Update date unavailable";
  const startOfDay = (x: Date) =>
    Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diff === 0) return "Updated today";
  if (diff === 1) return "Updated yesterday";
  return `Updated ${d.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  })}`;
}

export function formatUsd(cents?: number): string | null {
  if (cents === undefined || cents === null) return null;
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Short reference derived from the record id; there is no court/docket number on file. */
export function caseReference(matterId: string): string {
  return matterId.replace(/[^a-z0-9]/gi, "").slice(-8).toUpperCase();
}

/** Placeholder intake values mean "not known yet", not a real party or place. */
export function knownValue(value?: string): string | undefined {
  const v = value?.trim();
  if (!v || /^to be determined$/i.test(v) || /pending scan/i.test(v)) return undefined;
  return v;
}

export function caseSummaryText(matter: Matter): string {
  const written = matter.clientSummary.trim();
  if (written) return written;
  const opposing = knownValue(matter.opposingParty);
  const place = knownValue(matter.jurisdiction);
  return `${matter.disputeType || "Dispute"}${opposing ? ` with ${opposing}` : ""}${
    place ? ` in ${place}` : ""
  }.`;
}

/* ---------- Facts ---------- */

/** Facts a client should see: nothing rejected, and no unverified AI guesses. */
export function clientVisibleFacts(facts: ExtractedFact[]): ExtractedFact[] {
  return facts.filter(
    (f) =>
      f.verificationStatus !== "attorney_rejected" &&
      f.verificationStatus !== "unverified_inference"
  );
}

export function datedFacts(
  facts: ExtractedFact[],
  order: "asc" | "desc" = "asc"
): ExtractedFact[] {
  return facts
    .filter((f) => Boolean(f.eventDate))
    .sort((a, b) => {
      const cmp = (a.eventDate || "").localeCompare(b.eventDate || "");
      return order === "asc" ? cmp : -cmp;
    });
}

/* ---------- Case strength ---------- */

export interface CaseStrength {
  supported: number;
  partial: number;
  missing: number;
  total: number;
}

/**
 * How much of the dispute is backed by records, as counted from the assessed
 * elements. Returns null when nothing has been assessed: we never invent a score.
 */
export function getCaseStrength(ws: MatterWorkspace): CaseStrength | null {
  const total = ws.elements.length;
  if (total === 0) return null;
  const supported = ws.elements.filter((e) => e.status === "supported").length;
  const partial = ws.elements.filter(
    (e) => e.status === "partial_or_disputed"
  ).length;
  return {
    supported,
    partial,
    missing: total - supported - partial,
    total,
  };
}

/* ---------- Leverage ---------- */

export interface LeverageItem {
  key: string;
  title: string;
  detail: string;
  anchor?: SourceQuoteAnchor;
}

function elementTitle(label: string): string {
  return label.replace(/^\s*\d+[.)]\s*/, "").trim() || label;
}

function usableAnchor(fact?: ExtractedFact): SourceQuoteAnchor | undefined {
  return fact?.anchor && fact.anchor.matchConfidence !== "none"
    ? fact.anchor
    : undefined;
}

const LEVERAGE_CATEGORIES = new Set<ExtractedFact["category"]>([
  "contract_term",
  "signature",
  "notice",
  "payment",
  "damages",
]);

/**
 * Strongest supporting evidence. The assessed elements describe the claimant's
 * case, so a "supported" element only counts as leverage when the client is the
 * claimant. Everyone else sees confirmed, source-quoted records.
 */
export function getLeverage(ws: MatterWorkspace): LeverageItem[] {
  const facts = clientVisibleFacts(ws.facts);
  const factById = new Map(facts.map((f) => [f.id, f]));
  const items: LeverageItem[] = [];
  const usedFactIds = new Set<string>();

  if (ws.matter.clientRole?.role === "plaintiff") {
    for (const el of ws.elements) {
      if (el.status !== "supported") continue;
      const support = el.supportingFactIds
        .map((id) => factById.get(id))
        .filter((f): f is ExtractedFact => Boolean(f));
      const cited = support.find((f) => usableAnchor(f));
      if (cited) usedFactIds.add(cited.id);
      items.push({
        key: `element-${el.id}`,
        title: elementTitle(el.label),
        detail: el.summary,
        anchor: usableAnchor(cited),
      });
    }
  }

  const rank = (f: ExtractedFact) =>
    f.verificationStatus === "attorney_approved" ? 0 : 1;
  const confirmed = facts
    .filter(
      (f) =>
        !usedFactIds.has(f.id) &&
        LEVERAGE_CATEGORIES.has(f.category) &&
        (f.verificationStatus === "attorney_approved" ||
          (f.verificationStatus === "verified_quote" && usableAnchor(f)))
    )
    .sort((a, b) => rank(a) - rank(b));
  for (const f of confirmed) {
    items.push({
      key: `fact-${f.id}`,
      title: f.title,
      detail: f.summary,
      anchor: usableAnchor(f),
    });
  }
  return items;
}

/* ---------- Vulnerabilities ---------- */

export interface VulnerabilityItem {
  key: string;
  title: string;
  detail: string;
  severity: "critical" | "warning";
  /** Set when a passage shows the problem; otherwise the fix is uploading records. */
  anchor?: SourceQuoteAnchor;
  uploadLabel?: string;
}

export function getVulnerabilities(ws: MatterWorkspace): VulnerabilityItem[] {
  const facts = clientVisibleFacts(ws.facts);
  const factById = new Map(facts.map((f) => [f.id, f]));
  const items: VulnerabilityItem[] = [];

  for (const c of ws.contradictions) {
    if (c.resolved || c.severity === "info") continue;
    items.push({
      key: `contradiction-${c.id}`,
      title: c.title,
      detail: c.description,
      severity: c.severity,
      anchor: c.relatedFactIds
        .map((id) => usableAnchor(factById.get(id)))
        .find(Boolean),
    });
  }

  // A gap in the claimant's proof is not a weakness for the party defending.
  if (ws.matter.clientRole?.role !== "defendant") {
    for (const el of ws.elements) {
      if (el.status === "supported") continue;
      const label = elementTitle(el.label);
      if (el.missingDetails.length === 0) {
        items.push({
          key: `element-${el.id}`,
          title: label,
          detail: el.summary,
          severity: "warning",
          uploadLabel: "Upload records",
        });
      }
      el.missingDetails.forEach((missing, idx) =>
        items.push({
          key: `element-${el.id}-${idx}`,
          title: missing,
          detail: `Would help support: ${label}.`,
          severity: "warning",
          uploadLabel: "Upload missing records",
        })
      );
    }
  }

  for (const d of ws.documents) {
    const unreadable =
      d.ingestionStatus === "corrupt_unreadable" ||
      d.ingestionStatus === "ocr_needed" ||
      d.ingestionStatus === "unsupported";
    if (!unreadable && !d.unreadablePages?.length) continue;
    items.push({
      key: `document-${d.id}`,
      title: `${d.filename} is hard to read`,
      detail: unreadable
        ? "We could not read this file, so nothing in it counts toward your case yet."
        : `Page${d.unreadablePages!.length === 1 ? "" : "s"} ${d.unreadablePages!.join(", ")} could not be read.`,
      severity: "warning",
      uploadLabel: "Upload a clearer copy",
    });
  }

  const unbacked = facts.filter(
    (f) =>
      f.sourceType === "client_narrative" &&
      f.verificationStatus === "client_claim_unverified"
  ).length;
  if (unbacked > 0) {
    items.push({
      key: "unbacked-statements",
      title:
        unbacked === 1
          ? "1 statement has no supporting document"
          : `${unbacked} statements have no supporting document`,
      detail: "Emails, invoices or signed records that back up what you told us would help.",
      severity: "warning",
      uploadLabel: "Upload records",
    });
  }

  return items.sort(
    (a, b) =>
      (a.severity === "critical" ? 0 : 1) - (b.severity === "critical" ? 0 : 1)
  );
}

/* ---------- Tasks & deadlines ---------- */

export type TaskUrgency = "overdue" | "today" | "soon" | "upcoming" | "none";
export type TaskAction = "answer" | "upload" | "calendar" | "steps";

export interface ClientTask {
  key: string;
  kind: "question" | "step" | "deadline";
  sourceId: string;
  title: string;
  detail?: string;
  dueDate?: string;
  urgency: TaskUrgency;
  completed: boolean;
  /** Clients can tick off their own steps and dates, never counsel's deadlines. */
  canComplete: boolean;
  awaitingReview: boolean;
  priority: ClientStepPriority;
  action: TaskAction;
}

export function taskUrgency(dueDate?: string, now?: Date): TaskUrgency {
  const days = dueDate ? daysUntil(dueDate, now) : null;
  if (days === null) return "none";
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  return days <= 7 ? "soon" : "upcoming";
}

export function canClientEditDeadline(
  d: MatterDeadline,
  currentUserId: string
): boolean {
  const own = !d.createdByUserId || d.createdByUserId === currentUserId;
  return (
    own &&
    (d.entryType === "client_personal" ||
      (d.entryType === "client_suggestion" &&
        d.suggestionStatus === "pending_review"))
  );
}

const STEP_PRIORITY_RANK: Record<ClientStepPriority, number> = {
  immediate: 0,
  this_week: 1,
  before_filing: 2,
  ongoing: 3,
};

export function getClientTasks(
  ws: MatterWorkspace,
  currentUserId: string,
  now: Date = new Date()
): ClientTask[] {
  const tasks: ClientTask[] = [];
  const pending = ws.questions.filter((q) => q.status === "pending");
  const deadlines = (ws.deadlines || []).filter(
    (d) =>
      !(d.entryType === "client_suggestion" && d.suggestionStatus === "declined")
  );

  if (pending.length > 0) {
    tasks.push({
      key: "questions",
      kind: "question",
      sourceId: "questions",
      title:
        pending.length === 1
          ? "Answer a question from your legal team"
          : `Answer ${pending.length} questions from your legal team`,
      detail: pending[0].question,
      urgency: "none",
      completed: false,
      canComplete: false,
      awaitingReview: false,
      priority: "immediate",
      action: "answer",
    });
  }

  for (const d of deadlines) {
    tasks.push({
      key: `deadline-${d.id}`,
      kind: "deadline",
      sourceId: d.id,
      title: d.title,
      detail: d.description,
      dueDate: d.dueDate,
      urgency: taskUrgency(d.dueDate, now),
      completed: d.completed,
      canComplete: canClientEditDeadline(d, currentUserId),
      awaitingReview:
        d.entryType === "client_suggestion" &&
        d.suggestionStatus === "pending_review",
      priority: d.priority === "critical" ? "immediate" : "this_week",
      action: "calendar",
    });
  }

  for (const s of resolveClientNextSteps(ws)) {
    // These two steps restate the question and deadline rows above.
    if (s.id === "step-answer-questions" && pending.length > 0) continue;
    if (
      s.id === "step-deadline-watch" &&
      deadlines.some((d) => d.dueDate === s.dueDate)
    ) {
      continue;
    }
    tasks.push({
      key: `step-${s.id}`,
      kind: "step",
      sourceId: s.id,
      title: s.title,
      detail: s.whyItMatters,
      dueDate: s.dueDate,
      urgency: taskUrgency(s.dueDate, now),
      completed: Boolean(s.completed),
      canComplete: true,
      awaitingReview: false,
      priority: s.priority,
      action: s.category === "documentation" ? "upload" : "steps",
    });
  }

  const group = (t: ClientTask) => {
    if (t.completed) return 9;
    if (t.urgency === "overdue") return 0;
    if (t.urgency === "today" || t.urgency === "soon") return 1;
    if (t.kind === "question") return 2;
    return t.dueDate ? 3 : 4;
  };
  return tasks.sort(
    (a, b) =>
      group(a) - group(b) ||
      (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
      STEP_PRIORITY_RANK[a.priority] - STEP_PRIORITY_RANK[b.priority]
  );
}

/* ---------- Action required ---------- */

export interface RequiredAction {
  tone: "bad" | "warn";
  message: string;
  task: ClientTask;
  /** Other tasks that also need attention now. */
  moreCount: number;
}

/** The one thing the client most needs to do now, or null when nothing is pressing. */
export function getRequiredAction(
  tasks: ClientTask[],
  now: Date = new Date()
): RequiredAction | null {
  const pressing = tasks.filter((t) => {
    if (t.completed || t.awaitingReview) return false;
    if (t.kind === "question") return true;
    const days = t.dueDate ? daysUntil(t.dueDate, now) : null;
    if (days === null) return false;
    return days <= (t.kind === "step" && t.priority === "immediate" ? 30 : 14);
  });
  const task = pressing[0];
  if (!task) return null;

  const due = task.dueDate ? formatDay(task.dueDate, { now }) : "";
  const message =
    task.kind === "question"
      ? `${task.title}: “${task.detail}”`
      : task.urgency === "overdue"
      ? `${task.title} was due ${due}.`
      : task.urgency === "today"
      ? `${task.title} is due today.`
      : `${task.title} is due by ${due}.`;
  return {
    tone:
      task.urgency === "overdue" || task.urgency === "today" ? "bad" : "warn",
    message,
    task,
    moreCount: pressing.length - 1,
  };
}
