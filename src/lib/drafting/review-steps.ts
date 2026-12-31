import type { DraftReview, LegalDraft, MatterWorkspace } from "@/lib/domain/types";

/*
 * Preparing, verifying, approving and filing a document are four steps by at
 * least two people:
 *   - whoever wrote any of it can't verify it
 *   - whoever verified it can't approve it
 *   - only an attorney approves, and only the version that was verified
 *   - filing is recorded afterwards, for the version that was approved
 * Any change to the words, or to a source they rest on, undoes the earlier
 * steps. The review route enforces this; the screens only explain it. Safe to
 * use in the browser.
 */

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** Whether a quoted passage is still on the page the document says it is on. */
export function sourceHolds(
  c: LegalDraft["citations"][number],
  ws: Pick<MatterWorkspace, "documents" | "pagesByDocument">
): boolean {
  const page = ws.pagesByDocument[c.documentId]?.find((p) => p.pageNumber === c.pageNumber);
  return Boolean(
    page && ws.documents.some((d) => d.id === c.documentId) && flat(page.textContent).includes(flat(c.verbatimQuote))
  );
}

/** Numbers of the sources that no longer support the document. */
export const missingSources = (draft: Pick<LegalDraft, "citations">, ws: MatterWorkspace): number[] =>
  draft.citations.flatMap((c, i) => (sourceHolds(c, ws) ? [] : [i + 1]));

export const isPreparer = (draft: LegalDraft, userId: string) =>
  draft.createdByUserId === userId ||
  draft.lastEditedByUserId === userId ||
  Boolean(draft.review?.preparedBy?.includes(userId));

/** The check of this exact version, if it still holds. */
export function currentVerification(draft: LegalDraft): NonNullable<DraftReview["verified"]> | undefined {
  const v = draft.review?.verified;
  return v && v.version === (draft.version ?? 1) && !v.stale ? v : undefined;
}

/** Where a document stands, in the words every screen uses. */
export function draftStanding(draft: LegalDraft): { label: string; tone: "ok" | "warn" | "ai" } {
  const { review } = draft;
  if (review?.filed) return { label: "Filed or sent", tone: "ok" };
  if (review?.verified?.stale) return { label: "A source changed, verify again", tone: "warn" };
  if (draft.status === "ready_for_submission") return { label: "Approved", tone: "ok" };
  if (review?.returned) return { label: "Returned for correction", tone: "warn" };
  if (currentVerification(draft)) return { label: "Human-verified, not approved", tone: "ai" };
  return { label: "Draft, not verified", tone: "warn" };
}

/** What a client reads leaves out who checked it and how. */
export function draftForClient(draft: LegalDraft): LegalDraft {
  const { review: _review, lastEditedByUserId: _editor, ...rest } = draft;
  void _review;
  void _editor;
  return rest;
}
