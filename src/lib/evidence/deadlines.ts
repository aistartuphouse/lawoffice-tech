/*
 * Decides whether a dated passage sets a deadline. Most dates in a file record
 * something that happened. Only a passage that says something is due by a date
 * becomes a deadline, and only while nothing shows it was already met.
 */
import type { ExtractedFact, MatterDeadline } from "@/lib/domain/types";
import { splitSentences } from "./claims";
import { findDates, isFullDate, parseEventDate } from "./dates";

const DUE_BEFORE =
  /\b(?:by|before|until|no later than|not later than|on or before|prior to|ahead of|due(?: date)?(?: is| on| by)?|deadline(?: is| of| on| for [\w\s]{1,40}?(?: is)?)?|expires?(?: on)?|hearing(?: date)?(?: is| on| set for| scheduled for)?|cutoff(?: is| of)?)[\s:,-]*(?:the\s+)?$/i;
const DUE_AFTER = /^[\s,]*(?:deadline|due date|cutoff|cut-off|hearing|expiration)\b/i;
const DONE_VERB =
  "completed|reinstated|restored|resolved|signed|executed|sent|received|paid|delivered|filed|served|submitted|dated|issued|finished|satisfied|cured|occurred|approved|granted|returned|closed";
/** Something that was done, rather than something that must be done. */
const DONE = new RegExp(
  `(?<!\\b(?:not|never|be|to be|must be|shall be|is to be|unless|until|if|when|once)\\s)\\b(?:${DONE_VERB})\\b`,
  "i"
);

export type DateRole = "deadline" | "met" | "event" | "unclear";

/** What the passage says about this date. */
export function dateRole(quote: string, date: string): DateRole {
  const d = parseEventDate(date);
  if (!d?.day) return "unclear";
  for (const s of splitSentences(quote)) {
    for (const m of findDates(s)) {
      if (m.day !== d.day || m.month !== d.month || (m.year !== undefined && m.year !== d.year)) continue;
      const before = s.slice(0, m.start);
      const due = DUE_BEFORE.test(before) || DUE_AFTER.test(s.slice(m.end));
      if (!due) return DONE.test(before) ? "event" : "unclear";
      return DONE.test(before) ? "met" : "deadline";
    }
  }
  return "unclear";
}

const stem = (w: string) => w.toLowerCase().replace(/(?:ments?|ations?|ment|ions?|ing|ed|s)$/, "").slice(0, 7);
const VERB = new RegExp(`\\b(?:${DONE_VERB})\\b`, "gi");
const COMMON = new Set(["complet", "execut", "receiv", "dat", "issu", "sent", "occurr", "finish"].map(stem));

/**
 * Another record that seems to show the thing was done in time, such as a
 * reinstatement recorded before the date it was due. It is a reason to check,
 * not proof, so it only stops the date from being called late.
 */
export function laterRecordOf(deadline: ExtractedFact, facts: ExtractedFact[]): ExtractedFact | undefined {
  const wanted = new Set(
    `${deadline.title} ${deadline.anchor?.verbatimQuote ?? ""}`.match(/[A-Za-z]{4,}/g)?.map(stem) ?? []
  );
  return facts.find((f) => {
    if (f.id === deadline.id || !f.anchor || !isFullDate(f.eventDate)) return false;
    if (f.verificationStatus === "attorney_rejected" || f.verificationStatus === "unverified_inference") return false;
    if (f.eventDate > (deadline.eventDate ?? "")) return false;
    const role = dateRole(f.anchor.verbatimQuote, f.eventDate);
    if (role !== "event" && role !== "met") return false;
    return [...f.anchor.verbatimQuote.matchAll(VERB)]
      .map((m) => stem(m[0]))
      .some((v) => !COMMON.has(v) && wanted.has(v));
  });
}

/** True when a finding sets a date by which something is still due. */
export function setsDeadline(f: ExtractedFact): boolean {
  if (f.category !== "deadline" || f.verificationStatus === "attorney_rejected") return false;
  if (!isFullDate(f.eventDate) || !f.anchor || f.anchor.matchConfidence === "none") return false;
  if (f.verificationStatus === "attorney_approved") {
    return dateRole(f.anchor.verbatimQuote, f.eventDate) !== "met";
  }
  return f.verificationStatus === "verified_quote" && dateRole(f.anchor.verbatimQuote, f.eventDate) === "deadline";
}

export interface DeadlineBasis {
  /** A person on the legal team set or confirmed the date. */
  confirmed: boolean;
  /** Where the date comes from, for people to read. */
  source: string;
  /** A record suggests this was already done. */
  maybeMet?: boolean;
}

/** Where a date comes from, and whether anyone on the legal team stands behind it. */
export function deadlineBasis(d: MatterDeadline, facts: ExtractedFact[]): DeadlineBasis {
  if (d.confirmedAt) return { confirmed: true, source: `Confirmed by ${d.confirmedByName ?? "your legal team"}` };
  if (d.source === "intake") return { confirmed: false, source: "Reported when the case was opened. Not confirmed yet." };
  if (d.source === "ai") {
    const fact = facts.find((f) => f.id === d.relatedFactId);
    const where = fact?.anchor ? `${fact.anchor.documentName}, page ${fact.anchor.pageNumber}` : "the case files";
    const confirmed = fact?.verificationStatus === "attorney_approved";
    return {
      confirmed,
      source: confirmed ? `${where}. Checked by the legal team.` : `Read from ${where}. Not confirmed yet.`,
      maybeMet: fact && laterRecordOf(fact, facts) ? true : undefined,
    };
  }
  if (d.entryType === "client_personal") return { confirmed: false, source: "Your own reminder" };
  if (d.suggestionStatus === "pending_review") return { confirmed: false, source: "Suggested by the client. Not confirmed yet." };
  return { confirmed: true, source: "Set by the legal team" };
}
