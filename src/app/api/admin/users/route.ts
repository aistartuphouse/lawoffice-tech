import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { getUserById, revokeAllUserSessions } from "@/lib/auth/auth";
import {
  listAllUsersWithMatterCounts,
  logSecurityEvent,
  updateUserAdminFields,
} from "@/lib/domain/db";
import type { UserRole } from "@/lib/domain/types";

const VALID_ROLES = new Set<UserRole>(["client", "attorney", "staff", "admin"]);

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const users = await listAllUsersWithMatterCounts();
  return NextResponse.json({ users });
}

export async function PATCH(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as {
    userId?: unknown;
    role?: unknown;
    isActive?: unknown;
  };

  const userId = typeof body.userId === "string" ? body.userId.trim() : "";
  if (!userId) {
    return NextResponse.json({ error: "userId is required." }, { status: 400 });
  }

  const target = await getUserById(userId);
  if (!target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  let nextRole: UserRole | undefined;
  if (body.role !== undefined) {
    const rawRole = String(body.role).trim() as UserRole;
    if (!VALID_ROLES.has(rawRole)) {
      return NextResponse.json({ error: "Invalid user role." }, { status: 400 });
    }
    if (target.id === auth.user.id && rawRole !== "admin") {
      return NextResponse.json(
        { error: "You cannot demote your own admin account." },
        { status: 400 }
      );
    }
    nextRole = rawRole;
  }

  let nextIsActive: boolean | undefined;
  if (body.isActive !== undefined) {
    nextIsActive = Boolean(body.isActive);
    if (target.id === auth.user.id && !nextIsActive) {
      return NextResponse.json(
        { error: "You cannot deactivate your own admin account." },
        { status: 400 }
      );
    }
  }

  const updated = await updateUserAdminFields(userId, {
    role: nextRole,
    isActive: nextIsActive,
  });
  if (!updated) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  const roleChanged = nextRole !== undefined && nextRole !== target.role;
  const deactivated = nextIsActive === false && target.isActive;
  if (roleChanged || deactivated) {
    await revokeAllUserSessions(userId);
  }

  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "ADMIN_USER_UPDATED",
    detail: `Admin ${auth.user.email} updated user ${updated.email}: role=${updated.role}, active=${updated.isActive}.`,
  });

  return NextResponse.json({ user: updated });
}
