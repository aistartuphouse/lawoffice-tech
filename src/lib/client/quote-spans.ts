export interface QuoteSpan {
  /** Index into the text items passed in. */
  item: number;
  /** Character range within that item, end exclusive. */
  start: number;
  end: number;
}

/**
 * Finds a quote inside the separate text runs a PDF page is made of.
 *
 * PDF text comes back in arbitrary fragments with unreliable spacing, so only
 * letters and digits are compared. Returns null unless the whole quote is found:
 * highlighting a near miss would point the reader at the wrong passage.
 */
export function findQuoteSpans(items: string[], quote: string): QuoteSpan[] | null {
  const isWordChar = /[\p{L}\p{N}]/u;
  let haystack = "";
  const origin: Array<{ item: number; offset: number }> = [];
  items.forEach((text, item) => {
    for (let offset = 0; offset < text.length; offset++) {
      const ch = text[offset];
      if (!isWordChar.test(ch)) continue;
      const lower = ch.toLowerCase();
      haystack += lower;
      for (let i = 0; i < lower.length; i++) origin.push({ item, offset });
    }
  });

  const needle = Array.from(quote)
    .filter((ch) => isWordChar.test(ch))
    .join("")
    .toLowerCase();
  if (!needle) return null;

  const at = haystack.indexOf(needle);
  if (at < 0) return null;

  const spans: QuoteSpan[] = [];
  for (let i = at; i < at + needle.length; i++) {
    const { item, offset } = origin[i];
    const last = spans[spans.length - 1];
    if (last && last.item === item) last.end = offset + 1;
    else spans.push({ item, start: offset, end: offset + 1 });
  }
  return spans;
}
