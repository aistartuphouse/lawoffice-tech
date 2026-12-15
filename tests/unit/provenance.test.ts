import { describe, expect, it } from "vitest";
import type { DocumentPage, UploadedDocument } from "@/lib/domain/types";
import { verifyQuoteAnchor } from "@/lib/pipeline/provenance";

const doc: UploadedDocument = {
  id: "doc-1",
  matterId: "m-1",
  filename: "MSA.pdf",
  mimeType: "application/pdf",
  sizeBytes: 1200,
  sha256: "abc",
  docKind: "contract",
  ingestionStatus: "parsed_ok",
  pageCount: 2,
  storagePath: "",
  uploadedAt: "2026-03-01T00:00:00Z",
};

const pagesByDocument: Record<string, DocumentPage[]> = {
  "doc-1": [
    {
      id: "p1",
      documentId: "doc-1",
      pageNumber: 1,
      textContent: "This Master Services Agreement is entered into by Apex Logistics Inc.",
    },
    {
      id: "p2",
      documentId: "doc-1",
      pageNumber: 2,
      textContent:
        "8.2 Notice and Cure.\nEach party must give 15 calendar days’ written notice prior to termination.\n10.1 Aggregate liability shall not exceed $40,000.00.",
    },
  ],
};

describe("verifyQuoteAnchor", () => {
  it("matches exact quotes and finds accurate character spans", () => {
    const anchor = verifyQuoteAnchor(
      {
        documentId: "doc-1",
        preferredPage: 2,
        verbatimQuote: "Aggregate liability shall not exceed $40,000.00.",
      },
      [doc],
      pagesByDocument
    );
    expect(anchor.matchConfidence).toBe("exact");
    expect(anchor.pageNumber).toBe(2);
    expect(
      pagesByDocument["doc-1"][1].textContent.slice(anchor.charStart, anchor.charEnd)
    ).toBe("Aggregate liability shall not exceed $40,000.00.");
  });

  it("matches smart-quote/whitespace variations and auto-corrects off-by-one page numbers", () => {
    const anchor = verifyQuoteAnchor(
      {
        documentId: "doc-1",
        preferredPage: 1, // deliberately wrong preferred page
        verbatimQuote: "give 15 calendar days' written   notice prior to termination.",
      },
      [doc],
      pagesByDocument
    );
    expect(anchor.matchConfidence).toBe("normalized");
    expect(anchor.pageNumber).toBe(2);
    expect(anchor.charStart).toBeGreaterThanOrEqual(0);
  });

  it("rejects fabricated quotes with matchConfidence=none", () => {
    const anchor = verifyQuoteAnchor(
      {
        documentId: "doc-1",
        preferredPage: 2,
        verbatimQuote: "Liquidated damages of $500,000 shall apply automatically.",
      },
      [doc],
      pagesByDocument
    );
    expect(anchor.matchConfidence).toBe("none");
    expect(anchor.charStart).toBe(-1);
  });
});
