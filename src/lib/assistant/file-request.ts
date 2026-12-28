import type { ChatFileFormat } from "@/lib/domain/types";

const QUESTION = /^\s*(?:how|what|when|where|why|who|which|did|does|has|have|is|was|were|should|do)\b/i;
const FORMAT_WORD = /\b(?:pdfs?|docx?|word (?:doc(?:ument)?|file|version)|(?:in|as|for) (?:microsoft |ms )?word|csv|spreadsheet|excel|ics|text file|txt|downloadable|attachments?)\b/i;
const MAKE = /\b(?:make|create|generate|draft|write|prepare|produce|build|export|download|give|send|attach|put together|turn)\b/i;
const THING =
  /\b(?:documents?|files?|letters?|memos?|memorandum|reports?|complaint|motion|petition|affidavit|declaration|agreement|contract|notice|checklist|chart|table|calendar)\b/i;

/** Whether someone is asking Steve for something to open or keep. */
export function asksForFile(message: string): boolean {
  if (QUESTION.test(message)) {
    // "What dates matter? Send me a PDF." still asks for one.
    const rest = message.split(/[?.!]\s+/).slice(1).join(". ");
    return rest ? asksForFile(rest) : false;
  }
  return MAKE.test(message) && (FORMAT_WORD.test(message) || THING.test(message));
}

export function requestedFormat(message: string): ChatFileFormat {
  if (/\b(?:docx?|word)\b/i.test(message)) return "docx";
  if (/\b(?:csv|spreadsheet|excel)\b/i.test(message)) return "csv";
  if (/\b(?:ics|calendar (?:file|invite)|calendar)\b/i.test(message) && !/\bpdf\b/i.test(message)) return "ics";
  if (/\b(?:txt|text file)\b/i.test(message)) return "txt";
  return "pdf";
}

/** Papers for a court or for the other side. An attorney signs off on these. */
export const LEGAL_PAPER =
  /\b(?:complaint|petition|motion|pleading|answer to|counterclaim|subpoena|summons|affidavit|declaration of|proposed order|brief in|memorandum of law|demand letter|cease and desist|notice of (?:breach|default|termination|claim|deposition)|settlement agreement|interrogator(?:y|ies)|requests? for (?:production|admission)s?|retainer|last will)\b/i;
