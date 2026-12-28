import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { getUserById, revokeAllUserSessions } from "@/lib/auth/auth";
import { getAdminUserProfile } from "@/lib/domain/admin-users";
import { logSecurityEvent } from "@/lib/domain/db";

/** Signs another user out everywhere. */
export async function POST(
  _req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const { userId } = await context.params;
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  if (userId === auth.user.id) {
    return NextResponse.json(
      { error: "Use your account settings to sign out your other sessions." },
      { status: 400 }
    );
  }
  const target = await getUserById(userId);
  if (!target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }
  await revokeAllUserSessions(userId);
  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "ADMIN_SESSIONS_REVOKED",
    detail: `Admin ${auth.user.email} signed ${target.email} out of all sessions.`,
  });
  return NextResponse.json({ user: await getAdminUserProfile(userId) });
}
