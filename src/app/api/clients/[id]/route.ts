import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { getClientProfileForUser, logSecurityEvent } from "@/lib/domain/db";

/** Account details for a client who shares a case with the signed-in attorney. */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["attorney", "staff"]);
  if (roleError) return roleError;

  const client = await getClientProfileForUser(auth.user, id);
  if (!client) {
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "CLIENT_PROFILE_ACCESS_DENIED",
      detail: `User ${auth.user.email} (${auth.user.role}) requested a client account outside their cases.`,
    });
    return NextResponse.json({ error: "Client not found." }, { status: 404 });
  }
  return NextResponse.json({ client });
}
