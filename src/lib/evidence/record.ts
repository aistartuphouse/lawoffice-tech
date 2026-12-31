/*
 * Holds everything the case shows against its record, every time it is read.
 * Work saved before these checks existed, or before a file was replaced, goes
 * through them too. Nothing is deleted: counsel gets the original words in
 * `claimReview`, and everyone else sees only what the record bears out.
 */
import type {
  ClaimReviewItem,
  DisputeElementAssessment,
  DocumentPage,
  ExtractedFact,
  LegalStrategyPlan,
  MatterWorkspace,
  UploadedDocument,
} from "@/lib/domain/types";
import { verifyQuoteAnchor } from "@/lib/pipeline/provenance";
import {
  findUnsupported,
  markUnsupported,
  prepareMaterial,
  withoutUnsupported,
  type ClaimKind,
  type Material,
  type UnsupportedClaim,
} from "./claims";
import { findDates, groundDate, parseEventDate } from "./dates";
import { deadlineBasis, setsDeadline } from "./deadlines";

type Pages = Record<string, DocumentPage[]>;

const readableText = (pages: DocumentPage[] = []) =>
  pages.filter((p) => p.readabilityStatus !== "unreadable").map((p) => p.textContent).join("\n");

const KIND_WORD: Record<ClaimKind, string> = {
  date: "date",
  title: "document",
  quote: "quotation",
  amount: "amount",
  docket: "case number",
};

const problemOf = (c: UnsupportedClaim) => `The record does not show this ${KIND_WORD[c.kind]}: ${c.text}`;

export interface RecordContext {
  documents: UploadedDocument[];
  pagesByDocument: Pages;
  materialFor: (documentId: string) => Material;
  replaced: Set<string>;
}

export function recordContext(documents: UploadedDocument[], pagesByDocument: Pages): RecordContext {
  const cache = new Map<string, Material>();
  return {
    documents,
    pagesByDocument,
    replaced: new Set(documents.map((d) => d.replacesDocumentId).filter((id): id is string => Boolean(id))),
    materialFor(documentId) {
      let m = cache.get(documentId);
      if (!m) {
        const doc = documents.find((d) => d.id === documentId);
        m = prepareMaterial(doc?.filename, readableText(pagesByDocument[documentId]));
        cache.set(documentId, m);
      }
      return m;
    },
  };
}

/**
 * A finding as far as its source supports it. The quotation is looked up again,
 * the date is cut back to what the passage says, and any sentence with a date,
 * title, quotation or amount the file doesn't contain is left out.
 */
export function groundFact(fact: ExtractedFact, ctx: RecordContext): ExtractedFact {
  if (fact.sourceType !== "primary_document") return fact;
  const human = fact.verificationStatus === "attorney_approved" || fact.verificationStatus === "attorney_rejected";
  const issues: string[] = [];
  let next: ExtractedFact = { ...fact };

  if (fact.anchor && fact.anchor.matchConfidence !== "none") {
    const { documentId, verbatimQuote, pageNumber, charStart, charEnd } = fact.anchor;
    const page = ctx.pagesByDocument[documentId]?.find((p) => p.pageNumber === pageNumber);
    if (!page || page.readabilityStatus === "unreadable" || page.textContent.slice(charStart, charEnd) !== verbatimQuote) {
      const found = verifyQuoteAnchor(
        { documentId, preferredPage: pageNumber, verbatimQuote },
        ctx.documents,
        ctx.pagesByDocument
      );
      if (found.matchConfidence === "none") {
        issues.push("The passage this rests on is no longer in the file.");
        next.stale = true;
        next.anchor = undefined;
        if (!human) next.verificationStatus = "unverified_inference";
      } else {
        next.anchor = found;
      }
    }
    if (ctx.replaced.has(documentId)) {
      issues.push("The file this rests on has a newer version.");
      next.stale = true;
    }
  }
  // An attorney's decision stands. They are only told that the source changed.
  if (human) return issues.length ? { ...next, issues } : next;
  if (!next.anchor || next.anchor.matchConfidence === "none") {
    // Nothing backs the finding, so nothing backs its date.
    if (next.eventDate) issues.push("No source was found for this date.");
    return { ...next, eventDate: undefined, ...(issues.length && { issues }) };
  }

  const anchor = next.anchor;
  const pageText = ctx.pagesByDocument[anchor.documentId]?.find((p) => p.pageNumber === anchor.pageNumber)?.textContent ?? "";
  const dated = groundDate(fact.eventDate, anchor.verbatimQuote, pageText);
  const claimed = parseEventDate(fact.eventDate);
  const wrongDate =
    claimed?.day && (dated.support === "reduced" || dated.support === "conflict" || dated.support === "none") && !dated.date?.match(/-\d{2}-/)
      ? claimed
      : null;
  if (fact.eventDate && dated.date !== fact.eventDate.slice(0, dated.date?.length ?? 0)) {
    issues.push("The date given at first was not in the source.");
  } else if (wrongDate) {
    issues.push(
      dated.dateText
        ? `The source only says "${dated.dateText}", so no exact day is shown.`
        : dated.support === "conflict"
          ? "The quoted passage gives a different date."
          : "No source was found for this date."
    );
  }
  next = { ...next, eventDate: dated.date, dateText: dated.dateText };

  const material = ctx.materialFor(anchor.documentId);
  const statesWrongDate = (text: string) =>
    Boolean(wrongDate) &&
    findDates(text).some(
      (d) => d.day === wrongDate!.day && d.month === wrongDate!.month && (d.year === undefined || d.year === wrongDate!.year)
    );

  const titleProblems = findUnsupported(fact.title, material, { titles: "all" });
  if (titleProblems.length > 0 || statesWrongDate(fact.title)) {
    issues.push(...titleProblems.map(problemOf));
    // The name of the finding is itself unsupported, so the finding is only a guess.
    next.verificationStatus = "unverified_inference";
  }
  const cleaned = withoutUnsupported(fact.summary, material, { titles: "all" });
  issues.push(...cleaned.removed.map(problemOf));
  let summary = cleaned.text;
  if (statesWrongDate(summary)) summary = "";
  next.summary = summary || (fact.summary.trim() ? `The file says: "${anchor.verbatimQuote}"` : "");
  return issues.length ? { ...next, issues: [...new Set(issues)] } : next;
}

/** A part of the case is only backed when a checked passage backs it. */
export function groundElement(e: DisputeElementAssessment, facts: Map<string, ExtractedFact>): DisputeElementAssessment {
  if (e.status === "missing_evidence") return e;
  const support = e.supportingFactIds.map((id) => facts.get(id)).filter((f): f is ExtractedFact => Boolean(f));
  const solid = support.some(
    (f) =>
      !f.stale &&
      (f.verificationStatus === "attorney_approved" ||
        (f.verificationStatus === "verified_quote" && f.anchor && f.anchor.matchConfidence !== "none"))
  );
  if (solid) return e;
  const some = support.some((f) => f.verificationStatus !== "attorney_rejected");
  return { ...e, status: some ? "partial_or_disputed" : "missing_evidence" };
}

/** Everything on the case that a person or a file actually said. */
export const caseMaterial = (ws: MatterWorkspace): Material => prepareMaterial(caseText(ws));

export function caseText(ws: MatterWorkspace): string {
  const { matter } = ws;
  return [
    ...ws.documents.map((d) => d.filename),
    ...ws.documents.map((d) => readableText(ws.pagesByDocument[d.id])),
    matter.title,
    matter.clientName,
    matter.opposingParty,
    matter.opposingAliases?.join("\n"),
    matter.clientSummary,
    matter.courtName,
    matter.docketNumber,
    matter.hardDeadlineDate,
    matter.hardDeadlineReason,
    matter.claimedAmountCents !== undefined ? `$${(matter.claimedAmountCents / 100).toFixed(2)}` : "",
    ...ws.questions.map((q) => q.clientAnswer),
    ...(ws.clientStatements ?? []).map((s) => s.response),
    ...(ws.timelineEntries ?? [])
      .filter((e) => e.status !== "declined")
      .flatMap((e) => [e.title, e.description, e.eventDate]),
    ...(ws.deadlines ?? []).filter((d) => d.source === "user").flatMap((d) => [d.title, d.description, d.dueDate]),
    ...ws.facts
      .filter((f) => f.verificationStatus === "attorney_approved")
      .flatMap((f) => [f.title, f.summary, f.eventDate]),
  ]
    .filter(Boolean)
    .join("\n");
}

/** A person or company is named only if the record names them. "Their bank" is fine. */
const namesAreKnown = (text: string, material: Material) =>
  (text.match(/\b[A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*)*/g) ?? []).every(
    (name, i) => material.flat.includes(name.toLowerCase()) || (i === 0 && text.startsWith(name) && !name.includes(" "))
  );

/** Applies every check above to a workspace as it was saved. */
export function groundWorkspace(ws: MatterWorkspace): MatterWorkspace {
  const ctx = recordContext(ws.documents, ws.pagesByDocument);
  const review: ClaimReviewItem[] = [];
  const facts = ws.facts.map((f) => groundFact(f, ctx));
  facts.forEach((f, i) => {
    if (!f.issues?.length || f.verificationStatus === "attorney_rejected") return;
    const saved = ws.facts[i];
    review.push({
      id: `fact-${f.id}`,
      where: "fact",
      refId: f.id,
      label: saved.title,
      text: [saved.eventDate, saved.summary].filter(Boolean).join(": "),
      problems: f.issues,
    });
  });

  const material = caseMaterial({ ...ws, facts });
  const check = (where: ClaimReviewItem["where"], refId: string, label: string, text: string, mark = false) => {
    if (!text) return text;
    const bad = findUnsupported(text, material, { titles: "all" });
    if (bad.length === 0) return text;
    review.push({ id: `${where}-${refId}-${review.length}`, where, refId, label, text, problems: bad.map(problemOf) });
    return mark ? markUnsupported(text, material) : withoutUnsupported(text, material, { titles: "all" }).text;
  };

  const factById = new Map(facts.map((f) => [f.id, f]));
  const elements = ws.elements.map((e) => {
    const grounded = groundElement(e, factById);
    return {
      ...grounded,
      summary: check("element", e.id, e.label, e.summary),
      missingDetails: e.missingDetails.map((m) => check("element", e.id, e.label, m)).filter(Boolean),
    };
  });
  const contradictions = ws.contradictions.map((c) => ({
    ...c,
    title: check("flag", c.id, c.title, c.title, true),
    description: check("flag", c.id, c.title, c.description),
  }));
  const questions = ws.questions.map((q) =>
    q.status === "pending" && !q.reason.startsWith("Flagged by attorney")
      ? {
          ...q,
          question: check("question", q.id, "Question for the client", q.question, true),
          reason: check("question", q.id, "Question for the client", q.reason),
        }
      : q
  );

  const planText = (text: string) => check("plan", "plan", "Strategy plan", text);
  const plan = ws.matter.legalPlan;
  const legalPlan: LegalStrategyPlan | undefined = plan && {
    executiveThesis: planText(plan.executiveThesis),
    winningLeverage: plan.winningLeverage.map(planText).filter(Boolean),
    keyVulnerabilities: plan.keyVulnerabilities.map(planText).filter(Boolean),
    steps: plan.steps.map((s) => ({
      ...s,
      rationale: planText(s.rationale),
      actionItems: s.actionItems.map(planText).filter(Boolean),
    })),
  };
  const clientNextSteps = ws.matter.clientNextSteps?.map((s) => ({
    ...s,
    title: check("step", s.id, s.title, s.title, true),
    whyItMatters: check("step", s.id, s.title, s.whyItMatters),
    checklist: s.checklist.map((c) => check("step", s.id, s.title, c)).filter(Boolean),
    ...(s.evidence && {
      evidence: {
        ...s.evidence,
        disputedPoint: check("step", s.id, s.title, s.evidence.disputedPoint) || "An open point in the case",
        period: s.evidence.period && findUnsupported(s.evidence.period, material).length === 0 ? s.evidence.period : undefined,
        custodian: s.evidence.custodian && namesAreKnown(s.evidence.custodian, material) ? s.evidence.custodian : undefined,
      },
    }),
  }));

  const deadlines = ws.deadlines
    // A date found by the system stays only while its passage still sets it.
    ?.filter((d) => {
      if (d.source !== "ai" || d.confirmedAt) return true;
      const fact = d.relatedFactId ? factById.get(d.relatedFactId) : undefined;
      return Boolean(fact && setsDeadline(fact) && fact.eventDate?.slice(0, 10) === d.dueDate);
    })
    .map((d) => ({ ...d, basis: deadlineBasis(d, facts) }));

  return {
    ...ws,
    matter: { ...ws.matter, ...(legalPlan && { legalPlan }), ...(clientNextSteps && { clientNextSteps }) },
    facts,
    elements,
    contradictions,
    questions,
    deadlines,
    claimReview: review,
  };
}
