import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import { addAuditEvent, getMatterWorkspace, getMatterWorkspaceForUser, saveLikelihood } from "@/lib/domain/db";
import { LIKELIHOOD_METHOD, readAssessment } from "@/lib/domain/likelihood";
import { sourceVersion } from "@/lib/domain/source-version";
import type { LikelihoodAssessment } from "@/lib/domain/types";

/** Counsel records an assessment. Another attorney approves it or sends it back. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const { user, matter } = guard;
  const roleError = await requireRole(user, ["attorney"]);
  if (roleError) return roleError;

  const ws = await getMatterWorkspace(id);
  if (!ws) return NextResponse.json({ error: "Case not found." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const current = ws.likelihood?.assessment;
  let next: LikelihoodAssessment;
  let said: string;

  if (body.decision === "approve" || body.decision === "return") {
    if (!current || current.id !== body.assessmentId || current.status !== "awaiting_review") {
      return NextResponse.json({ error: "This assessment changed. Open it again." }, { status: 409 });
    }
    if (current.preparedById === user.id) {
      return NextResponse.json({ error: "Someone other than the person who prepared it has to review it." }, { status: 403 });
    }
    if (current.evidenceVersion !== sourceVersion(ws)) {
      return NextResponse.json({ error: "The record changed since this was prepared. It has to be assessed again." }, { status: 409 });
    }
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
    if (body.decision === "return" && !note) {
      return NextResponse.json({ error: "Say what needs to change." }, { status: 400 });
    }
    next = {
      ...current,
      status: body.decision === "approve" ? "reviewed" : "returned",
      reviewedById: user.id,
      reviewedByName: user.fullName,
      reviewedAt: new Date().toISOString(),
      reviewNote: note || undefined,
    };
    said = body.decision === "approve" ? "approved the outcome assessment" : `returned the outcome assessment: ${note}`;
  } else {
    const input = readAssessment(body, ws);
    if ("error" in input) return NextResponse.json(input, { status: 400 });
    next = {
      ...input,
      id: crypto.randomUUID(),
      method: LIKELIHOOD_METHOD,
      status: "awaiting_review",
      evidenceVersion: sourceVersion(ws),
      preparedById: user.id,
      preparedByName: user.fullName,
      preparedAt: new Date().toISOString(),
    };
    said = `assessed the outcome with ${next.factors.length} cited points and sent it for review`;
  }

  if (!(await saveLikelihood(id, next, current?.id))) {
    return NextResponse.json({ error: "Someone else changed this assessment. Open it again." }, { status: 409 });
  }
  await addAuditEvent(id, "attorney", "LIKELIHOOD_ASSESSMENT", `${user.fullName} ${said}.`);
  await logAdminCrossAccess({ user, matter, eventType: "ADMIN_MATTER_MODIFIED", detail: `Changed the outcome assessment on "${matter.title}".` });
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, user) });
}
