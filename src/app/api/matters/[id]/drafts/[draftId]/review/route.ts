import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import { mayVerifyDrafts } from "@/lib/auth/duties";
import { listWorkItems, openWorkItem, setWorkItemStatus } from "@/lib/domain/case-activity";
import { addAuditEvent, getMatterWorkspaceForUser, logSecurityEvent, saveDraftChange } from "@/lib/domain/db";
import type { DraftReview, LegalDraft } from "@/lib/domain/types";
import { isIsoDateString } from "@/lib/domain/validation";
import { draftProblems } from "@/lib/drafting/checks";
import { citedSourcesVersion } from "@/lib/drafting/review";
import { currentVerification, isPreparer, missingSources } from "@/lib/drafting/review-steps";

const CONFIRMATIONS = ["files", "citations", "law", "claims"] as const;

/** The steps between a prepared document and one that has left the office. */
export async function POST(req: Request, context: { params: Promise<{ id: string; draftId: string }> }) {
  const { id, draftId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const { user } = guard;
  const ws = await getMatterWorkspaceForUser(id, user);
  const draft = ws?.drafts?.find((d) => d.id === draftId);
  if (!ws || !draft) return NextResponse.json({ error: "Draft not found." }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const step = (["verify", "return", "approve", "file"] as const).find((s) => s === body.step);
  if (!step) return NextResponse.json({ error: "Choose a review step." }, { status: 400 });

  const refuse = async (error: string, status = 403) => {
    if (status === 403) {
      await logSecurityEvent({
        userId: user.id,
        eventType: "DRAFT_REVIEW_DENIED",
        targetMatterId: id,
        detail: `User ${user.email} (${user.role}) was stopped from the "${step}" step on "${draft.title}": ${error}`,
      });
    }
    return NextResponse.json({ error }, { status });
  };
  if (!mayVerifyDrafts(user)) return refuse("Only the attorneys and reviewers on this case can do this.");
  if ((step === "approve" || step === "file") && user.role !== "attorney") {
    return refuse(step === "approve" ? "An attorney has to approve this document." : "An attorney records the filing.");
  }
  const version = draft.version ?? 1;
  if (body.version !== version) {
    return refuse("This document changed since you opened it. Read the current version first.", 409);
  }
  if (draft.review?.filed) return refuse("This document was already recorded as filed or sent.", 409);

  const now = new Date().toISOString();
  const by = { version, byUserId: user.id, byName: user.fullName, at: now };
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  const review: DraftReview = { ...draft.review };
  const next: LegalDraft = { ...draft, review, updatedAt: now };
  let action: string;
  let said: string;

  if (step === "verify") {
    if (isPreparer(draft, user.id)) return refuse("You wrote part of this document, so someone else has to verify it.");
    if (draft.status === "ready_for_submission") return refuse("This version is already approved.", 409);
    const missing = missingSources(draft, ws);
    if (missing.length) return refuse(`Source ${missing.join(", ")} no longer supports this document. Return it for correction.`, 409);
    const problems = draftProblems(draft, ws);
    if (problems.some((p) => p.kind === "Gap")) {
      return refuse("This document still has details marked to be verified. Return it for correction.", 409);
    }
    const seen = new Set(Array.isArray(body.checkedSources) ? body.checkedSources : []);
    const unchecked = draft.citations.map((_, i) => i + 1).filter((n) => !seen.has(n));
    if (unchecked.length) return refuse(`Open and check source ${unchecked.join(", ")} first.`, 400);
    const confirmed = (body.confirmed ?? {}) as Record<string, unknown>;
    if (!CONFIRMATIONS.every((c) => confirmed[c] === true)) {
      return refuse("Confirm the files, citations, case law and statements before you verify this.", 400);
    }
    if (problems.length && note.length < 10) {
      return refuse(`${problems.length} ${problems.length === 1 ? "statement has" : "statements have"} no source in the files. Say in the note why each one is right, or return the document.`, 400);
    }
    review.verified = {
      ...by,
      sources: draft.citations.map((c) => ({ documentId: c.documentId, documentName: c.documentName, pageNumber: c.pageNumber })),
      sourcesVersion: citedSourcesVersion(draft, ws),
      note: note || undefined,
    };
    review.returned = undefined;
    action = "LEGAL_DRAFT_VERIFIED";
    said = `verified version ${version} of "${draft.title}" against ${draft.citations.length} sources`;
  } else if (step === "return") {
    if (!note) return refuse("Say what needs to change.", 400);
    review.returned = { ...by, note };
    review.verified = undefined;
    next.status = "draft";
    next.approvedByUserId = undefined;
    next.approvedAt = undefined;
    action = "LEGAL_DRAFT_RETURNED";
    said = `returned version ${version} of "${draft.title}": ${note}`;
  } else if (step === "approve") {
    if (draft.status === "ready_for_submission") return refuse("This version is already approved.", 409);
    const verified = currentVerification(draft);
    if (!verified) {
      return refuse(
        draft.review?.verified?.stale
          ? "A source changed after this was verified. It has to be verified again."
          : "Someone else has to verify this version before you approve it.",
        409
      );
    }
    if (verified.byUserId === user.id) return refuse("You verified this version, so another attorney has to approve it.");
    next.status = "ready_for_submission";
    next.approvedByUserId = user.id;
    next.approvedAt = now;
    review.approved = by;
    action = "LEGAL_DRAFT_APPROVED";
    said = `approved version ${version} of "${draft.title}"`;
  } else {
    if (draft.status !== "ready_for_submission" || review.approved?.version !== version) {
      return refuse("Only an approved version can be recorded as filed or sent.", 409);
    }
    if (review.verified?.stale) return refuse("A source changed after this was approved. It has to be verified and approved again.", 409);
    const where = typeof body.where === "string" ? body.where.trim().slice(0, 300) : "";
    const on = typeof body.on === "string" ? body.on : "";
    if (!where || !isIsoDateString(on) || on > now.slice(0, 10)) {
      return refuse("Say where it was filed or sent, and on what date.", 400);
    }
    const confirmation = typeof body.confirmation === "string" ? body.confirmation.trim().slice(0, 200) : "";
    review.filed = { ...by, where, on, confirmation: confirmation || undefined };
    action = "LEGAL_DRAFT_FILED";
    said = `recorded version ${version} of "${draft.title}" as filed or sent to ${where} on ${on}`;
  }

  if (!(await saveDraftChange(next, { version, updatedAt: draft.updatedAt }))) {
    return refuse("Someone else changed this document. Open it again.", 409);
  }
  if (step === "approve") {
    for (const w of await listWorkItems(id)) {
      if (w.refId === draftId && w.status !== "completed") await setWorkItemStatus(id, w.id, "completed", user.id);
    }
  }
  if (step === "return") {
    await openWorkItem({
      matterId: id,
      kind: "revise_draft",
      title: `Correct "${draft.title}"`,
      detail: note,
      status: "pending",
      refType: "draft",
      refId: draftId,
      createdByUserId: user.id,
    });
  }
  await addAuditEvent(id, "attorney", action, `${user.fullName} ${said}.`);
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, user) });
}
