import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  addStageTiming,
  getMatterWorkspaceForUser,
  insertClarificationQuestion,
  updateFactVerification,
} from "@/lib/domain/db";
import { readEventDate } from "@/lib/domain/timeline-input";
import { isVerificationStatus } from "@/lib/domain/validation";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; factId: string }> }
) {
  const { id, factId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const body = await req.json();

  const verificationStatus = body.verificationStatus;
  if (!isVerificationStatus(verificationStatus)) {
    return NextResponse.json(
      { error: "A valid verificationStatus is required" },
      { status: 400 }
    );
  }

  const date = body.eventDate === undefined ? undefined : readEventDate(body.eventDate);
  if (date === null) {
    return NextResponse.json(
      { error: "Enter one date, such as 2004, March 2004 or March 5, 2004." },
      { status: 400 }
    );
  }

  const updated = await updateFactVerification(id, factId, {
    verificationStatus,
    eventDate: date && (date.eventDate ?? null),
    summary: body.summary !== undefined ? String(body.summary) : undefined,
    attorneyNote:
      body.attorneyNote !== undefined ? String(body.attorneyNote) : undefined,
  });

  if (!updated) {
    return NextResponse.json({ error: "Fact not found" }, { status: 404 });
  }

  if (
    verificationStatus === "needs_client_clarification" &&
    body.clarificationQuestion
  ) {
    await insertClarificationQuestion({
      id: crypto.randomUUID(),
      matterId: id,
      question: String(body.clarificationQuestion).trim(),
      reason: `Flagged by attorney during verification of "${updated.title}".`,
      relatedFactId: factId,
      status: "pending",
    });
  }

  if (typeof body.reviewDurationMs === "number" && body.reviewDurationMs > 0) {
    await addStageTiming(
      id,
      "attorney_review",
      body.reviewDurationMs,
      "attorney",
      `Verified item: ${updated.title}`
    );
  }

  await addAuditEvent(
    id,
    "attorney",
    `FACT_${verificationStatus.toUpperCase()}`,
    `${guard.user.fullName} marked "${updated.title}" ${verificationStatus}${
      date ? `, dated ${updated.eventDate ?? "unknown"}` : ""
    }${updated.attorneyNote ? ` Note: ${updated.attorneyNote}` : ""}.`
  );

  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  return NextResponse.json({ workspace });
}
