/** Ends text with a period, unless it has an ending already, as "Redwood Retail Group Inc." does. */
export function endSentence(text: string): string {
  const t = text.trim();
  return !t || /[.!?]$/.test(t) ? t : `${t}.`;
}
