import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { USER_ROLES, USER_SORTS } from "@/lib/admin/directory";
import { choiceParam, pageParams } from "@/lib/admin/query-params";
import { getUserById, revokeAllUserSessions } from "@/lib/auth/auth";
import { STAFF_DUTIES, isDeskStaff } from "@/lib/auth/duties";
import { countSuperAdmins, mayManageFirmAccounts } from "@/lib/auth/super-admin";
import { accountLevel, asLevel } from "@/lib/billing/plans";
import { getGivenLevel, getSubscription, setGivenLevel } from "@/lib/domain/account-services";
import { clearCaseAccess, listDirectoryUsers, listFirmAccounts } from "@/lib/domain/admin-users";
import { logSecurityEvent, updateUserAdminFields } from "@/lib/domain/db";
import type { StaffDuty, UserRole } from "@/lib/domain/types";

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
  const [page, managedByViewer] = await Promise.all([
    listDirectoryUsers({ ...pageParams(params), role, status, sort, direction }),
    mayManageFirmAccounts(auth.user),
  ]);
  return NextResponse.json({ ...page, managedByViewer });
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
    staffDuty?: unknown;
    level?: unknown;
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

  const owner = await mayManageFirmAccounts(auth.user);
  // Daily support works with clients. Everyone else's account is the owners' to change.
  if (!owner && (target.role !== "client" || (body.role !== undefined && body.role !== "client"))) {
    return refuse("Only a super administrator can change the account of someone who works here.");
  }

  if (body.level !== undefined) {
    const level = asLevel(body.level);
    if (!level) return NextResponse.json({ error: "Choose a level." }, { status: 400 });
    if (target.role !== "client") {
      return NextResponse.json({ error: "Only clients are on a level." }, { status: 400 });
    }
    const subscription = await getSubscription(target.id);
    const before = accountLevel(subscription, await getGivenLevel(target.id));
    // Going back to what they pay for means following their plan again.
    const given = level === before.paidLevel ? undefined : level;
    await setGivenLevel(target.id, given ?? null);
    const after = accountLevel(subscription, given);
    await logSecurityEvent({
      userId: auth.user.id,
      targetUserId: target.id,
      eventType: "ADMIN_LEVEL_CHANGED",
      previousValue: `level=${before.level}`,
      newValue: `level=${after.level}`,
      detail: `Admin ${auth.user.email} moved ${target.email} from level ${before.level} to level ${after.level}. Payments were not changed.`,
    });
    return NextResponse.json({ level: after });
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

  let staffDuty: StaffDuty | undefined;
  if (body.staffDuty !== undefined) {
    staffDuty = STAFF_DUTIES.find((d) => d.id === body.staffDuty)?.id;
    if (!staffDuty || (nextRole ?? target.role) !== "staff") {
      return NextResponse.json({ error: "Choose a duty for a staff account." }, { status: 400 });
    }
    if (isDeskStaff({ role: "staff", staffDuty })) {
      const owned = (await listFirmAccounts()).find((a) => a.id === target.id)?.ownedCases ?? 0;
      if (owned > 0) {
        return NextResponse.json(
          { error: `${target.fullName} owns ${owned} ${owned === 1 ? "case" : "cases"}. Give ${owned === 1 ? "it" : "them"} to someone else first.` },
          { status: 409 }
        );
      }
    }
  }

  const updated = await updateUserAdminFields(userId, {
    role: nextRole,
    isActive: nextIsActive,
    staffDuty,
  });
  if (updated && isDeskStaff(updated)) await clearCaseAccess(userId);
  if (!updated) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  const roleChanged =
    (nextRole !== undefined && nextRole !== target.role) || (staffDuty !== undefined && staffDuty !== target.staffDuty);
  const deactivated = nextIsActive === false && target.isActive;
  if (roleChanged || deactivated) {
    await revokeAllUserSessions(userId);
  }

  await logSecurityEvent({
    userId: auth.user.id,
    targetUserId: updated.id,
    eventType: "ADMIN_USER_UPDATED",
    previousValue: `role=${target.role}, duty=${target.staffDuty ?? "none"}, active=${target.isActive}`,
    newValue: `role=${updated.role}, duty=${updated.staffDuty ?? "none"}, active=${updated.isActive}`,
    detail: `Admin ${auth.user.email} updated user ${updated.email}: role=${updated.role}, active=${updated.isActive}.`,
  });

  return NextResponse.json({ user: updated });
}
