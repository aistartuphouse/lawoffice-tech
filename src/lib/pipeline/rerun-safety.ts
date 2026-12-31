/**
 * Rules that keep human work intact when the AI analysis runs again.
 *
 * Every run produces brand-new facts, questions and alerts. Without these
 * rules a re-run (any new upload, "Re-Run AI", or a per-document retry) would
 * erase attorney approvals/rejections, attorney notes, client answers and
 * resolved alerts, and could undo a stage decision made while it was running.
 */
import type {
  ClarificationQuestion,
  ContradictionFlag,
  ExtractedFact,
  MatterStage,
  VerificationStatus,
} from "@/lib/domain/types";

const REVIEWER_STATUSES = new Set<VerificationStatus>([
  "attorney_approved",
  "attorney_rejected",
  "needs_client_clarification",
]);

/** Notes the pipeline writes itself; these don't mean a person reviewed it. */
const SYSTEM_NOTE_PREFIXES = [
  "Quote locator could not verify",
  "Quote includes text the scan flagged",
];

export const ATTORNEY_QUESTION_REASON_PREFIX =
  "Flagged by attorney during verification";

/** Alert titles the pipeline uses for its own status; never carried over. */
export const SYSTEM_ALERT_TITLES = [
  "Task Could Not Be Completed",
  "AI Analysis Pending",
  "AI Analysis Failed",
  "AI Analysis Interrupted",
  "Documents Could Not Be Read",
];

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

export function isHumanReviewed(f: ExtractedFact): boolean {
  if (REVIEWER_STATUSES.has(f.verificationStatus)) return true;
  const note = f.attorneyNote?.trim();
  return Boolean(note) && !SYSTEM_NOTE_PREFIXES.some((p) => note!.startsWith(p));
}

function quoteKey(f: ExtractedFact): string | null {
  const q = f.anchor?.verbatimQuote?.trim();
  if (!f.anchor || !q) return null;
  return `${f.anchor.documentId}|${f.anchor.pageNumber}|${norm(q)}`;
}

function titleKey(f: ExtractedFact): string {
  return `${f.category}|${norm(f.title)}`;
}

export interface CarryOverInput {
  previousFacts: ExtractedFact[];
  previousQuestions: ClarificationQuestion[];
  previousContradictions: ContradictionFlag[];
  facts: ExtractedFact[];
  contradictions: ContradictionFlag[];
  questions: ClarificationQuestion[];
}

export interface CarryOverResult {
  facts: ExtractedFact[];
  contradictions: ContradictionFlag[];
  questions: ClarificationQuestion[];
}

/**
 * Merge the human review from the previous analysis into a fresh one.
 *
 * - A new fact that matches a reviewed old fact (same quote on the same page,
 *   else same category + title) takes over its status, summary and note.
 * - Reviewed old facts with no match are kept as they were, except rejected
 *   ones, so an approval is never silently lost.
 * - Answered questions and attorney-written questions are kept, re-pointed at
 *   the matching new fact; new AI questions repeating one of them are dropped.
 * - A new alert whose title matches a resolved old alert stays resolved.
 */
export function carryOverHumanReview(input: CarryOverInput): CarryOverResult {
  const reviewed = input.previousFacts.filter(isHumanReviewed);
  const byQuote = new Map<string, ExtractedFact>();
  const byTitle = new Map<string, ExtractedFact>();
  for (const f of reviewed) {
    const qk = quoteKey(f);
    if (qk && !byQuote.has(qk)) byQuote.set(qk, f);
    const tk = titleKey(f);
    if (!byTitle.has(tk)) byTitle.set(tk, f);
  }

  const used = new Set<string>();
  const idMap = new Map<string, string>(); // old fact id -> new fact id

  const facts = input.facts.map((nf) => {
    const qk = quoteKey(nf);
    let old = qk ? byQuote.get(qk) : undefined;
    if (old && used.has(old.id)) old = undefined;
    if (!old) {
      const candidate = byTitle.get(titleKey(nf));
      if (candidate && !used.has(candidate.id)) old = candidate;
    }
    if (!old) return nf;
    used.add(old.id);
    idMap.set(old.id, nf.id);
    return {
      ...nf,
      // An approval covers the finding as counsel left it, corrections included.
      ...(old.verificationStatus === "attorney_approved" && {
        title: old.title,
        eventDate: old.eventDate,
        amountCents: old.amountCents,
      }),
      verificationStatus: old.verificationStatus,
      summary: old.summary,
      attorneyNote: old.attorneyNote,
    };
  });

  for (const old of reviewed) {
    if (used.has(old.id) || old.verificationStatus === "attorney_rejected") continue;
    facts.push(old);
    idMap.set(old.id, old.id);
  }

  const keptQuestions = input.previousQuestions
    .filter(
      (q) =>
        q.status === "answered" ||
        q.reason.startsWith(ATTORNEY_QUESTION_REASON_PREFIX)
    )
    .map((q) => ({
      ...q,
      relatedFactId: q.relatedFactId ? idMap.get(q.relatedFactId) : undefined,
    }));
  const keptQuestionText = new Set(keptQuestions.map((q) => norm(q.question)));
  const questions = [
    ...keptQuestions,
    ...input.questions.filter((q) => !keptQuestionText.has(norm(q.question))),
  ];

  const resolvedTitles = new Set(
    input.previousContradictions
      .filter((c) => c.resolved && !SYSTEM_ALERT_TITLES.includes(c.title))
      .map((c) => norm(c.title))
  );
  const contradictions = input.contradictions.map((c) =>
    resolvedTitles.has(norm(c.title)) ? { ...c, resolved: true } : c
  );

  return { facts, contradictions, questions };
}

/** Stages the pipeline must never move a case out of. */
const PINNED_STAGES = new Set<MatterStage>([
  "escalated_urgent",
  "conflict_review",
  "accepted",
  "declined",
]);

/**
 * The stage a case should have once an analysis run finishes.
 * `stageAtStart` is the stage when the run began; `currentStage` is the stage
 * now. If someone changed it during the run, their decision wins.
 */
export function stageAfterAnalysis(
  stageAtStart: MatterStage,
  currentStage: MatterStage,
  target: MatterStage
): MatterStage {
  if (currentStage !== stageAtStart) return currentStage;
  if (PINNED_STAGES.has(currentStage)) return currentStage;
  return target;
}
