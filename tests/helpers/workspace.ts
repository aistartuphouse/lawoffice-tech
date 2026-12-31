import type { DocumentPage, ExtractedFact, Matter, MatterWorkspace, UploadedDocument } from "@/lib/domain/types";

/** A made-up case for tests of pure functions. Every name and figure is invented. */
export function makeWorkspace(
  files: Record<string, string | string[]>,
  over: Partial<Omit<MatterWorkspace, "matter">> & { matter?: Partial<Matter> } = {}
): MatterWorkspace {
  const { matter, ...rest } = over;
  const documents: UploadedDocument[] = [];
  const pagesByDocument: Record<string, DocumentPage[]> = {};
  for (const [filename, text] of Object.entries(files)) {
    const id = filename.replace(/\W+/g, "-").toLowerCase();
    const pages = Array.isArray(text) ? text : [text];
    documents.push({
      id, matterId: "m1", filename, mimeType: "application/pdf", sizeBytes: 1, sha256: id, docKind: "other",
      ingestionStatus: "parsed_ok", pageCount: pages.length, storagePath: "", uploadedAt: "2026-01-01T00:00:00Z",
    });
    pagesByDocument[id] = pages.map((textContent, i) => ({
      id: `${id}-${i + 1}`, documentId: id, pageNumber: i + 1, textContent, readabilityStatus: "parsed_ok",
    }));
  }
  return {
    documents, pagesByDocument, facts: [], elements: [], contradictions: [], questions: [], deadlines: [],
    auditEvents: [], timings: [], ...rest,
    matter: {
      id: "m1", title: "Arden v. RSD Media", clientName: "Arden Vale", opposingParty: "RSD Media", opposingAliases: [],
      jurisdiction: "Nevada", disputeType: "Contract Dispute", clientSummary: "", stage: "attorney_review",
      urgency: "normal", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...matter,
    },
  } as unknown as MatterWorkspace;
}

/** A finding quoted from one of the files. */
export function quoted(ws: MatterWorkspace, filename: string, quote: string, over: Partial<ExtractedFact> = {}): ExtractedFact {
  const doc = ws.documents.find((d) => d.filename === filename)!;
  const page = ws.pagesByDocument[doc.id].find((p) => p.textContent.includes(quote));
  const charStart = page?.textContent.indexOf(quote) ?? 0;
  return {
    id: over.id ?? `f-${ws.facts.length + 1}`, matterId: "m1", category: "event", title: "Finding", summary: "",
    sourceType: "primary_document", verificationStatus: page ? "verified_quote" : "unverified_inference",
    anchor: {
      documentId: doc.id, documentName: filename, pageNumber: page?.pageNumber ?? 1, verbatimQuote: quote,
      charStart, charEnd: charStart + quote.length, matchConfidence: page ? "exact" : "none",
    },
    createdAt: "2026-01-01T00:00:00Z", ...over,
  };
}
