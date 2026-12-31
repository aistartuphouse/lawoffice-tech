/*
 * An attorney's assessment for the Likelihood of Success meter. Its number
 * replaces Steve's estimate (lib/assistant/likelihood-estimate.ts) only when an attorney has
 * weighed both sides against cited evidence, a second attorney has reviewed that
 * work, the record hasn't changed since, and the firm has validated the method.
 * Nothing here is worked out by AI,
 * by counting documents or by counting filings.
 */
import type {
  LikelihoodAssessment,
  LikelihoodFactor,
  LikelihoodView,
  MatterWorkspace,
} from "./types";
import { sourceVersion } from "./source-version";

export const LIKELIHOOD_METHOD = "attorney-judgment-v1";

export const LIKELIHOOD_LIMITS =
  "This is a legal team's estimate from the evidence so far. It isn't a promise, and it doesn't count files or filings.";

/** The method the firm has tested against past results, if any. */
export const validatedMethod = () => process.env.LIKELIHOOD_VALIDATED_METHOD?.trim() || null;

export function likelihoodView(ws: MatterWorkspace, assessment: LikelihoodAssessment | undefined): LikelihoodView {
  const outcome = assessment?.outcome;
  if (!assessment) {
    const anyBacked = ws.elements.some((e) => e.status !== "missing_evidence");
    return anyBacked
      ? { state: "awaiting", reason: "An attorney hasn't weighed both sides of this case yet." }
      : { state: "insufficient", reason: "No part of the case has documents behind it yet, so there is nothing to weigh." };
  }
  const base = { outcome, assessment };
  if (assessment.status === "returned") {
    return { ...base, state: "awaiting", reason: "The assessment is being revised." };
  }
  if (assessment.evidenceVersion !== sourceVersion(ws)) {
    return { ...base, state: "awaiting", stale: true, reason: "The record changed after the last assessment, so it needs another look." };
  }
  if (assessment.status !== "reviewed") {
    return { ...base, state: "awaiting", reason: "A second attorney is reviewing the assessment." };
  }
  if (validatedMethod() !== assessment.method) {
    return { ...base, state: "awaiting", reason: "The way this is scored hasn't been checked against past results yet." };
  }
  return {
    ...base,
    state: "ready",
    percent: assessment.percent,
    reason: LIKELIHOOD_LIMITS,
    reviewedByName: assessment.reviewedByName,
    reviewedAt: assessment.reviewedAt,
  };
}

/** What a client may see: the state and, when it is ready, the number. Never the working notes. */
export function likelihoodForClient(view: LikelihoodView | undefined): LikelihoodView | undefined {
  if (!view) return undefined;
  const { assessment: _hidden, ...rest } = view;
  void _hidden;
  return rest;
}

/** Checks what counsel entered. The same evidence can't be counted twice. */
export function readAssessment(
  body: Record<string, unknown>,
  ws: MatterWorkspace
): Pick<LikelihoodAssessment, "outcome" | "percent" | "factors" | "limitations"> | { error: string } {
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const outcome = text(body.outcome, 300);
  const limitations = text(body.limitations, 2000);
  if (outcome.length < 10) return { error: "Say which outcome is being assessed." };
  if (typeof body.percent !== "number" || !Number.isInteger(body.percent) || body.percent < 0 || body.percent > 100) {
    return { error: "Enter a whole number from 0 to 100." };
  }
  if (limitations.length < 10) return { error: "Say what could change this assessment." };

  const files = new Map(ws.documents.map((d) => [d.id, d.duplicateOfDocId ?? d.id]));
  const facts = new Map(ws.facts.map((f) => [f.id, f]));
  const used = new Set<string>();
  const factors: LikelihoodFactor[] = [];
  for (const raw of Array.isArray(body.factors) ? body.factors.slice(0, 40) : []) {
    const f = raw as Record<string, unknown>;
    const point = text(f.text, 500);
    if (!point) continue;
    if (f.side !== "client" && f.side !== "opposing") return { error: "Say which side each point helps." };
    const fact = typeof f.factId === "string" ? facts.get(f.factId) : undefined;
    const anchor = fact?.anchor;
    if (!fact || !anchor || anchor.matchConfidence === "none" || fact.stale || fact.verificationStatus === "attorney_rejected") {
      return { error: `Choose a checked source for "${point.slice(0, 80)}".` };
    }
    // The same passage in a second copy of a filing is the same evidence.
    const key = `${files.get(anchor.documentId) ?? anchor.documentId}|${anchor.verbatimQuote.toLowerCase().replace(/\W+/g, " ").trim()}`;
    if (used.has(key)) return { error: `"${point.slice(0, 80)}" rests on a passage that is already counted.` };
    used.add(key);
    factors.push({ side: f.side, text: point, factId: fact.id });
  }
  if (!factors.some((f) => f.side === "client") || !factors.some((f) => f.side === "opposing")) {
    return { error: "Weigh at least one point for each side." };
  }
  return { outcome, percent: body.percent, factors, limitations };
}
