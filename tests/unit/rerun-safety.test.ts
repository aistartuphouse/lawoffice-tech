import { describe, expect, it } from "vitest";
import type {
  ClarificationQuestion,
  ContradictionFlag,
  DocumentPage,
  ExtractedFact,
  Matter,
  UploadedDocument,
  UserAccount,
} from "@/lib/domain/types";
import { redactMatterForUser } from "@/lib/domain/db";
import {
  ATTORNEY_QUESTION_REASON_PREFIX,
  carryOverHumanReview,
  isHumanReviewed,
  stageAfterAnalysis,
} from "@/lib/pipeline/rerun-safety";
import { quoteTouchesUncertainText, verifyQuoteAnchor } from "@/lib/pipeline/provenance";

function fact(overrides: Partial<ExtractedFact>): ExtractedFact {
  return {
    id: "f",
    matterId: "m-1",
    category: "payment",
    title: "Invoice 1042 unpaid",
    summary: "AI summary",
    sourceType: "primary_document",
    verificationStatus: "verified_quote",
    createdAt: "2026-12-01T00:00:00Z",
    anchor: {
      documentId: "doc-1",
      documentName: "Ledger.pdf",
      pageNumber: 2,
      verbatimQuote: "Invoice 1042 remains unpaid",
      charStart: 0,
      charEnd: 27,
      matchConfidence: "exact",
    },
    ...overrides,
  };
}

function question(overrides: Partial<ClarificationQuestion>): ClarificationQuestion {
  return {
    id: "q",
    matterId: "m-1",
    question: "When was the invoice sent?",
    reason: "AI reason",
    status: "pending",
    ...overrides,
  };
}

function alert(overrides: Partial<ContradictionFlag>): ContradictionFlag {
  return {
    id: "c",
    matterId: "m-1",
    severity: "warning",
    title: "Damages discrepancy",
    description: "x",
    relatedFactIds: [],
    resolved: false,
    ...overrides,
  };
}

describe("isHumanReviewed", () => {
  it("ignores notes the pipeline writes itself", () => {
    expect(
      isHumanReviewed(
        fact({
          verificationStatus: "unverified_inference",
          attorneyNote: 'Quote locator could not verify exact span for "x".',
        })
      )
    ).toBe(false);
    expect(isHumanReviewed(fact({ attorneyNote: "Confirmed with client" }))).toBe(true);
    expect(isHumanReviewed(fact({ verificationStatus: "attorney_rejected" }))).toBe(true);
  });
});

describe("carryOverHumanReview", () => {
  it("keeps an attorney approval, note and edited summary on the re-extracted fact", () => {
    const old = fact({
      id: "old-1",
      verificationStatus: "attorney_approved",
      summary: "Attorney-edited summary",
      attorneyNote: "Checked against bank records",
    });
    const fresh = fact({ id: "new-1", title: "Different AI title" });

    const out = carryOverHumanReview({
      previousFacts: [old],
      previousQuestions: [],
      previousContradictions: [],
      facts: [fresh],
      contradictions: [],
      questions: [],
    });

    expect(out.facts).toHaveLength(1);
    expect(out.facts[0]).toMatchObject({
      id: "new-1",
      verificationStatus: "attorney_approved",
      summary: "Attorney-edited summary",
      attorneyNote: "Checked against bank records",
    });
  });

  it("falls back to matching on category and title when the quote changed", () => {
    const old = fact({ id: "old-1", verificationStatus: "needs_client_clarification" });
    const fresh = fact({
      id: "new-1",
      anchor: { ...fact({}).anchor!, verbatimQuote: "Inv. 1042 is still unpaid" },
    });
    const out = carryOverHumanReview({
      previousFacts: [old],
      previousQuestions: [],
      previousContradictions: [],
      facts: [fresh],
      contradictions: [],
      questions: [],
    });
    expect(out.facts[0].verificationStatus).toBe("needs_client_clarification");
  });

  it("keeps unmatched approved facts but lets unmatched rejected ones go", () => {
    const approved = fact({ id: "a", title: "Signed MSA", verificationStatus: "attorney_approved", anchor: undefined });
    const rejected = fact({ id: "r", title: "Bogus", verificationStatus: "attorney_rejected", anchor: undefined });
    const out = carryOverHumanReview({
      previousFacts: [approved, rejected],
      previousQuestions: [],
      previousContradictions: [],
      facts: [],
      contradictions: [],
      questions: [],
    });
    expect(out.facts.map((f) => f.id)).toEqual(["a"]);
  });

  it("does not carry over plain AI facts", () => {
    const out = carryOverHumanReview({
      previousFacts: [fact({ id: "old", summary: "old AI summary" })],
      previousQuestions: [],
      previousContradictions: [],
      facts: [fact({ id: "new", summary: "new AI summary" })],
      contradictions: [],
      questions: [],
    });
    expect(out.facts).toHaveLength(1);
    expect(out.facts[0].summary).toBe("new AI summary");
  });

  it("keeps answered and attorney-written questions, re-pointed at the new fact", () => {
    const old = fact({ id: "old-1", verificationStatus: "needs_client_clarification" });
    const answered = question({
      id: "q1",
      status: "answered",
      clientAnswer: "March 3",
      relatedFactId: "old-1",
    });
    const attorneyQ = question({
      id: "q2",
      question: "Who signed the change order?",
      reason: `${ATTORNEY_QUESTION_REASON_PREFIX} of "x".`,
    });
    const staleAiQ = question({ id: "q3", question: "Old AI question" });

    const out = carryOverHumanReview({
      previousFacts: [old],
      previousQuestions: [answered, attorneyQ, staleAiQ],
      previousContradictions: [],
      facts: [fact({ id: "new-1" })],
      contradictions: [],
      questions: [
        question({ id: "q4", question: "when was the invoice  sent?" }), // duplicate of answered
        question({ id: "q5", question: "Fresh AI question" }),
      ],
    });

    expect(out.questions.map((q) => q.id)).toEqual(["q1", "q2", "q5"]);
    expect(out.questions[0]).toMatchObject({ clientAnswer: "March 3", relatedFactId: "new-1" });
  });

  it("keeps resolved alerts resolved, but not pipeline status alerts", () => {
    const out = carryOverHumanReview({
      previousFacts: [],
      previousQuestions: [],
      previousContradictions: [
        alert({ resolved: true }),
        alert({ title: "Task Could Not Be Completed", resolved: true }),
      ],
      facts: [],
      contradictions: [
        alert({ id: "n1" }),
        alert({ id: "n2", title: "Task Could Not Be Completed" }),
      ],
      questions: [],
    });
    expect(out.contradictions.map((c) => c.resolved)).toEqual([true, false]);
  });
});

describe("stageAfterAnalysis", () => {
  it("advances an untouched case to the target stage", () => {
    expect(stageAfterAnalysis("uploaded_processing", "uploaded_processing", "attorney_review")).toBe(
      "attorney_review"
    );
  });

  it("keeps a decision made while the analysis was running", () => {
    expect(stageAfterAnalysis("attorney_review", "declined", "attorney_review")).toBe("declined");
    expect(stageAfterAnalysis("attorney_review", "client_clarification", "attorney_review")).toBe(
      "client_clarification"
    );
  });

  it("never moves an accepted, declined, escalated or conflict case", () => {
    for (const s of ["accepted", "declined", "escalated_urgent", "conflict_review"] as const) {
      expect(stageAfterAnalysis(s, s, "attorney_review")).toBe(s);
    }
  });
});

describe("quoteTouchesUncertainText", () => {
  const segs = [{ snippet: "Total due: $25,000.00", reason: "blurry", confidence: "low" as const }];

  it("flags quotes that contain, sit inside, or overlap a flagged line", () => {
    expect(quoteTouchesUncertainText("Total due: $25,000.00 by March 1", segs)).toBe(true);
    expect(quoteTouchesUncertainText("due: $25,000.00", segs)).toBe(true);
    expect(quoteTouchesUncertainText("as shown, Total due: $25,000.00", segs)).toBe(true);
    expect(
      quoteTouchesUncertainText("The ledger shows Total due: $25,000.00 owed", [
        { snippet: "Total due: $25,000.00 owed by Meridian", reason: "faint" },
      ])
    ).toBe(true); // partial overlap: shares a 3-word run
  });

  it("flags quotes containing an [illegible] marker", () => {
    expect(quoteTouchesUncertainText("Signed by [illegible] on May 2", [])).toBe(true);
  });

  it("leaves unrelated quotes alone", () => {
    expect(quoteTouchesUncertainText("Net 30 payment terms apply", segs)).toBe(false);
    expect(quoteTouchesUncertainText("Total amount owed was disputed", segs)).toBe(false);
  });
});

describe("verifyQuoteAnchor on unreadable pages", () => {
  it("does not verify against text from a page the scan judged unreadable", () => {
    const doc: UploadedDocument = {
      id: "doc-1",
      matterId: "m-1",
      filename: "Scan.pdf",
      mimeType: "application/pdf",
      sizeBytes: 10,
      sha256: "x",
      docKind: "contract",
      ingestionStatus: "ocr_completed",
      pageCount: 1,
      storagePath: "",
      uploadedAt: "2026-12-01T00:00:00Z",
    };
    const pages: Record<string, DocumentPage[]> = {
      "doc-1": [
        {
          id: "p1",
          documentId: "doc-1",
          pageNumber: 1,
          textContent: "Liability cap of $90,000.00 applies",
          readabilityStatus: "unreadable",
        },
      ],
    };
    const anchor = verifyQuoteAnchor(
      { documentId: "doc-1", preferredPage: 1, verbatimQuote: "Liability cap of $90,000.00" },
      [doc],
      pages
    );
    expect(anchor.matchConfidence).toBe("none");
  });
});

describe("redactMatterForUser", () => {
  const matter = {
    id: "m-1",
    title: "A v. B",
    legalPlan: { executiveThesis: "x", winningLeverage: [], keyVulnerabilities: ["y"], steps: [] },
  } as unknown as Matter;
  const user = (role: UserAccount["role"]) => ({ id: "u", role }) as UserAccount;

  it("removes the legal plan for clients only", () => {
    expect(redactMatterForUser(matter, user("client")).legalPlan).toBeUndefined();
    expect(redactMatterForUser(matter, user("attorney")).legalPlan).toBeDefined();
    expect(redactMatterForUser(matter, user("staff")).legalPlan).toBeDefined();
  });
});
