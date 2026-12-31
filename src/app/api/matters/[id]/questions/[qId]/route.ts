import { after, NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  addStageTiming,
  answerClarificationQuestion,
  getMatterWorkspaceForUser,
  updateFactVerification,
} from "@/lib/domain/db";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import { suggestAfterAnswer } from "@/lib/pipeline/suggestions";

/** Long enough for the suggestions to be refreshed after the reply is sent. */
export const maxDuration = 300;

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; qId: string }> }
) {
  const { id, qId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const body = await req.json();
  const answer = String(body.clientAnswer || "").trim();

  if (!answer) {
    return NextResponse.json(
      { error: "clientAnswer is required" },
      { status: 400 }
    );
  }

  const updated = await answerClarificationQuestion(id, qId, answer);
  if (!updated) {
    return NextResponse.json(
      { error: "Clarification question not found" },
      { status: 404 }
    );
  }

  if (updated.relatedFactId) {
    await updateFactVerification(id, updated.relatedFactId, {
      verificationStatus: "client_claim_unverified",
      attorneyNote: `Client clarification added: ${answer}`,
    });
  }

  if (typeof body.durationMs === "number" && body.durationMs > 0) {
    await addStageTiming(id, "client_clarification", body.durationMs, "client");
  }

  await addAuditEvent(
    id,
    "client",
    "CLARIFICATION_SUBMITTED",
    `Answered "${updated.question}": "${answer}"`
  );

  if (resolveEffectiveProvider() !== "deterministic") after(() => suggestAfterAnswer(id));
  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  return NextResponse.json({ workspace });
}
