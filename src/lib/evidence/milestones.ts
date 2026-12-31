import type { ExtractedFact } from "@/lib/domain/types";

/*
 * Says what kind of moment a dated finding is, from its own words. An offer or
 * a draft is never shown as an agreement someone signed.
 */
const UNSIGNED =
  /\b(?:unsigned|not (?:yet )?(?:been )?(?:signed|executed)|never (?:signed|executed)|(?:awaiting|pending|for) (?:your |his |her |their )?signatures?|draft|proposed|proposals?|counter-?offers?|settlement offer|offer(?:s|ed)? to (?:settle|pay)|term sheet|letter of intent)\b/i;
const SIGNED =
  /\b(?:signed|countersigned|duly executed|fully executed|was executed|executed (?:by|on|as of|and delivered)|entered into|in witness whereof|by and between)\b/i;
const AGREEMENT = /\b(?:agreement|contract|settlement|lease|amendment|release|terms?)\b/i;

export type AgreementState = "signed" | "proposed" | "unclear";

export function agreementState(f: Pick<ExtractedFact, "title" | "summary" | "anchor">): AgreementState {
  const text = `${f.title}. ${f.summary}. ${f.anchor?.verbatimQuote ?? ""}`;
  if (UNSIGNED.test(text)) return "proposed";
  return SIGNED.test(text) ? "signed" : "unclear";
}

const KINDS: Array<[RegExp, string]> = [
  [/\b(?:affidavit|sworn (?:statement|declaration)|declaration under penalty)\b/i, "Affidavit"],
  [/\b(?:incorporat(?:ed|ion)|articles of (?:incorporation|organization)|certificate of formation|(?:company|entity|llc|corporation) (?:was )?formed)\b/i, "Company formed"],
  [/\b(?:joined|hired|was appointed|started (?:work|at|with)|became (?:a |an |the )?(?:partner|member|employee|officer|director))\b/i, "Joined"],
];

/** A short label for the event, and whether it is a settled agreement. */
export function milestone(f: ExtractedFact): { label: string; agreed?: boolean } | undefined {
  const agreement = f.category === "signature" || f.category === "contract_term" || AGREEMENT.test(f.title);
  if (agreement) {
    const state = agreementState(f);
    if (state === "proposed") return { label: "Proposed, not agreed" };
    if (f.category === "signature") return state === "signed" ? { label: "Signed", agreed: true } : { label: "Agreement, signature not confirmed" };
  }
  const kind = KINDS.find(([p]) => p.test(f.title)) ?? KINDS.find(([p]) => p.test(f.anchor?.verbatimQuote ?? ""));
  return kind && { label: kind[1] };
}

/** Stand-in text left by a template or a failed read, never something that happened. */
export const isPlaceholder = (title: string) =>
  /^\W*(?:tbd|to be determined|n\/?a|none|unknown|untitled|placeholder|sample|example|lorem ipsum|event|date|new event|event \d+)\W*$/i.test(title) ||
  /\[(?:insert|date|name|title)\b/i.test(title);
