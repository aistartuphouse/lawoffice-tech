/*
 * Reads dates out of text and checks a claimed date against its source. A date
 * is kept only as precisely as the source gives it: "early 2004" stays 2004 and
 * never becomes a day. Saved dates read YYYY, YYYY-MM or YYYY-MM-DD.
 */

export interface DateMention {
  year?: number;
  month?: number;
  day?: number;
  /** The words in the text, such as "early 2004". */
  text: string;
  start: number;
  end: number;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH =
  "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|JULY?|AUG(?:UST)?|SEPT?(?:EMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)\\.?";
const YEAR = "((?:19|20)\\d{2})";
const VAGUE = "(?:(?:[Ee]arly|[Mm]id|[Ll]ate|[Aa]round|[Aa]bout|[Cc]irca)[ -](?:in )?)?";

const PATTERNS: Array<[RegExp, (m: RegExpExecArray) => Omit<DateMention, "text" | "start" | "end">]> = [
  [new RegExp(`\\b${YEAR}-(\\d{2})-(\\d{2})(?!\\d)`, "g"), (m) => ({ year: +m[1], month: +m[2], day: +m[3] })],
  [
    new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+${YEAR}\\b`, "g"),
    (m) => ({ month: monthOf(m[1]), day: +m[2], year: +m[3] }),
  ],
  [
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:day\\s+of\\s+)?${MONTH},?\\s+${YEAR}\\b`, "g"),
    (m) => ({ day: +m[1], month: monthOf(m[2]), year: +m[3] }),
  ],
  [
    /(?<![\d/])(\d{1,2})[/-](\d{1,2})[/-]((?:19|20)?\d{2})(?![\d/])/g,
    (m) => ({ month: +m[1], day: +m[2], year: +m[3] < 100 ? 2000 + +m[3] : +m[3] }),
  ],
  [new RegExp(`${VAGUE}\\b${MONTH},?\\s+(?:of\\s+)?${YEAR}\\b`, "g"), (m) => ({ month: monthOf(m[1]), year: +m[2] })],
  [new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "g"), (m) => ({ month: monthOf(m[1]), day: +m[2] })],
  [new RegExp(`\\b${YEAR}-(0[1-9]|1[0-2])(?![\\d-])`, "g"), (m) => ({ year: +m[1], month: +m[2] })],
  // A bare year, but not one inside an amount, an invoice number or a file name.
  [
    new RegExp(`${VAGUE}(?<![\\w$#/.,-])${YEAR}(?![\\w/-]|[.,]\\d)`, "g"),
    (m) => ({ year: +m[1] }),
  ],
];

function monthOf(name: string): number {
  return MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
}

/** Every date in the text, in order. Each stretch of text is read once, by the fullest pattern. */
export function findDates(text: string): DateMention[] {
  const found: DateMention[] = [];
  let rest = text;
  for (const [pattern, read] of PATTERNS) {
    pattern.lastIndex = 0;
    rest = rest.replace(pattern, (...args) => {
      const groups = args as unknown as RegExpExecArray;
      const offsetAt = args.findIndex((a, i) => i > 0 && typeof a === "number");
      const start = args[offsetAt] as number;
      const d = read(groups);
      const whole = String(args[0]);
      if ((d.month !== undefined && (d.month < 1 || d.month > 12)) || (d.day !== undefined && (d.day < 1 || d.day > 31))) {
        return whole;
      }
      found.push({ ...d, text: whole.trim(), start, end: start + whole.length });
      return " ".repeat(whole.length);
    });
  }
  return found.sort((a, b) => a.start - b.start);
}

export function parseEventDate(value?: string): { year: number; month?: number; day?: number } | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(value ?? "");
  if (!m) return null;
  return { year: +m[1], month: m[2] ? +m[2] : undefined, day: m[3] ? +m[3] : undefined };
}

export const isFullDate = (value?: string): value is string => /^\d{4}-\d{2}-\d{2}/.test(value ?? "");

const pad = (n: number) => String(n).padStart(2, "0");

export function toEventDate(d: { year?: number; month?: number; day?: number }): string | undefined {
  if (!d.year) return undefined;
  if (!d.month) return String(d.year);
  return d.day ? `${d.year}-${pad(d.month)}-${pad(d.day)}` : `${d.year}-${pad(d.month)}`;
}

/** True when the mention agrees with the date on everything the mention states. */
function agrees(m: DateMention, d: { year?: number; month?: number; day?: number }) {
  return (
    (m.year === undefined || d.year === undefined || m.year === d.year) &&
    (m.month === undefined || d.month === undefined || m.month === d.month) &&
    (m.day === undefined || d.day === undefined || m.day === d.day)
  );
}

/** Nothing the claim states goes beyond what the mention states. */
const covers = (m: DateMention, d: { year?: number; month?: number; day?: number }) =>
  agrees(m, d) &&
  (d.year === undefined || m.year !== undefined) &&
  (d.month === undefined || m.month !== undefined) &&
  (d.day === undefined || m.day !== undefined);

export interface GroundedDate {
  /** What the source supports. Missing when it supports no date. */
  date?: string;
  /** The source's own words, when they are less exact than a day. */
  dateText?: string;
  /** "conflict": the quoted passage gives another date. */
  support: "quote" | "page" | "reduced" | "conflict" | "none";
}

/**
 * Checks a claimed date against the quoted passage first, then the rest of the
 * page. When the passage gives a date of its own, that date wins: a date found
 * somewhere else on the page is about something else.
 */
export function groundDate(claimed: string | undefined, quote: string, page = ""): GroundedDate {
  const claim = parseEventDate(claimed);
  if (!claim) return { support: "none" };
  const inQuote = findDates(quote);
  const kept = (d: { year?: number; month?: number; day?: number }, m: DateMention) =>
    d.day ? {} : { dateText: m.text };

  const full = inQuote.find((m) => covers(m, claim));
  if (full) return { date: toEventDate(claim), ...kept(claim, full), support: "quote" };

  // "December 12" in the passage, with the year given elsewhere on the page.
  const noYear = inQuote.find((m) => m.year === undefined && agrees(m, claim));
  if (noYear) {
    return findDates(page).some((m) => m.year === claim.year)
      ? { date: toEventDate(claim), support: "page" }
      : { dateText: noYear.text, support: "reduced" };
  }

  const coarser = inQuote.find((m) => m.year !== undefined && agrees(m, claim));
  if (coarser) return { date: toEventDate(coarser), dateText: coarser.text, support: "reduced" };
  if (inQuote.length > 0) return { support: "conflict" };

  const onPage = findDates(page).find((m) => covers(m, claim));
  return onPage
    ? { date: toEventDate(claim), ...kept(claim, onPage), support: "page" }
    : { support: "none" };
}

/** True when the material states this date at least as exactly. */
export function dateIsSupported(claim: DateMention, known: DateMention[]): boolean {
  if (known.some((m) => covers(m, claim))) return true;
  // The day is given without a year, and the year is given somewhere.
  return (
    claim.day !== undefined &&
    known.some((m) => m.year === undefined && m.month === claim.month && m.day === claim.day) &&
    known.some((m) => m.year === claim.year)
  );
}

/** Oldest first. A less exact date sits at the start of the time it covers. */
export function compareEventDates(a?: string, b?: string): number {
  if (!a || !b) return Number(!a) - Number(!b);
  return a.localeCompare(b);
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The date as far as it is known: "Jan 8, 2026", "January 2026", "early 2004", "2004". */
export function describeEventDate(value?: string, dateText?: string): string {
  const d = parseEventDate(value);
  if (!d) return dateText ?? "Date not known";
  if (d.day && d.month) return `${MONTH_NAMES[d.month - 1].slice(0, 3)} ${d.day}, ${d.year}`;
  if (dateText) return dateText.charAt(0).toUpperCase() + dateText.slice(1);
  return d.month ? `${MONTH_NAMES[d.month - 1]} ${d.year}` : String(d.year);
}
