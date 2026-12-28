/*
 * House writing style, applied to everything the app writes for people. Words
 * inside quotation marks are somebody's evidence and are never touched.
 */

const QUOTED = /(“[^”]*”|"[^"\n]*")/g;

const FILLER =
  /(^|[.!?]\s+|\n)(?:it is (?:important|worth) (?:to note|noting|mentioning) that|it's (?:important|worth) (?:to note|noting|mentioning) that|please note that|needless to say,|as an ai(?: language model| assistant)?,|in conclusion,|certainly[!,.]|great question[!.]|absolutely[!,.]|of course[!,.])\s*(\p{L})/giu;

function polishUnquoted(value: string): string {
  return (
    value
      // List markers and signature lines first, then dashes inside sentences.
      .replace(/^(\s*)[—–]\s+/gm, "$1- ")
      .replace(/\s*—\s*(?=\n|$)/g, "")
      .replace(/([,;:.!?])\s*—\s*/g, "$1 ")
      .replace(/\s*—\s*/g, ", ")
      .replace(/([^\d\s])\s+–\s+(?=\S)/g, "$1, ")
      // "not just X, it is Y" says both things, so say both things plainly.
      .replace(
        /\b(it|this|that)(?:'s| is) not (?:just|only|merely|simply) ([^.;,\n]{2,90})[,;.] (?:it|this|that)(?:'s| is) /gi,
        (_m, subject: string, first: string) => `${subject} is ${first} and also `
      )
      .replace(/\bnot only ([^.;,\n]{2,90}?),? but(?: also)? /gi, "$1 and ")
      .replace(FILLER, (_m, lead: string, letter: string) => lead + letter.toUpperCase())
      .replace(/ {2,}/g, " ")
  );
}

/** Removes em dashes, filler and "not just this, it is that" phrasing. */
export function polishText(value: string): string {
  return value
    .split(QUOTED)
    .map((part, i) => (i % 2 ? part : polishUnquoted(part)))
    .join("");
}

/** Fields that hold evidence, identifiers or addresses rather than our writing. */
const VERBATIM_KEY =
  /quote|anchor|^id$|ids?$|name$|filename|path|url|email|date$|provider|status|category|key$|kind|role$|textcontent|snippet|citation/i;

/** Polishes every written field of a structure and leaves evidence as it was. */
export function polishDeep<T>(value: T, key = ""): T {
  if (typeof value === "string") {
    return (VERBATIM_KEY.test(key) ? value : polishText(value)) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => polishDeep(item, key)) as T;
  }
  if (value && typeof value === "object") {
    if (/anchor|citation|evidence/i.test(key)) return value;
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, polishDeep(v, k)])
    ) as T;
  }
  return value;
}
