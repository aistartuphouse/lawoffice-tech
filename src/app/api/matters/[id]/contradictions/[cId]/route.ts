import { NextResponse } from "next/server";
import { requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatterWorkspaceForUser,
  toggleContradictionResolved,
} from "@/lib/domain/db";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; cId: string }> }
) {
  const { id, cId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const body = await req.json();
  const resolved = Boolean(body.resolved);

  if (!(await toggleContradictionResolved(id, cId, resolved))) {
    return NextResponse.json({ error: "Alert not found" }, { status: 404 });
  }
  await addAuditEvent(
    id,
    "attorney",
    resolved ? "CONTRADICTION_RESOLVED" : "CONTRADICTION_REOPENED",
    `Alert ${cId} marked ${resolved ? "resolved" : "open"}.`
  );

  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  return NextResponse.json({ workspace });
}
