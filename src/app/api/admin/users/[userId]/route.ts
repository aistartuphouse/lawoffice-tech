import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { mayManageFirmAccounts } from "@/lib/auth/super-admin";
import { getAdminUserProfile } from "@/lib/domain/admin-users";

/** One account's details, for administrators. */
export async function GET(
  _req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const { userId } = await context.params;
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const user = await getAdminUserProfile(userId);
  if (!user) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }
  return NextResponse.json({ user: { ...user, managedByViewer: await mayManageFirmAccounts(auth.user) } });
}
