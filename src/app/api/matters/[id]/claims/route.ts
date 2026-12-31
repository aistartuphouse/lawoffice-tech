import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import { addAuditEvent, getMatterWorkspaceForUser, settleClaim } from "@/lib/domain/db";

const PLACES = ["element", "flag", "question", "plan", "step"] as const;

/** Removes wording the record doesn't support from something Steve wrote. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as { where?: unknown; refId?: unknown };
  const where = PLACES.find((p) => p === body.where);
  if (!where || typeof body.refId !== "string") {
    return NextResponse.json({ error: "Choose the statement to correct." }, { status: 400 });
  }
  const replaced = await settleClaim(id, where, body.refId);
  if (replaced === null) {
    return NextResponse.json({ error: "That statement was already corrected." }, { status: 409 });
  }
  await addAuditEvent(
    id,
    "attorney",
    "UNSUPPORTED_CLAIM_REMOVED",
    `${guard.user.fullName} removed wording the files don't support. It read: ${replaced.slice(0, 1000)}`
  );
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MATTER_MODIFIED",
    detail: `Removed an unsupported statement on "${guard.matter.title}".`,
  });
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, guard.user) });
}
