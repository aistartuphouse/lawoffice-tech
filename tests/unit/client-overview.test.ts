import { describe, expect, it } from "vitest";
import {
  caseReference,
  daysUntil,
  formatDay,
  formatUpdated,
  getCaseStrength,
  getClientTasks,
  getLeverage,
  getRequiredAction,
  getVulnerabilities,
} from "@/lib/client/case-overview";
import { findQuoteSpans } from "@/lib/client/quote-spans";
import type {
  ClarificationQuestion,
  DisputeElementAssessment,
  ExtractedFact,
  Matter,
  MatterDeadline,
  MatterWorkspace,
} from "@/lib/domain/types";

const NOW = new Date(2026, 5, 10, 9, 0);
const CLIENT = "client-1";

function fact(over: Partial<ExtractedFact>): ExtractedFact {
  return {
    id: "f1",
    matterId: "m1",
    category: "signature",
    title: "Signed agreement",
    summary: "Both sides signed.",
    sourceType: "primary_document",
    verificationStatus: "verified_quote",
    anchor: {
      documentId: "d1",
      documentName: "Agreement.pdf",
      pageNumber: 1,
      verbatimQuote: "Signed by both parties",
      charStart: 0,
      charEnd: 22,
      matchConfidence: "exact",
    },
    createdAt: "2026-06-01T00:00:00Z",
    ...over,
  };
}

function element(over: Partial<DisputeElementAssessment>): DisputeElementAssessment {
  return {
    id: "e1",
    matterId: "m1",
    elementKey: "formation",
    label: "1. Contract formation",
    status: "supported",
    summary: "A signed agreement is on file.",
    supportingFactIds: ["f1"],
    missingDetails: [],
    ...over,
  };
}

function deadline(over: Partial<MatterDeadline>): MatterDeadline {
  return {
    id: "dl1",
    matterId: "m1",
    title: "Send the receipt",
    dueDate: "2026-06-15",
    kind: "custom",
    priority: "normal",
    completed: false,
    source: "user",
    entryType: "client_personal",
    createdByUserId: CLIENT,
    createdAt: "2026-06-01T00:00:00Z",
    ...over,
  };
}

function workspace(
  over: Partial<Omit<MatterWorkspace, "matter">> & { matter?: Partial<Matter> } = {}
): MatterWorkspace {
  const { matter, ...rest } = over;
  return {
    documents: [],
    facts: [],
    elements: [],
    contradictions: [],
    questions: [],
    deadlines: [],
    ...rest,
    matter: {
      id: "m1",
      title: "A v. B",
      stage: "attorney_review",
      clientRole: { role: "plaintiff" },
      clientNextSteps: [],
      ...matter,
    },
  } as unknown as MatterWorkspace;
}

describe("dates", () => {
  it("counts whole calendar days whatever the time of day", () => {
    expect(daysUntil("2026-06-10", new Date(2026, 5, 10, 23, 59))).toBe(0);
    expect(daysUntil("2026-06-11", new Date(2026, 5, 10, 23, 59))).toBe(1);
    expect(daysUntil("2026-06-09", NOW)).toBe(-1);
    expect(daysUntil("sometime in June", NOW)).toBeNull();
  });

  it("adds the year only when it differs", () => {
    expect(formatDay("2026-01-08", { now: NOW })).toBe("Jan 8");
    expect(formatDay("2027-01-08", { now: NOW })).toBe("Jan 8, 2027");
    expect(formatDay("unknown", { now: NOW })).toBe("unknown");
  });

  it("describes the last update", () => {
    expect(formatUpdated(new Date(2026, 5, 10, 1).toISOString(), NOW)).toBe("Updated today");
    expect(formatUpdated(new Date(2026, 5, 9, 23).toISOString(), NOW)).toBe("Updated yesterday");
    expect(formatUpdated("not a date", NOW)).toBe("Update date unavailable");
  });

  it("derives a short reference from the record id", () => {
    expect(caseReference("3f2a-77c1-9be0")).toBe("77C19BE0");
  });
});

describe("case strength", () => {
  it("never invents a score when nothing has been assessed", () => {
    expect(getCaseStrength(workspace())).toBeNull();
  });

  it("counts assessed key points", () => {
    const s = getCaseStrength(
      workspace({
        elements: [
          element({}),
          element({ id: "e2", status: "partial_or_disputed" }),
          element({ id: "e3", status: "missing_evidence" }),
        ],
      })
    );
    expect(s).toMatchObject({ supported: 1, partial: 1, missing: 1, total: 3 });
  });
});

describe("leverage and vulnerabilities", () => {
  it("links supported points to their quoted source", () => {
    const [item] = getLeverage(workspace({ facts: [fact({})], elements: [element({})] }));
    expect(item.title).toBe("Contract formation");
    expect(item.anchor?.documentId).toBe("d1");
  });

  it("does not present the claimant's points as a defendant's leverage or gaps", () => {
    const ws = workspace({
      matter: { clientRole: { role: "defendant" } as Matter["clientRole"] },
      elements: [element({}), element({ id: "e2", status: "missing_evidence" })],
    });
    expect(getLeverage(ws)).toEqual([]);
    expect(getVulnerabilities(ws)).toEqual([]);
  });

  it("never shows rejected facts or unverified AI guesses", () => {
    const ws = workspace({
      facts: [
        fact({ verificationStatus: "attorney_rejected" }),
        fact({ id: "f2", verificationStatus: "unverified_inference" }),
      ],
    });
    expect(getLeverage(ws)).toEqual([]);
  });

  it("puts critical problems first and offers an upload for missing records", () => {
    const items = getVulnerabilities(
      workspace({
        elements: [
          element({ status: "missing_evidence", missingDetails: ["Proof of delivery"] }),
        ],
        contradictions: [
          {
            id: "c1",
            matterId: "m1",
            severity: "critical",
            title: "Dates conflict",
            description: "Two dates disagree.",
            relatedFactIds: [],
            resolved: false,
          },
          {
            id: "c2",
            matterId: "m1",
            severity: "critical",
            title: "Already settled",
            description: "",
            relatedFactIds: [],
            resolved: true,
          },
        ],
      })
    );
    expect(items.map((i) => i.title)).toEqual(["Dates conflict", "Proof of delivery"]);
    expect(items[1].uploadLabel).toBe("Upload missing records");
  });
});

describe("tasks", () => {
  const question = {
    id: "q1",
    matterId: "m1",
    question: "Did you send the notice?",
    reason: "",
    status: "pending",
  } as ClarificationQuestion;

  it("orders overdue work first and lets clients complete only their own dates", () => {
    const tasks = getClientTasks(
      workspace({
        questions: [question],
        deadlines: [
          deadline({ id: "mine" }),
          deadline({
            id: "counsel",
            entryType: "official",
            createdByUserId: "attorney-1",
            dueDate: "2026-06-01",
          }),
        ],
      }),
      CLIENT,
      NOW
    );
    expect(tasks[0]).toMatchObject({ sourceId: "counsel", urgency: "overdue", canComplete: false });
    expect(tasks[1]).toMatchObject({ sourceId: "mine", urgency: "soon", canComplete: true });
    expect(tasks[2]).toMatchObject({ kind: "question", action: "answer" });
  });

  it("raises no banner when nothing is pressing", () => {
    const far = getClientTasks(
      workspace({ deadlines: [deadline({ dueDate: "2027-01-01" })] }),
      CLIENT,
      NOW
    ).filter((t) => t.kind === "deadline");
    expect(getRequiredAction(far, NOW)).toBeNull();
    const done = far.map((t) => ({ ...t, dueDate: "2026-06-01", completed: true }));
    expect(getRequiredAction(done, NOW)).toBeNull();
  });

  it("explains an overdue date plainly", () => {
    const overdue = getClientTasks(
      workspace({ deadlines: [deadline({ dueDate: "2026-06-08" })] }),
      CLIENT,
      NOW
    ).filter((t) => t.kind === "deadline");
    expect(getRequiredAction(overdue, NOW)).toMatchObject({
      tone: "bad",
      message: "Send the receipt was due Jun 8.",
    });
  });
});

describe("findQuoteSpans", () => {
  it("matches across fragments, line breaks and odd spacing", () => {
    const items = ["5.1 Either party may ter", "minate  this", " Agreement."];
    const spans = findQuoteSpans(items, "party may terminate this\nagreement");
    expect(spans?.map((s) => items[s.item].slice(s.start, s.end))).toEqual([
      "party may ter",
      "minate  this",
      "Agreement",
    ]);
  });

  it("highlights nothing rather than a near miss", () => {
    expect(findQuoteSpans(["Payment is due in 30 days"], "Payment is due in 15 days")).toBeNull();
    expect(findQuoteSpans(["Payment"], " – ")).toBeNull();
  });
});
