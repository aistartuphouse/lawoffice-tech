/*
 * Checks written text against the case record. A date, document title,
 * quotation, amount or docket number that the record doesn't contain is found
 * here, so it can be left out, marked or put in front of a reviewer. Nothing in
 * this file knows about any particular case.
 */
import { dateIsSupported, findDates, type DateMention } from "./dates";

export type ClaimKind = "date" | "title" | "quote" | "amount" | "docket";

export interface UnsupportedClaim {
  kind: ClaimKind;
  text: string;
  start: number;
  end: number;
}

/** The record, prepared once so many texts can be checked against it. */
export interface Material {
  flat: string;
  dates: DateMention[];
  amounts: Set<number>;
}

const flatten = (s: string) =>
  s
    .toLowerCase()
    .replace(/[“”"*_`]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/[\s_]+/g, " ")
    .trim();

const SCALE: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9 };
const AMOUNT = /\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(thousand|million|billion|[kKmM])\b)?/g;

function amountOf(m: RegExpMatchArray): number {
  const n = Number(m[1].replace(/,/g, "").replace(/\.$/, ""));
  return Math.round(n * (SCALE[(m[2] ?? "").toLowerCase()] ?? 1) * 100);
}

export function prepareMaterial(...parts: Array<string | undefined | null>): Material {
  const text = parts.filter(Boolean).join("\n");
  const amounts = new Set([...text.matchAll(AMOUNT)].map(amountOf));
  // Ledgers often leave out the dollar sign.
  for (const m of text.matchAll(/(?<![\w.])(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+\.\d{2})(?![\w])/g)) {
    amounts.add(Math.round(Number(m[1].replace(/,/g, "")) * 100));
  }
  return { flat: flatten(text), dates: findDates(text), amounts };
}

const DOCUMENT_WORD =
  /\b(?:Notice|Agreement|Order|Motion|Complaint|Affidavit|Declaration|Letter|Demand|Contract|Amendment|Addendum|Memorandum|Certificate|Articles|Resolution|Judgment|Subpoena|Petition|Answer|Summons|Stipulation|Settlement|Lease|License|Release|Statement|Report|Invoice)\b/;
/** Capitalized words in a row, with small words allowed between them. */
const TITLE_RUN =
  /\b[A-Z][\w'’-]*(?:\s+(?:(?:of|for|to|and|the|in|on|with|by|&)\s+){0,2}[A-Z][\w'’-]*)+/g;
const LEADING = /^(?:The|A|An|This|That|Your|Our|Their|His|Her|Its|Under|In|On|By|If|When|After|Before|See|Per|As)\s+/;
const QUOTED = /[“"]([^“”"\n]{6,400})[”"]/g;
const DOCKET = /\b\d{1,2}:\d{2}-(?:cv|cr|bk|mc|md|ap)-\d{3,6}\b/gi;

/** In the record, or one step of arithmetic from two amounts that are. */
function amountIsSupported(cents: number, amounts: Set<number>): boolean {
  if (amounts.has(cents)) return true;
  for (const a of amounts) if (amounts.has(cents - a) || amounts.has(cents + a)) return true;
  return false;
}

const wordCount = (s: string) => s.trim().split(/\s+/).length;

function known(material: Material, text: string): boolean {
  const t = flatten(text).replace(/^[\s,.;:]+|[\s,.;:!?]+$/g, "");
  if (!t) return true;
  // A quotation may leave words out with an ellipsis. Every piece has to be there.
  return t
    .split(/\s*(?:\.\.\.|…|\[[^\]]*\])\s*/)
    .filter((piece) => piece.length > 2)
    .every((piece) => material.flat.includes(piece));
}

/** Words before a title that say something about the paper. Only ones the record can bear out. */
const DESCRIBING = /^(?:(?:Signed|Executed|Written)\s+)+/;
const SAYS_SIGNED = /\b(?:signed|executed)\b|\/s\//;

/**
 * Every claim in the text that the material doesn't bear out.
 * `titles: "named"` checks a title only when the text presents it as an existing
 * document (in quotation marks). "all" also checks capitalized titles in a sentence.
 */
export function findUnsupported(
  text: string,
  material: Material,
  options: { titles?: "named" | "all" } = {}
): UnsupportedClaim[] {
  const claims: UnsupportedClaim[] = [];
  const add = (kind: ClaimKind, value: string, start: number) =>
    claims.push({ kind, text: value, start, end: start + value.length });

  for (const m of text.matchAll(QUOTED)) {
    const words = wordCount(m[1]);
    const title = DOCUMENT_WORD.test(m[1]) && words <= 14 && /^[A-Z]/.test(m[1]);
    if ((title || words >= 4) && !known(material, m[1])) add(title ? "title" : "quote", m[0], m.index);
  }
  if (options.titles === "all") {
    for (const m of text.matchAll(TITLE_RUN)) {
      const lead = LEADING.exec(m[0])?.[0].length ?? 0;
      const title = m[0].slice(lead);
      if (wordCount(title) < 4 || !DOCUMENT_WORD.test(title) || known(material, title)) continue;
      // "Signed Lease Agreement" names the lease, as long as something shows a signature.
      const bare = title.replace(DESCRIBING, "");
      if (bare !== title && known(material, bare) && SAYS_SIGNED.test(material.flat)) continue;
      const start = m.index + lead;
      if (!claims.some((c) => start >= c.start && start < c.end)) add("title", title, start);
    }
  }
  for (const d of findDates(text)) {
    if (!dateIsSupported(d, material.dates)) add("date", text.slice(d.start, d.end), d.start);
  }
  for (const m of text.matchAll(AMOUNT)) {
    if (!amountIsSupported(amountOf(m), material.amounts)) add("amount", m[0], m.index);
  }
  for (const m of text.matchAll(DOCKET)) {
    if (!material.flat.includes(m[0].toLowerCase())) add("docket", m[0], m.index);
  }
  return claims.sort((a, b) => a.start - b.start);
}

/** Splits into sentences and list lines, keeping the line breaks. */
const SENTENCE = /[^\n.!?]*(?:[.!?](?!\s|$|["”’)\]])[^\n.!?]*)*(?:[.!?]+["”’)\]]*)?(?:[ \t]+|$)|\n+/g;
/** A full stop in these doesn't end a sentence. */
const SHORT_FORM = /\b(?:Inc|Ltd|Co|Corp|No|Nos|Mr|Mrs|Ms|Dr|St|vs?|Sec|Art|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|U\.S|p|pp)\.\s*$/i;

export function splitSentences(text: string): string[] {
  const parts: string[] = [];
  for (const [piece] of text.matchAll(SENTENCE)) {
    if (!piece) continue;
    const last = parts[parts.length - 1];
    if (last && !last.includes("\n") && SHORT_FORM.test(last)) parts[parts.length - 1] = last + piece;
    else parts.push(piece);
  }
  return parts;
}

/** Leaves out each sentence that rests on something the record doesn't show. */
export function withoutUnsupported(
  text: string,
  material: Material,
  options: { titles?: "named" | "all" } = {}
): { text: string; removed: UnsupportedClaim[] } {
  const removed: UnsupportedClaim[] = [];
  const kept = splitSentences(text).filter((s) => {
    const bad = findUnsupported(s, material, options);
    removed.push(...bad);
    return bad.length === 0;
  });
  if (removed.length === 0) return { text, removed };
  return {
    text: kept
      .join("")
      .replace(/^[ \t]*(?:[-*•]|\d+[.)])[ \t]*$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    removed,
  };
}

const PLACEHOLDER: Record<ClaimKind, string> = {
  date: "[date to be verified]",
  title: "[document title to be verified]",
  quote: "[quotation to be verified]",
  amount: "[amount to be verified]",
  docket: "[case number to be verified]",
};

/** For drafts an attorney will edit: keeps the sentence and marks the gap in it. */
export function markUnsupported(text: string, material: Material): string {
  let out = text;
  for (const c of findUnsupported(text, material).reverse()) {
    // An overlapping claim further along may already have replaced this stretch.
    if (out.slice(c.start, c.end) !== c.text) continue;
    out = out.slice(0, c.start) + PLACEHOLDER[c.kind] + out.slice(c.end);
  }
  return out;
}
