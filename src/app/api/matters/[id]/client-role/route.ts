import { NextResponse } from "next/server";
import { requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatter,
  getMatterWorkspace,
  getMatterWorkspaceForUser,
  setClientRoleAssessment,
} from "@/lib/domain/db";
import { CLIENT_ROLE_LABELS, isClientRole } from "@/lib/domain/client-role-labels";
import type { ClientRoleAssessment } from "@/lib/domain/types";
import { publicErrorMessage } from "@/lib/errors";
import { detectClientRole } from "@/lib/pipeline/client-role";

export const maxDuration = 300;

/**
 * POST /api/matters/:id/client-role
 *   { "detect": true }                     ask the AI model which side the client is on
 *   { "role": "plaintiff" | "defendant" | "undetermined" }   set it by hand
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as { detect?: unknown; role?: unknown };
  const actor = guard.user.role === "client" ? "client" : "attorney";

  try {
    let assessment: ClientRoleAssessment;
    if (body.detect === true) {
      const ws = await getMatterWorkspace(id);
      if (!ws) return NextResponse.json({ error: "Matter not found" }, { status: 404 });
      const askedAt = new Date().toISOString();
      assessment = await detectClientRole(ws.matter, ws.documents, ws.pagesByDocument);
      // Someone set the side by hand while the AI was working: theirs wins.
      const latest = (await getMatter(id))?.clientRole;
      if (latest?.source === "user" && latest.decidedAt > askedAt) {
        return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, guard.user) });
      }
      await addAuditEvent(
        id,
        actor === "client" ? "client" : "ai_pipeline",
        "CLIENT_ROLE_DETECTED",
        `${assessment.source === "ai" ? "AI" : "Built-in rules"} assessed the client's side as ${CLIENT_ROLE_LABELS[assessment.role]} (${assessment.confidence} confidence), requested by ${guard.user.fullName}.`
      );
    } else if (isClientRole(body.role)) {
      assessment = {
        role: body.role,
        source: "user",
        confidence: "high",
        rationale: `Set by ${guard.user.fullName} (${guard.user.role}).`,
        evidence: [],
        decidedAt: new Date().toISOString(),
        decidedBy: guard.user.fullName,
      };
      await addAuditEvent(
        id,
        actor,
        "CLIENT_ROLE_SET",
        `${guard.user.fullName} set the client's side to ${CLIENT_ROLE_LABELS[body.role]}.`
      );
    } else {
      return NextResponse.json(
        { error: 'Send { "detect": true } or a "role" of plaintiff, defendant or undetermined.' },
        { status: 400 }
      );
    }

    await setClientRoleAssessment(id, assessment);
    return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, guard.user) });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Could not determine the client's side. Please try again.",
          "matters/client-role"
        ),
      },
      { status: 500 }
    );
  }
}
