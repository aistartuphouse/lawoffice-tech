import { NextResponse } from "next/server";
import {
  consumeAuthRateLimit,
  getUserById,
  revokeAllUserSessions,
  updateUserProfileAndSettings,
} from "@/lib/auth/auth";
import {
  confirmSuperAction,
  countSuperAdmins,
  requireSuperAdmin,
  setSuperAdmin,
} from "@/lib/auth/super-admin";
import { getAdminUserProfile, listFirmAccounts, removeFirmAccount } from "@/lib/domain/admin-users";
import { logSecurityEvent } from "@/lib/domain/db";
import { UserFacingError } from "@/lib/errors";

/** Everyone who works here. */
export async function GET() {
  const auth = await requireSuperAdmin();
  if (auth.error) return auth.error;
  return NextResponse.json({ accounts: await listFirmAccounts() });
}

/** Removes someone who works here, administrators included. Clients are never removed here. */
export async function DELETE(req: Request) {
  const auth = await requireSuperAdmin();
  if (auth.error) return auth.error;
  const actor = auth.user;
  const rate = await consumeAuthRateLimit(req, "account", 20, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many attempts. Please try again in a few minutes." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const target = (await listFirmAccounts()).find((a) => a.id === body.userId);
  if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
  if (target.id === actor.id) {
    return NextResponse.json({ error: "You can't remove your own account." }, { status: 400 });
  }
  if (target.isSuperAdmin) {
    return NextResponse.json({ error: "Remove super administrator access first." }, { status: 409 });
  }
  if (target.ownedCases > 0) {
    return NextResponse.json(
      { error: `${target.fullName} owns ${target.ownedCases} ${target.ownedCases === 1 ? "case" : "cases"}. Give ${target.ownedCases === 1 ? "it" : "them"} to someone else first.` },
      { status: 409 }
    );
  }
  const confirmed = await confirmSuperAction(actor, body.password, body.reason);
  if (confirmed.error) return confirmed.error;
  await removeFirmAccount(target.id);
  await logSecurityEvent({
    userId: actor.id,
    targetUserId: target.id,
    eventType: "FIRM_ACCOUNT_REMOVED",
    detail: `Admin ${actor.email} removed the ${target.role} account ${target.email}. Reason: ${confirmed.reason}`,
    previousValue: `${target.role}, ${target.email}`,
    newValue: "removed",
  });
  return NextResponse.json({ accounts: await listFirmAccounts() });
}

const FIELDS = ["fullName", "organization", "phone", "address"] as const;

/** Corrects someone's account details, or gives or removes super administrator access. */
export async function PATCH(req: Request) {
  const auth = await requireSuperAdmin();
  if (auth.error) return auth.error;
  const actor = auth.user;
  const rate = await consumeAuthRateLimit(req, "account", 20, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again in a few minutes." },
      { status: 429 }
    );
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const target = typeof body.userId === "string" ? await getUserById(body.userId) : null;
  if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
  const confirmed = await confirmSuperAction(actor, body.password, body.reason);
  if (confirmed.error) return confirmed.error;

  if (typeof body.isSuperAdmin === "boolean") {
    if (target.role !== "admin" || !target.isActive) {
      return NextResponse.json(
        { error: "Only an active administrator can be a super administrator." },
        { status: 400 }
      );
    }
    if (!body.isSuperAdmin && target.isSuperAdmin && (await countSuperAdmins()) <= 1) {
      return NextResponse.json(
        { error: "At least one super administrator has to remain." },
        { status: 409 }
      );
    }
    if (body.isSuperAdmin !== target.isSuperAdmin) {
      await setSuperAdmin(target.id, body.isSuperAdmin);
      await revokeAllUserSessions(target.id);
      await logSecurityEvent({
        userId: actor.id,
        targetUserId: target.id,
        eventType: body.isSuperAdmin ? "SUPER_ADMIN_GRANTED" : "SUPER_ADMIN_REMOVED",
        detail: `Admin ${actor.email} ${body.isSuperAdmin ? "gave" : "removed"} super administrator access for ${target.email}. Reason: ${confirmed.reason}`,
        previousValue: String(Boolean(target.isSuperAdmin)),
        newValue: String(body.isSuperAdmin),
      });
    }
    return NextResponse.json({ user: await getAdminUserProfile(target.id) });
  }

  const changes: Partial<Record<(typeof FIELDS)[number], string>> = {};
  for (const f of FIELDS) {
    if (typeof body[f] === "string" && body[f] !== (target[f] ?? "")) changes[f] = body[f] as string;
  }
  if (Object.keys(changes).length === 0) {
    return NextResponse.json({ error: "Nothing was changed." }, { status: 400 });
  }
  try {
    const updated = await updateUserProfileAndSettings(target.id, changes);
    const pick = (u: typeof target) =>
      JSON.stringify(Object.fromEntries(Object.keys(changes).map((k) => [k, u[k as keyof typeof u] ?? ""])));
    await logSecurityEvent({
      userId: actor.id,
      targetUserId: target.id,
      eventType: "SUPER_ADMIN_ACCOUNT_EDITED",
      detail: `Admin ${actor.email} corrected account details for ${target.email}. Reason: ${confirmed.reason}`,
      previousValue: pick(target),
      newValue: pick(updated),
    });
    return NextResponse.json({ user: await getAdminUserProfile(target.id) });
  } catch (err) {
    if (err instanceof UserFacingError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[admin/super/account]", err);
    return NextResponse.json({ error: "The account wasn't changed. Please try again." }, { status: 500 });
  }
}
