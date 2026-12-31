import crypto from "node:crypto";
import type { LegalDraft, MatterWorkspace } from "@/lib/domain/types";
import { sourceHolds } from "./review-steps";

/** A fingerprint of the passages a document rests on, as they are now. */
export function citedSourcesVersion(
  draft: Pick<LegalDraft, "citations">,
  ws: Pick<MatterWorkspace, "documents" | "pagesByDocument">
): string {
  const parts = draft.citations.map((c) => [
    c.documentId,
    ws.documents.find((d) => d.id === c.documentId)?.sha256 ?? null,
    ws.documents.some((d) => d.replacesDocumentId === c.documentId),
    sourceHolds(c, ws),
  ]);
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/** Marks a check as out of date when a source changed under it. */
export function withSourceCheck(draft: LegalDraft, ws: MatterWorkspace): LegalDraft {
  const v = draft.review?.verified;
  if (!v || v.sourcesVersion === citedSourcesVersion(draft, ws)) return draft;
  return { ...draft, review: { ...draft.review!, verified: { ...v, stale: true } } };
}
