import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { getUserById } from "@/lib/auth/auth";
import { listUserSecurityEvents } from "@/lib/domain/admin-users";

/** The most recent audit log entries for actions one account took. */
export async function GET(
  _req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const { userId } = await context.params;
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  if (!(await getUserById(userId))) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }
  return NextResponse.json({ events: await listUserSecurityEvents(userId) });
}
