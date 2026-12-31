import { knownValue } from "@/lib/domain/case-title";
import { endSentence } from "@/lib/domain/sentence";
import type {
  ExtractedFact,
  LegalDraftMetadata,
  LegalDraftSection,
  MatterWorkspace,
  SourceQuoteAnchor,
} from "@/lib/domain/types";
import { describeEventDate, isFullDate } from "@/lib/evidence/dates";
import { formatDate, formatUsd } from "@/lib/export/court-packets";

/*
 * The attorney memo and the complaint, written straight from the record. They
 * are used as they are without an AI provider and as the fallback with one.
 */

const usable = (f: ExtractedFact) =>
  f.anchor && f.anchor.matchConfidence !== "none" ? f.anchor : undefined;
const plainLabel = (s: string) => s.replace(/^\s*\d+[.)]\s*/, "").trim();

/** Numbers sources as they are first used, so [1] is always the first one read. */
class Footnotes {
  readonly citations: SourceQuoteAnchor[] = [];
  mark(anchor?: SourceQuoteAnchor): string {
    if (!anchor) return "";
    let i = this.citations.findIndex(
      (c) =>
        c.documentId === anchor.documentId &&
        c.pageNumber === anchor.pageNumber &&
        c.charStart === anchor.charStart
    );
    if (i < 0) i = this.citations.push(anchor) - 1;
    return ` [${i + 1}]`;
  }
}

export interface DraftBody {
  sections: LegalDraftSection[];
  citations: SourceQuoteAnchor[];
}

const toSections = (parts: Array<[string, string]>): LegalDraftSection[] =>
  parts.map(([heading, body], i) => ({ id: `sec-${i + 1}`, heading, body: body.trim() }));

function factLine(f: ExtractedFact, notes: Footnotes): string {
  const date = f.eventDate ? `${describeEventDate(f.eventDate, f.dateText)}: ` : "";
  const status =
    f.verificationStatus === "attorney_approved" || usable(f)
      ? ""
      : f.sourceType === "client_narrative"
        ? " (Client statement, not verified.)"
        : " (Not confirmed by a document.)";
  return `${date}${endSentence(f.summary || f.title)}${status}${notes.mark(usable(f))}`;
}

/** Three sections, short enough for one to two pages. */
export function buildCaseMemo(ws: MatterWorkspace, facts: ExtractedFact[]): DraftBody {
  const { matter } = ws;
  const notes = new Footnotes();
  const opposing = knownValue(matter.opposingParty);
  const side = matter.clientRole?.role;
  const byId = new Map(facts.map((f) => [f.id, f]));

  const background = [
    `${endSentence(`${matter.clientName} ${side === "defendant" ? "is responding to a claim by" : "has a dispute with"} ${opposing ?? "a party that has not been identified yet"}${matter.disputeType ? ` (${matter.disputeType.toLowerCase()})` : ""}`)} ${matter.clientSummary ? endSentence(matter.clientSummary) : ""}`,
    facts.length
      ? facts.slice(0, 9).map((f, i) => `${i + 1}. ${factLine(f, notes)}`).join("\n")
      : "No facts have been drawn from documents yet.",
  ].join("\n\n");

  const analysis = [
    ...ws.elements.map((e) => {
      const support = e.supportingFactIds
        .map((id) => byId.get(id))
        .filter((f): f is ExtractedFact => Boolean(f))
        .map((f) => notes.mark(usable(f)))
        .filter((m, i, all) => m && all.indexOf(m) === i)
        .join("");
      const standing =
        e.status === "supported"
          ? "The record supports this element."
          : e.status === "partial_or_disputed"
            ? "The record supports this element in part."
            : "The record does not support this element yet.";
      return `${plainLabel(e.label)}. ${standing} ${endSentence(e.summary)}${support}${
        e.missingDetails.length ? ` Still needed: ${e.missingDetails.map((m) => m.replace(/\.$/, "")).join("; ")}.` : ""
      }`;
    }),
    ...ws.contradictions
      .filter((c) => !c.resolved && c.severity !== "info")
      .slice(0, 3)
      .map((c) => {
        const cites = c.relatedFactIds
          .map((id) => byId.get(id))
          .filter((f): f is ExtractedFact => Boolean(f))
          .map((f) => notes.mark(usable(f)))
          .join("");
        return `Conflict in the record: ${endSentence(c.description || c.title)}${cites}`;
      }),
    matter.liabilityCapCents !== undefined &&
      `Limit on recovery. The agreement appears to cap liability at ${formatUsd(matter.liabilityCapCents)}${matter.claimedAmountCents !== undefined ? ` against a claim of ${formatUsd(matter.claimedAmountCents)}` : ""}. Whether the cap applies needs attorney review.`,
    matter.curePeriodDays !== undefined &&
      `Notice and cure. The agreement gives ${matter.curePeriodDays} days to cure after written notice. Confirm how and when notice was delivered.`,
    `Venue. ${suggestVenue(ws).text}`,
  ].filter((l): l is string => Boolean(l));
  if (ws.elements.length === 0) {
    analysis.unshift(
      "The elements of the claim have not been assessed yet. Upload the main documents and run the analysis before relying on this section."
    );
  }

  const supported = ws.elements.filter((e) => e.status === "supported").length;
  const open = ws.questions.filter((q) => q.status === "pending");
  const next = (ws.deadlines ?? [])
    .filter((d) => !d.completed && d.entryType !== "client_personal" && !d.suggestionStatus)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const conclusions = [
    ws.elements.length > 0 &&
      `${supported} of ${ws.elements.length} elements are supported by documents on file.`,
    open.length > 0 &&
      `Open questions for the client: ${open.slice(0, 3).map((q) => q.question).join(" ")}`,
    next &&
      `Next date on file: ${next.title}, ${formatDate(next.dueDate)}. ${endSentence(next.basis?.source ?? "Not confirmed yet")}`,
    "Recommended next step: check each cited passage, resolve the open points above, and confirm venue and deadlines before anything is filed or sent.",
  ].filter((l): l is string => Boolean(l));

  return {
    sections: toSections([
      ["I. STATEMENT OF FACTS AND BACKGROUND", background],
      ["II. ANALYSIS OF ISSUES", analysis.join("\n\n")],
      ["III. CONCLUSIONS", conclusions.join("\n\n")],
    ]),
    citations: notes.citations,
  };
}

/** A starting point for counsel to confirm. Never treated as settled. */
export function suggestVenue(ws: MatterWorkspace): { text: string; found: boolean } {
  const clause = knownValue(ws.matter.venueOrArbitration);
  const place = knownValue(ws.matter.jurisdiction);
  if (ws.matter.courtName) {
    return { text: `The case is recorded in ${endSentence(ws.matter.courtName)}`, found: true };
  }
  if (clause && /arbitrat/i.test(clause)) {
    return {
      text: `The documents refer to arbitration: "${clause}". Confirm whether that rules out filing in court.`,
      found: true,
    };
  }
  if (clause) {
    return {
      text: `The documents name a forum: "${clause}". Suggested venue is that forum, subject to attorney confirmation.`,
      found: true,
    };
  }
  if (place) {
    return {
      text: `No forum clause was found. ${place} is suggested because it was given as the place of the dispute. Confirm where the parties are located and where the events happened.`,
      found: true,
    };
  }
  return {
    text: "There is not enough information to suggest a venue. The parties' locations and the place of the events are needed.",
    found: false,
  };
}

export function buildComplaint(
  ws: MatterWorkspace,
  facts: ExtractedFact[],
  meta: LegalDraftMetadata
): DraftBody {
  const { matter } = ws;
  const notes = new Footnotes();
  const plaintiff = meta.captionPlaintiff || matter.clientName;
  const defendant = meta.captionDefendant || matter.opposingParty;
  const place = knownValue(matter.jurisdiction);
  const amount =
    matter.claimedAmountCents !== undefined
      ? formatUsd(matter.claimedAmountCents)
      : "[AMOUNT TO BE PROVED]";
  let n = 1;
  const p = (s: string) => `${n++}. ${s}`;

  const parties = [
    p(`Plaintiff ${plaintiff} is [INDIVIDUAL OR ENTITY TYPE] located in [CITY, STATE].`),
    p(`Defendant ${defendant} is [INDIVIDUAL OR ENTITY TYPE] located in [CITY, STATE].`),
  ];
  const forum = [
    p(`This Court has jurisdiction because [BASIS FOR JURISDICTION${place ? ` IN ${place.toUpperCase()}` : ""}].`),
    p(
      knownValue(matter.venueOrArbitration)
        ? `Venue is proper under the parties' agreement, which provides: "${matter.venueOrArbitration}".`
        : `Venue is proper in [COUNTY OR DISTRICT]${place ? `, ${place},` : ""} because [EVENTS OCCURRED OR DEFENDANT RESIDES THERE].`
    ),
  ];
  const usableFacts = facts.filter(
    (f) => f.verificationStatus === "attorney_approved" || usable(f) || f.sourceType === "client_narrative"
  );
  const firstAllegation = n;
  const allegations = usableFacts.length
    ? usableFacts.slice(0, 16).map((f) => {
        const date = !f.eventDate
          ? ""
          : isFullDate(f.eventDate)
            ? `On or about ${formatDate(f.eventDate)}, `
            : `In or about ${describeEventDate(f.eventDate, f.dateText).replace(/^(?:Early|Mid|Late)\b/, (w) => w.toLowerCase())}, `;
        const body = endSentence(f.summary || f.title);
        const start = date && /^(The|A|An|This|These|Invoices?|Agreement)\b/.test(body)
          ? body[0].toLowerCase() + body.slice(1)
          : body;
        return p(
          `${f.sourceType === "client_narrative" && !usable(f) ? "On information and belief, " : date}${start}${notes.mark(usable(f))}`
        );
      })
    : [p("[STATE EACH MATERIAL FACT WITH ITS DATE AND SOURCE.]")];
  const lastAllegation = n - 1;

  const contract = /contract|agreement|invoice|payment|vendor|service|lease|employment/i.test(matter.disputeType);
  const claim = contract
    ? [
        p(`Plaintiff incorporates paragraphs ${firstAllegation} through ${lastAllegation}.`),
        p("Plaintiff and Defendant entered into a valid and enforceable agreement."),
        p("Plaintiff performed its obligations or was excused from performing them."),
        p(
          `Defendant breached the agreement by [DESCRIBE EACH BREACH]${matter.curePeriodDays !== undefined ? ` and did not cure within the ${matter.curePeriodDays} days the agreement allows` : ""}.`
        ),
        p(`Plaintiff was damaged in the amount of ${amount}.`),
      ]
    : [
        p(`Plaintiff incorporates paragraphs ${firstAllegation} through ${lastAllegation}.`),
        p(`[STATE EACH ELEMENT OF THE ${matter.disputeType.toUpperCase()} CLAIM AND THE FACTS THAT SUPPORT IT.]`),
        p(`Plaintiff was damaged in the amount of ${amount}.`),
      ];

  return {
    sections: toSections([
      ["I. PARTIES", parties.join("\n\n")],
      ["II. JURISDICTION AND VENUE", forum.join("\n\n")],
      ["III. FACTUAL ALLEGATIONS", allegations.join("\n\n")],
      [
        `IV. FIRST CAUSE OF ACTION: ${contract ? "BREACH OF CONTRACT" : matter.disputeType.toUpperCase()}`,
        claim.join("\n\n"),
      ],
      [
        "V. REQUEST FOR RELIEF",
        [
          "Plaintiff asks the Court to enter judgment against Defendant for:",
          `(a) damages of ${amount};`,
          "(b) interest as the law allows;",
          "(c) costs, and attorney fees where a contract or statute allows them; and",
          "(d) any other relief the Court finds proper.",
        ].join("\n"),
      ],
    ]),
    citations: notes.citations,
  };
}

/**
 * Keeps [n] markers pointing at the right source after unverifiable citations
 * are dropped. A marker whose source is gone is removed.
 */
export function renumberFootnotes(
  sections: LegalDraftSection[],
  verified: Array<SourceQuoteAnchor | null>
): DraftBody {
  const newNumber = new Map<number, number>();
  const citations: SourceQuoteAnchor[] = [];
  verified.forEach((anchor, i) => {
    if (anchor) newNumber.set(i + 1, citations.push(anchor));
  });
  return {
    citations,
    sections: sections.map((s) => ({
      ...s,
      body: s.body.replace(/\s?\[(\d{1,3})\]/g, (m, d: string) => {
        const next = newNumber.get(Number(d));
        return next ? `${m.startsWith(" ") ? " " : ""}[${next}]` : "";
      }),
    })),
  };
}
