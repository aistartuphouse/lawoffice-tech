import { NextResponse } from "next/server";
import { getUserByEmail, verifyPassword } from "./auth";
import { requireApiUser } from "./api-guard";
import { getDb, logSecurityEvent } from "@/lib/domain/db";
import type { UserAccount } from "@/lib/domain/types";

/*
 * Super administrators. The level is never given automatically: the first one
 * is granted on the server with scripts/grant-super-admin.mjs, and later ones
 * by an existing super administrator who confirms with their password.
 */

export async function requireSuperAdmin(): Promise<
  { user: UserAccount; error?: never } | { user?: never; error: NextResponse }
> {
  const auth = await requireApiUser();
  if (auth.error) return { error: auth.error };
  if (auth.user.role !== "admin" || !auth.user.isSuperAdmin) {
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "SUPER_ADMIN_DENIED",
      detail: `User ${auth.user.email} (${auth.user.role}) tried to use a super administrator function.`,
    });
    return {
      error: NextResponse.json(
        { error: "This needs super administrator access." },
        { status: 403 }
      ),
    };
  }
  return { user: auth.user };
}

/** Every super administrator change needs the acting person's password and a reason. */
export async function confirmSuperAction(
  actor: UserAccount,
  password: unknown,
  reason: unknown
): Promise<{ reason: string; error?: never } | { reason?: never; error: NextResponse }> {
  const why = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  if (why.length < 5) {
    return {
      error: NextResponse.json({ error: "Say why you need to do this." }, { status: 400 }),
    };
  }
  const record = await getUserByEmail(actor.email);
  if (typeof password !== "string" || !record || !verifyPassword(password, record.passwordHash)) {
    await logSecurityEvent({
      userId: actor.id,
      eventType: "SUPER_ADMIN_CONFIRMATION_DENIED",
      detail: `Admin ${actor.email} did not confirm a super administrator action.`,
    });
    return {
      error: NextResponse.json({ error: "That password is not correct." }, { status: 403 }),
    };
  }
  return { reason: why };
}

/**
 * Accounts of people who work here belong to the owners. Until the first owner
 * is granted on the server, any administrator can set the firm up.
 */
export async function mayManageFirmAccounts(user: UserAccount): Promise<boolean> {
  return user.role === "admin" && (Boolean(user.isSuperAdmin) || (await countSuperAdmins()) === 0);
}

export async function countSuperAdmins(): Promise<number> {
  const db = await getDb();
  const row = await db.get(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1 AND is_super_admin = 1"
  );
  return Number(row?.n ?? 0);
}

export async function setSuperAdmin(userId: string, on: boolean): Promise<void> {
  const db = await getDb();
  await db.run(
    "UPDATE users SET is_super_admin = ? WHERE id = ? AND role = 'admin'",
    on ? 1 : 0,
    userId
  );
}
