import { describe, expect, it } from "vitest";
import { buildCaseSummary, buildTimeline, openTasks } from "@/lib/client/case-story";
import { requestNamedBy, uploadProgress } from "@/lib/client/requests";
import { withUploads } from "@/lib/client/firm-items";
import { restrictedRequest } from "@/lib/domain/responsibilities";
import type { MatterDeadline, MatterWorkspace, WorkItem } from "@/lib/domain/types";
import { deadlineStanding } from "@/lib/domain/urgency";
import { buildCaseMemo } from "@/lib/drafting/case-documents";
import { draftMaterial, draftProblems, markSections } from "@/lib/drafting/checks";
import { findUnsupported, prepareMaterial } from "@/lib/evidence/claims";
import { groundDate } from "@/lib/evidence/dates";
import { laterRecordOf, setsDeadline } from "@/lib/evidence/deadlines";
import { agreementState } from "@/lib/evidence/milestones";
import { groundWorkspace } from "@/lib/evidence/record";
import { resolveClientNextSteps, resolveFirmSteps } from "@/lib/pipeline/client-steps";
import { makeWorkspace, quoted } from "../helpers/workspace";

/* Invented records that repeat the kinds of mistake found in review. */
const CONTRACT = "RSD Contractor Agreement.pdf";
const NOTES = "Company history.pdf";
const EMAIL = "Email to Arden.pdf";
const CHANNEL = "Channel status.pdf";
const files = {
  [CONTRACT]: [
    "RSD CONTRACTOR AGREEMENT\nThis agreement is entered into by and between RSD Media and Arden Vale.",
    "Signed by both parties on March 14, 2019. The fee is $4,500.00 per month.",
  ],
  [NOTES]: "Vale Studio was incorporated in early 2004 in Nevada.",
  [EMAIL]: "From: Casey Orr\nTo: Arden Vale\nSent: October 3, 2025\nWe are ending the monthly fee and will offset what we paid.",
  [CHANNEL]: "The channel must be reinstated by December 31, 2025.\nThe channel was reinstated on December 12, 2025.",
};

function ground(add: (ws: MatterWorkspace) => MatterWorkspace["facts"], over: Partial<MatterWorkspace> = {}) {
  const ws = makeWorkspace(files);
  return groundWorkspace({ ...ws, ...over, matter: { ...ws.matter, ...over.matter }, facts: add(ws) });
}

describe("dates come only from the passage", () => {
  it("keeps the signed contractor agreement's own title and date", () => {
    const [f] = ground((ws) => [
      quoted(ws, CONTRACT, "Signed by both parties on March 14, 2019.", {
        category: "signature", title: "RSD Contractor Agreement signed", summary: "Both parties signed on March 14, 2019.", eventDate: "2019-03-14",
      }),
    ]).facts;
    expect(f).toMatchObject({ eventDate: "2019-03-14", verificationStatus: "verified_quote" });
    expect(f.anchor?.pageNumber).toBe(2);
    expect(f.issues).toBeUndefined();
  });

  it("keeps early 2004, and drops a day in August that no record gives", () => {
    const ws = ground((ws) => [
      quoted(ws, NOTES, "Vale Studio was incorporated in early 2004 in Nevada.", {
        title: "Company incorporated", summary: "Vale Studio was incorporated on August 8, 2004.", eventDate: "2004-08-08",
      }),
    ]);
    expect(ws.facts[0]).toMatchObject({ eventDate: "2004", dateText: "early 2004" });
    expect(`${ws.facts[0].title} ${ws.facts[0].summary}`).not.toMatch(/August 8/);
    // Counsel still sees what was saved, and why it was held back.
    expect(ws.claimReview?.[0].text).toContain("August 8, 2004");
    const [item] = buildTimeline(ws, { audience: "counsel", userId: "u" });
    expect(item).toMatchObject({ when: "Early 2004", label: "Company formed", past: true });
  });

  it("does not borrow a date from elsewhere on the page", () => {
    expect(groundDate("2025-12-31", "The channel was reinstated on December 12, 2025.", files[CHANNEL]).support).toBe("conflict");
    expect(groundDate("2004-08-08", "incorporated in early 2004", "Filed August 8, 2009")).toMatchObject({ date: "2004", dateText: "early 2004" });
    expect(groundDate("2025-10-03", "We are ending the monthly fee", files[EMAIL])).toMatchObject({ date: "2025-10-03", support: "page" });
  });
});

describe("documents keep the names they have", () => {
  const invented = "Notice of Discontinuation and Claimed Offset";

  it("does not turn an earlier email into a formal notice of November 1", () => {
    const ws = ground((ws) => [
      quoted(ws, EMAIL, "We are ending the monthly fee and will offset what we paid.", {
        category: "notice", title: invented, summary: `RSD Media served a ${invented} on November 1, 2025.`, eventDate: "2025-11-01",
      }),
    ]);
    const [f] = ws.facts;
    expect(f.verificationStatus).toBe("unverified_inference");
    expect(f.eventDate).not.toBe("2025-11-01");
    expect(f.summary).not.toContain(invented);
    expect(f.summary).toContain("We are ending the monthly fee");
    // A client never sees the title at all.
    expect(buildTimeline(ws, { audience: "client", userId: "u" })).toEqual([]);
    expect(JSON.stringify(buildCaseSummary(ws, "client"))).not.toContain(invented);
  });

  it("marks the gap in a draft and lists it for the reviewer", () => {
    const ws = ground(() => []);
    const body = `On November 1, 2025, RSD Media sent a "${invented}" and withheld $9,900.00. The fee is $4,500.00.`;
    const [section] = markSections([{ id: "s", heading: "Facts", body }], draftMaterial(ws));
    expect(section.body).toBe(
      "On [date to be verified], RSD Media sent a [document title to be verified] and withheld [amount to be verified]. The fee is $4,500.00."
    );
    const problems = draftProblems({ sections: [{ id: "s", heading: "Facts", body }], metadata: {} as never }, ws);
    expect(problems.map((p) => p.kind).sort()).toEqual(["Amount", "Date", "Document"]);
  });
});

describe("deadlines", () => {
  const due = (ws: MatterWorkspace) =>
    quoted(ws, CHANNEL, "The channel must be reinstated by December 31, 2025.", {
      id: "due", category: "deadline", title: "Reinstate the channel", eventDate: "2025-12-31",
    });
  const done = (ws: MatterWorkspace) =>
    quoted(ws, CHANNEL, "The channel was reinstated on December 12, 2025.", {
      id: "done", category: "deadline", title: "Channel reinstatement deadline", eventDate: "2025-12-12",
    });

  it("reads a completed reinstatement as an event, not a December 12 deadline", () => {
    const ws = ground((w) => [due(w), done(w)]);
    const [d, r] = ws.facts;
    expect(setsDeadline(r)).toBe(false);
    expect(setsDeadline(d)).toBe(true);
    expect(laterRecordOf(d, ws.facts)?.id).toBe("done");
  });

  it("never calls a date late while a record suggests it was met, or before anyone confirms it", () => {
    const base = { id: "d1", matterId: "m1", title: "Reinstate the channel", dueDate: "2025-12-31", kind: "custom", priority: "critical", completed: false, entryType: "official", createdAt: "" } as const;
    const list: MatterDeadline[] = [
      { ...base, source: "ai", relatedFactId: "due" },
      { ...base, id: "gone", source: "ai", relatedFactId: "done", dueDate: "2025-12-12" },
      { ...base, id: "intake", source: "intake" },
      { ...base, id: "set", source: "user" },
      { ...base, id: "finished", source: "user", completed: true },
      { ...base, id: "declined", source: "user", suggestionStatus: "declined" },
    ];
    const ws = ground((w) => [due(w), done(w)], { deadlines: list });
    expect(ws.deadlines!.map((d) => d.id)).not.toContain("gone");
    const now = new Date(2026, 0, 5);
    const standing = Object.fromEntries(ws.deadlines!.map((d) => [d.id, deadlineStanding(d, now)]));
    expect(standing).toEqual({ d1: undefined, intake: undefined, set: "late", finished: undefined, declined: undefined });
    expect(ws.deadlines![0].basis).toMatchObject({ confirmed: false, maybeMet: true });
    // Six days ahead is urgent only once the firm stands behind it.
    const ahead = new Date(2025, 11, 25);
    expect(ws.deadlines!.filter((d) => deadlineStanding(d, ahead)).map((d) => d.id)).toEqual(["set"]);
  });
});

describe("changed evidence", () => {
  it("flags a finding whose passage is gone or whose file was replaced", () => {
    const ws = makeWorkspace(files);
    const f = quoted(ws, EMAIL, "We are ending the monthly fee and will offset what we paid.", { title: "Fee ended", summary: "The fee ended." });
    const id = f.anchor!.documentId;
    const newer = { ...ws.documents.find((d) => d.id === id)!, id: "newer", replacesDocumentId: id };
    const replaced = groundWorkspace({ ...ws, facts: [f], documents: [...ws.documents, newer] });
    expect(replaced.facts[0].stale).toBe(true);
    const gone = groundWorkspace({ ...ws, facts: [f], pagesByDocument: { ...ws.pagesByDocument, [id]: [] } });
    expect(gone.facts[0]).toMatchObject({ stale: true, verificationStatus: "unverified_inference" });
    // An attorney's own correction stands, with a warning.
    const kept = groundWorkspace({ ...ws, facts: [{ ...f, verificationStatus: "attorney_approved", summary: "Corrected." }], pagesByDocument: { ...ws.pagesByDocument, [id]: [] } });
    expect(kept.facts[0]).toMatchObject({ verificationStatus: "attorney_approved", summary: "Corrected.", stale: true });
  });

  it("stops counting a part of the case as backed when nothing checked backs it", () => {
    const element = { id: "e1", matterId: "m1", elementKey: "breach", label: "Breach", status: "supported", summary: "", supportingFactIds: ["x"], missingDetails: [] };
    expect(ground(() => [], { elements: [element] as never }).elements[0].status).toBe("missing_evidence");
  });
});

describe("agreements", () => {
  it("tells a proposal from something that was signed", () => {
    const say = (title: string, summary = "") => agreementState({ title, summary });
    expect(say("Settlement proposal sent")).toBe("proposed");
    expect(say("Draft settlement agreement")).toBe("proposed");
    expect(say("Agreement", "It has not been signed.")).toBe("proposed");
    expect(say("Operating agreement signed by both members")).toBe("signed");
    expect(say("Services agreement")).toBe("unclear");
  });
});

describe("requests for records", () => {
  const request = { record: "Bank statements for the operating account", period: "2023 to 2025" };
  const bank = (years: string) => `First Harbor Bank account statement\nPeriod ${years}\nDeposits, withdrawals and ending balance`;
  const progress = (sent: Record<string, string>, ids = Object.keys(sent)) => {
    const ws = makeWorkspace(sent);
    return uploadProgress(request, ids.map((n) => n.replace(/\W+/g, "-").toLowerCase()), ws);
  };

  it("is settled only by files that match and cover the period", () => {
    expect(progress({}).state).toBe("none");
    expect(progress({ "menu.pdf": "Soup of the day" }).state).toBe("unrelated");
    expect(progress({ "a.pdf": bank("2023") })).toMatchObject({ state: "partial", message: expect.stringContaining("2024 and 2025") });
    expect(progress({ "a.pdf": bank("2023"), "b.pdf": bank("2024"), "c.pdf": bank("2025") }).state).toBe("matched");
  });

  it("opens again when the file is deleted, and says when a file can't be read", () => {
    const ws = makeWorkspace({ "all.pdf": bank("2023, 2024, 2025") });
    const item = { id: "w1", kind: "missing_documents", status: "awaiting_client", title: "x", detail: "", evidence: { disputedPoint: "p", ...request, route: "client" } } as unknown as WorkItem;
    const links = [{ key: "work-w1", documentId: "all-pdf" }];
    expect(withUploads(item, links, ws).status).toBe("completed");
    expect(withUploads(item, links, { ...ws, documents: [] }).status).toBe("awaiting_client");
    const broken = { ...ws, documents: [{ ...ws.documents[0], ingestionStatus: "corrupt_unreadable" as const }] };
    expect(withUploads(item, links, broken)).toMatchObject({ status: "awaiting_client", uploads: { state: "failed" } });
  });

  it("matches a file by name only when one request fits", () => {
    const asked = [{ key: "a", record: "2024 tax return" }, { key: "b", record: "Merchant statements" }];
    expect(requestNamedBy("Tax Return 2024.pdf", asked)).toBe("a");
    expect(requestNamedBy("scan.pdf", asked)).toBeUndefined();
  });

  it("asks the client only for what they hold, and gives the rest to the firm", () => {
    const step = (id: string, record: string, route: "client" | "firm") => ({
      id, title: `Get ${record}`, whyItMatters: "", priority: "this_week", category: "documentation", checklist: [], evidence: { disputedPoint: "Lost income", record, route },
    });
    const ws = ground(() => [], {
      matter: { clientNextSteps: [
        step("tax", "2024 tax returns", "client"),
        step("expert", "A valuation report from the expert", "firm"),
        step("subpoena", "Subpoena the bank for its records", "client"),
        { ...step("old", "all records", "client"), category: "preserve_evidence" },
      ] } as never,
    });
    expect(resolveClientNextSteps(ws).map((s) => s.id)).toEqual(["tax"]);
    expect(resolveFirmSteps(ws).map((s) => s.id)).toEqual(["expert", "subpoena"]);
    // An upload is never ticked off by hand.
    const [task] = openTasks(ws, { audience: "client", userId: "u" });
    expect(task.action).toBe("upload");
    expect(task.editable).toBeUndefined();
  });

  it("knows which papers only counsel prepares", () => {
    for (const ask of ["Draft a subpoena for the bank", "Write a notice of default", "Prepare a pre-arbitration mediation demand", "Make me a demand letter"]) {
      expect(restrictedRequest(ask), ask).toBeTruthy();
    }
    expect(restrictedRequest("Summarize my case")).toBeFalsy();
  });
});

describe("document titles", () => {
  const titles = (text: string, record: string) =>
    findUnsupported(text, prepareMaterial(record), { titles: "all" }).filter((c) => c.kind === "title").map((c) => c.text);

  it("accepts a signed agreement only when the record shows a signature", () => {
    const text = "Signed Master Services Agreement on record.";
    expect(titles(text, "MASTER SERVICES AGREEMENT\nSigned and executed by /s/ Dana Lin.")).toEqual([]);
    expect(titles(text, "MASTER SERVICES AGREEMENT\nDraft for discussion.")).toEqual(["Signed Master Services Agreement"]);
    expect(titles("Signed Settlement Release Agreement on record.", "MASTER SERVICES AGREEMENT\nSigned by Dana Lin.")).toHaveLength(1);
  });
});

describe("Names that end in a period", () => {
  const written = (opposingParty: string) => {
    const ws = makeWorkspace({}, { matter: { opposingParty, jurisdiction: "", disputeType: "" } });
    return [buildCaseSummary(ws, "client")[0].lines[0], buildCaseMemo(ws, []).sections[0].body];
  };

  it("end the sentence themselves, and other names get a period", () => {
    const [summary, memo] = written("Redwood Retail Group Inc.");
    expect(summary).toBe("This is a legal dispute with Redwood Retail Group Inc.");
    expect(memo).toMatch(/^Arden Vale has a dispute with Redwood Retail Group Inc\.\s+No facts/);
    expect(written("RSD Media")[0]).toBe("This is a legal dispute with RSD Media.");
  });
});
