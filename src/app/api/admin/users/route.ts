import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { USER_ROLES, USER_SORTS } from "@/lib/admin/directory";
import { choiceParam, pageParams } from "@/lib/admin/query-params";
import { getUserById, revokeAllUserSessions } from "@/lib/auth/auth";
import { countSuperAdmins } from "@/lib/auth/super-admin";
import { listDirectoryUsers } from "@/lib/domain/admin-users";
import { logSecurityEvent, updateUserAdminFields } from "@/lib/domain/db";
import type { UserRole } from "@/lib/domain/types";

const VALID_ROLES = new Set<UserRole>(USER_ROLES);

/** One page of accounts, searched and filtered across all of them. */
export async function GET(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const params = new URL(req.url).searchParams;
  const role = choiceParam(params, "role", USER_ROLES);
  const status = choiceParam(params, "status", ["active", "inactive"] as const);
  const sort = choiceParam(params, "sort", USER_SORTS);
  const direction = choiceParam(params, "direction", ["asc", "desc"] as const);
  if (role === null || status === null || sort === null || direction === null) {
    return NextResponse.json({ error: "Unknown filter." }, { status: 400 });
  }
  return NextResponse.json(
    await listDirectoryUsers({ ...pageParams(params), role, status, sort, direction })
  );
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

  const refuse = async (error: string) => {
    await logSecurityEvent({
      userId: auth.user.id,
      targetUserId: target.id,
      eventType: "ADMIN_USER_UPDATE_DENIED",
      detail: `Admin ${auth.user.email} was stopped from changing ${target.email}: ${error}`,
    });
    return NextResponse.json({ error }, { status: 403 });
  };
  if (target.isSuperAdmin && !auth.user.isSuperAdmin) {
    return refuse("Only a super administrator can change this account.");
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
    // Once someone holds the higher level, only they can make new administrators.
    if (
      rawRole === "admin" &&
      target.role !== "admin" &&
      !auth.user.isSuperAdmin &&
      (await countSuperAdmins()) > 0
    ) {
      return refuse("Only a super administrator can make someone an administrator.");
    }
    if (target.isSuperAdmin && rawRole !== "admin") {
      return refuse("Remove super administrator access first.");
    }
    nextRole = rawRole;
  }

  let nextIsActive: boolean | undefined;
  if (body.isActive !== undefined) {
    nextIsActive = Boolean(body.isActive);
    if (target.isSuperAdmin && !nextIsActive) {
      return refuse("Remove super administrator access first.");
    }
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
    targetUserId: updated.id,
    eventType: "ADMIN_USER_UPDATED",
    previousValue: `role=${target.role}, active=${target.isActive}`,
    newValue: `role=${updated.role}, active=${updated.isActive}`,
    detail: `Admin ${auth.user.email} updated user ${updated.email}: role=${updated.role}, active=${updated.isActive}.`,
  });

  return NextResponse.json({ user: updated });
}
