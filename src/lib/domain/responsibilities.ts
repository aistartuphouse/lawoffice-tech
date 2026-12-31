/*
 * Who does what on a case. Clients give information and upload records they
 * already have. Anything that goes to a court, the other side or a third party
 * is prepared, sent and filed by the legal team.
 */

export interface RestrictedPaper {
  key: string;
  /** Reads after "asked for". */
  label: string;
}

const PAPERS: Array<RestrictedPaper & { words: RegExp }> = [
  { key: "subpoena", label: "a subpoena", words: /\bsubpoenas?\b/i },
  {
    key: "mediation-arbitration",
    label: "a mediation or arbitration request",
    words:
      /\bpre-?arbitration\b|\b(?:mediation|arbitration)\s+(?:demand|request|notice|statement|letter|filing|petition|proceedings?)\b|\b(?:demand|request|notice|start|initiate|invoke|commence|schedule|set up|submit to|file for|proceed to)\s+(?:for |a |an |the |of |to )*(?:mediation|arbitration)\b/i,
  },
  {
    key: "default-notice",
    label: "a notice of default or breach",
    words:
      /\bnotices? of (?:default|breach|termination|claims?|intent|deposition|discontinuation|offset|non-?payment|cancellation)\b|\b(?:default|breach|termination|cure|statutory|legal|formal) notices?\b/i,
  },
  {
    key: "demand",
    label: "a formal demand",
    words: /\bdemand (?:letter|notice|for payment)s?\b|\bletters? of demand\b|\b(?:formal|written) demands?\b|\bcease[- ]and[- ]desist\b/i,
  },
  {
    key: "preservation",
    label: "a preservation letter",
    words: /\b(?:preservation|spoliation|litigation hold) (?:letter|notice|demand)s?\b|\blitigation holds?\b/i,
  },
  {
    key: "discovery",
    label: "discovery requests",
    words: /\binterrogator(?:y|ies)\b|\brequests? for (?:production|admission)s?\b|\bdepositions?\b|\bdiscovery (?:requests?|demands?|motions?)\b/i,
  },
  {
    key: "settlement",
    label: "a settlement paper",
    words: /\bsettlement (?:agreement|offer|proposal|demand|letter)s?\b/i,
  },
  {
    key: "court-paper",
    label: "a court paper",
    words:
      /\b(?:complaint|petition|motion|pleading|counterclaim|summons|affidavit|lawsuit)s?\b|\banswer to\b|\bdeclaration of\b|\bproposed order\b|\bbrief in\b|\bmemorandum of law\b/i,
  },
  { key: "engagement", label: "a legal agreement", words: /\bretainer\b|\blast will\b/i },
];

/** Papers for a court or for the other side. An attorney signs off on these. */
export const LEGAL_PAPER = new RegExp(PAPERS.map((p) => p.words.source).join("|"), "i");

export function restrictedPaper(text: string): RestrictedPaper | null {
  const found = PAPERS.find((p) => p.words.test(text));
  return found ? { key: found.key, label: found.label } : null;
}

export const paperLabel = (key?: string) =>
  PAPERS.find((p) => p.key === key)?.label ?? "a legal document";

const ASKING_ABOUT = /^\s*(?:how|what|when|where|why|who|which|did|does|has|have|is|was|were|should|do|are)\b/i;
const HAVE_IT = /\b(?:upload|attach|find|open|show|read|explain|summari[sz]e|look at|i (?:have|got|received|found)|we (?:have|got|received)|sent me|send me (?:the|my|our))\b/i;
const WANT_IT =
  /\b(?:make|create|generate|draft|write|prepare|produce|build|issue|serve|file|send|start|initiate|invoke|commence|schedule|submit|request|need|want|get me|put together|demand|help me with)\b/i;

/** The paper someone is asking to have made or sent, or null for anything else. */
export function restrictedRequest(message: string): RestrictedPaper | null {
  for (const part of message.split(/(?<=[?.!])\s+/)) {
    if (ASKING_ABOUT.test(part) || HAVE_IT.test(part) || !WANT_IT.test(part)) continue;
    const paper = restrictedPaper(part);
    if (paper) return paper;
  }
  return null;
}

const FIRM_ACTION =
  /\b(?:serve|depose|litigat\w*|sue|negotiat\w*|settle(?:ment)?|mediat\w*|arbitrat\w*|send (?:a |an |the )?(?:written |formal )?(?:notice|demand)|file (?:a|an|the|your|suit|in court|with the court)|(?:court|forum|venue|filing) (?:rules?|fees?|requirements?|thresholds?)|statute of limitations|third[- ]part(?:y|ies)|expert (?:witness|report)|retain an expert)\b/i;

/** Work for the legal team, whoever it was written for. */
export function isFirmWork(text: string): boolean {
  return Boolean(restrictedPaper(text)) || FIRM_ACTION.test(text);
}
