import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  buildPacketPdf,
  exhibitLetter,
  formatDate,
  packetFilename,
  selectExhibits,
  sortFactsChronologically,
} from "@/lib/export/court-packets";
import type {
  ExtractedFact,
  MatterWorkspace,
  UploadedDocument,
} from "@/lib/domain/types";

async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false });
  const pdf = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    pages.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  await task.destroy();
  return pages;
}

async function onePagePdf(text: string): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  const page = d.addPage([612, 792]);
  page.drawText(text, { x: 72, y: 700, size: 14, font: await d.embedFont(StandardFonts.Helvetica) });
  return d.save();
}

function doc(partial: Partial<UploadedDocument> & Pick<UploadedDocument, "id" | "filename">): UploadedDocument {
  return {
    matterId: "m1",
    mimeType: "application/pdf",
    sizeBytes: 100,
    sha256: "a".repeat(64),
    docKind: "other",
    ingestionStatus: "parsed_ok",
    pageCount: 1,
    storagePath: `/data/${partial.filename}`,
    uploadedAt: "2026-01-05T10:00:00.000Z",
    ...partial,
  };
}

function fact(partial: Partial<ExtractedFact> & Pick<ExtractedFact, "id" | "title">): ExtractedFact {
  return {
    matterId: "m1",
    category: "event",
    summary: `${partial.title} summary`,
    sourceType: "primary_document",
    verificationStatus: "verified_quote",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function workspace(): MatterWorkspace {
  const documents = [
    doc({ id: "d-ledger", filename: "ledger.csv", mimeType: "text/csv", docKind: "invoice_ledger" }),
    doc({ id: "d-msa", filename: "MSA.pdf", docKind: "contract", pageCount: 1 }),
    doc({ id: "d-dup", filename: "MSA copy.pdf", docKind: "contract", ingestionStatus: "duplicate" }),
    doc({ id: "d-broken", filename: "receipt.pdf", docKind: "other", ingestionStatus: "corrupt_unreadable", pageCount: 0 }),
  ];
  return {
    matter: {
      id: "m1",
      title: "Apex Logistics v. Meridian → Supply",
      clientName: "Apex Logistics",
      clientEmail: "ops@apex.example",
      opposingParty: "Meridian Supply",
      opposingAliases: ["Meridian"],
      jurisdiction: "California",
      disputeType: "Unpaid invoices",
      claimedAmountCents: 500000,
      clientSummary: "They stopped paying — emoji \u{1F600} and 中文 must not break the export.",
      stage: "attorney_review",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      liabilityCapCents: 400000,
      legalPlan: {
        executiveThesis: "SECRET-THESIS",
        winningLeverage: [],
        keyVulnerabilities: ["SECRET-VULN"],
        steps: [],
      },
      isSample: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    documents,
    pagesByDocument: {
      "d-ledger": [{ id: "p1", documentId: "d-ledger", pageNumber: 1, textContent: "INV-1001,2026-02-01,5000.00" }],
      "d-msa": [{ id: "p2", documentId: "d-msa", pageNumber: 1, textContent: "Master Services Agreement" }],
    },
    facts: [
      fact({
        id: "f-late",
        title: "Invoice unpaid",
        eventDate: "2026-03-01",
        category: "payment",
        amountCents: 500000,
        anchor: {
          documentId: "d-ledger",
          documentName: "ledger.csv",
          pageNumber: 1,
          verbatimQuote: "INV-1001",
          charStart: 0,
          charEnd: 8,
          matchConfidence: "exact",
        },
      }),
      fact({
        id: "f-early",
        title: "Contract signed",
        eventDate: "2026-01-10",
        anchor: {
          documentId: "d-msa",
          documentName: "MSA.pdf",
          pageNumber: 1,
          verbatimQuote: "Master Services Agreement",
          charStart: 0,
          charEnd: 25,
          matchConfidence: "exact",
        },
      }),
      fact({ id: "f-rejected", title: "REJECTED-FACT", verificationStatus: "attorney_rejected" }),
      fact({ id: "f-guess", title: "AI-GUESS-FACT", verificationStatus: "unverified_inference", sourceType: "ai_inference" }),
    ],
    elements: [
      {
        id: "e1",
        matterId: "m1",
        elementKey: "formation",
        label: "A contract was formed",
        status: "supported",
        summary: "Both parties signed the MSA.",
        supportingFactIds: ["f-early"],
        missingDetails: [],
      },
    ],
    contradictions: [
      { id: "c1", matterId: "m1", severity: "warning", title: "Credit dispute", description: "A credit is unexplained.", relatedFactIds: [], resolved: false },
    ],
    questions: [],
    auditEvents: [],
    timings: [],
    metrics: {
      coverage: { totalFiles: 4, parsedOk: 2, ocrCompleted: 0, pendingAiScan: 0, ocrNeeded: 0, duplicates: 1, unreadableOrUnsupported: 1 },
      totalFacts: 4,
      verifiedQuoteFacts: 2,
      attorneyApprovedFacts: 0,
      attorneyRejectedFacts: 1,
      unverifiedInferenceFacts: 1,
      clientClaimFacts: 0,
      provenancePassRate: 50,
      unresolvedContradictions: 1,
      pendingClarifications: 0,
      totalClarifications: 0,
    },
  };
}

describe("packet helpers", () => {
  it("letters exhibits like a court does", () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(exhibitLetter)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA"]);
  });

  it("orders exhibits contracts first and drops duplicates", () => {
    const labels = selectExhibits(workspace().documents).map((e) => `${e.label}:${e.doc.id}`);
    expect(labels).toEqual(["A:d-msa", "B:d-ledger", "C:d-broken"]);
  });

  it("formats ISO dates without a time-zone shift", () => {
    expect(formatDate("2026-03-01")).toBe("Mar 1, 2026");
    expect(formatDate(undefined)).toBe("Undated");
  });

  it("sorts facts by date with undated facts last", () => {
    const ids = sortFactsChronologically(workspace().facts).map((f) => f.id);
    expect(ids.slice(0, 2)).toEqual(["f-early", "f-late"]);
  });

  it("builds safe file names", () => {
    expect(packetFilename("binder", "A v. B / C")).toBe("A_v_B_C_Court_Binder.pdf");
    expect(packetFilename("intake", "X")).toBe("X_Intake_Packet.pdf");
  });
});

describe("courtroom binder", () => {
  it("puts only court-ready facts in the hearing copy and attaches the originals", async () => {
    const msa = await onePagePdf("ORIGINAL-MSA-PAGE");
    const bytes = await buildPacketPdf(workspace(), {
      kind: "binder",
      now: new Date("2026-04-01T12:00:00Z"),
      readOriginal: (d) => (d.id === "d-msa" ? msa : null),
    });
    const pages = await pdfText(bytes);
    const stop = pages.findIndex((p) => p.includes("PART 2 - PRESENTER'S NOTES") && p.includes("STOP"));
    expect(stop).toBeGreaterThan(0);
    const hearing = pages.slice(0, stop).join("\n");
    const notes = pages.slice(stop).join("\n");

    // Original PDF page is reproduced and stamped.
    expect(hearing).toContain("ORIGINAL-MSA-PAGE");
    expect(hearing).toContain("EXHIBIT A-1");
    // Text copy for the CSV, and a bring-the-original sheet for the broken file.
    expect(hearing).toContain("INV-1001,2026-02-01,5000.00");
    expect(hearing).toContain("ORIGINAL COULD NOT BE REPRODUCED");
    // Citations point at exhibit letters.
    expect(hearing).toContain("Ex. A, p. 1");
    expect(hearing).toContain("Ex. B, p. 1");

    // Nothing the court should not see.
    expect(hearing).not.toContain("REJECTED-FACT");
    expect(hearing).not.toContain("AI-GUESS-FACT");
    expect(hearing).not.toContain("SECRET-VULN");
    expect(hearing).not.toContain("Credit dispute");
    expect(hearing).not.toContain("Both parties signed the MSA.");
    expect(hearing).not.toContain("limitation-of-liability");

    // Those belong in the presenter's notes instead (rejected facts nowhere).
    expect(notes).toContain("AI-GUESS-FACT");
    expect(notes).toContain("SECRET-VULN");
    expect(notes).toContain("Credit dispute");
    expect(notes).not.toContain("REJECTED-FACT");
    expect(notes).toContain("Exhibit B (ledger.csv) is included as a text copy");

    // Every page after the cover is numbered.
    expect(pages[pages.length - 1]).toContain(`Page ${pages.length} of ${pages.length}`);
  });

  it("survives characters the standard PDF fonts cannot encode", async () => {
    const bytes = await buildPacketPdf(workspace(), { kind: "binder" });
    const text = (await pdfText(bytes)).join("\n");
    expect(text).toContain("Apex Logistics v. Meridian -> Supply");
  });
});

describe("intake packet", () => {
  it("is marked confidential and lists every fact with its status", async () => {
    const bytes = await buildPacketPdf(workspace(), { kind: "intake" });
    const text = (await pdfText(bytes)).join("\n");
    expect(text).toContain("CONFIDENTIAL");
    expect(text).toContain("REJECTED-FACT");
    expect(text).toContain("Rejected");
    expect(text).toContain("AI inference");
    expect(text).toContain("SECRET-THESIS");
    expect(text).toContain("MSA copy.pdf");
  });

  it("omits the strategy section when the matter has no plan (client view)", async () => {
    const ws = workspace();
    delete ws.matter.legalPlan;
    const text = (await pdfText(await buildPacketPdf(ws, { kind: "intake" }))).join("\n");
    expect(text).not.toContain("SECRET-THESIS");
    expect(text).not.toContain("Attorney Strategy");
  });
});

describe("binder follows the client's side", () => {
  const assessed = (role: "plaintiff" | "defendant", source: "ai" | "user") => ({
    role,
    source,
    confidence: "high" as const,
    rationale: "test",
    evidence: [],
    decidedAt: "2026-01-01T00:00:00.000Z",
  });

  it("offers both requests while the side is unknown", async () => {
    const text = (await pdfText(await buildPacketPdf(workspace(), { kind: "binder" }))).join("\n");
    expect(text).toContain("(check one)");
    expect(text).toContain("Decide which side you are on");
  });

  it("asks for judgment for a plaintiff and ticks the cover", async () => {
    const ws = workspace();
    ws.matter.clientRole = assessed("plaintiff", "user");
    const pages = await pdfText(await buildPacketPdf(ws, { kind: "binder" }));
    expect(pages[0]).toContain("[X] Plaintiff / Claimant");
    const text = pages.join("\n");
    expect(text).toContain("A judgment in our favor of $5,000.00");
    expect(text).not.toContain("be dismissed");
    expect(text).not.toContain("(check one)");
    expect(text).not.toContain("Confirm you are the");
  });

  it("asks for dismissal for a defendant and asks to confirm an AI answer", async () => {
    const ws = workspace();
    ws.matter.clientRole = assessed("defendant", "ai");
    const pages = await pdfText(await buildPacketPdf(ws, { kind: "binder" }));
    expect(pages[0]).toContain("[X] Defendant / Respondent");
    const text = pages.join("\n");
    expect(text).toContain("That the claim against us for $5,000.00 be dismissed");
    expect(text).not.toContain("A judgment in our favor");
    expect(text).toContain("Points in Dispute and Our Evidence");
    expect(text).toContain("Confirm you are the defendant");
  });
});

describe("long content", () => {
  it("continues a table row taller than a page instead of cutting it off", async () => {
    const ws = workspace();
    const long = Array.from({ length: 400 }, (_, i) => `sentence ${i} of a very long email thread.`).join(" ");
    ws.facts[0].summary = `${long} END-OF-LONG-ROW`;
    const pages = await pdfText(await buildPacketPdf(ws, { kind: "binder" }));
    const text = pages.join("\n");
    expect(text).toContain("END-OF-LONG-ROW");
    expect(text).toContain("sentence 399");
    // Text drawn below the page edge is still extractable, so check placement:
    // the row must actually continue onto later pages.
    const startPage = pages.findIndex((p) => p.includes("sentence 0 of"));
    const endPage = pages.findIndex((p) => p.includes("END-OF-LONG-ROW"));
    expect(endPage).toBeGreaterThan(startPage + 1);
  });
});

describe("clickable table of contents links", () => {
  async function extractTocLinks(bytes: Uint8Array) {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false });
    const pdf = await task.promise;
    const tocPage = await pdf.getPage(2); // Cover is page 1; TOC starts on page 2
    const annots = await tocPage.getAnnotations();
    const linkAnnots = annots.filter((a: { subtype?: string }) => a.subtype === "Link");
    const targetPages: number[] = [];
    for (const a of linkAnnots) {
      if (Array.isArray(a.dest) && a.dest[0]) {
        const idx = await pdf.getPageIndex(a.dest[0]);
        targetPages.push(idx);
      }
    }
    const pageTexts: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const c = await (await pdf.getPage(i)).getTextContent();
      pageTexts.push(c.items.map((it) => ("str" in it ? it.str : "")).join(" "));
    }
    await task.destroy();
    return { linkAnnots, targetPages, pageTexts };
  }

  it("adds internal GoTo link annotations to every TOC entry in the courtroom binder", async () => {
    const bytes = await buildPacketPdf(workspace(), { kind: "binder" });
    const { linkAnnots, targetPages, pageTexts } = await extractTocLinks(bytes);
    expect(linkAnnots.length).toBeGreaterThanOrEqual(10);
    expect(targetPages.length).toBe(linkAnnots.length);
    // Target pages must point to actual sections after the TOC (page index >= 2)
    expect(targetPages.every((idx) => idx >= 2 && idx < pageTexts.length)).toBe(true);
    // Confirm one of the links lands on the Summary of the Dispute page and one on Presenter's Notes
    expect(
      targetPages.some((idx) => pageTexts[idx].includes("SUMMARY OF THE DISPUTE"))
    ).toBe(true);
    expect(
      targetPages.some((idx) => pageTexts[idx].includes("PART 2 - PRESENTER'S NOTES"))
    ).toBe(true);
  });

  it("adds internal GoTo link annotations to every TOC entry in the intake packet", async () => {
    const bytes = await buildPacketPdf(workspace(), { kind: "intake" });
    const { linkAnnots, targetPages, pageTexts } = await extractTocLinks(bytes);
    expect(linkAnnots.length).toBeGreaterThanOrEqual(8);
    expect(targetPages.length).toBe(linkAnnots.length);
    expect(
      targetPages.some((idx) => pageTexts[idx].includes("CLIENT AND MATTER"))
    ).toBe(true);
    expect(
      targetPages.some((idx) => pageTexts[idx].includes("DOCUMENT INVENTORY"))
    ).toBe(true);
  });
});
