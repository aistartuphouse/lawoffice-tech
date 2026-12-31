import crypto from "node:crypto";
import { getUserByEmail, hashPassword, hashSessionToken, MAX_PASSWORD_LENGTH } from "@/lib/auth/auth";
import { getDb, logSecurityEvent } from "@/lib/domain/db";
import { UserFacingError } from "@/lib/errors";
import { mailReady, sendMail } from "@/lib/notify/mail";

/*
 * Getting back in with an emailed link. The link works once and for an hour, only
 * its hash is kept, and nobody is told whether an email address has an account.
 */

export const RESET_MINUTES = 60;
/** So nobody can fill someone else's inbox. */
const MAX_LINKS_PER_HOUR = 3;
const EXPIRED = "This link has expired or was already used. Ask for a new one.";

/**
 * Where the link points. The address a request claims to be for can be forged, and
 * the link would then hand the token to a stranger, so a live site has to set
 * NEXT_PUBLIC_APP_URL.
 */
export function resetOrigin(req: Request): string | null {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const { origin, hostname } = new URL(req.url);
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname) ? origin : null;
}

/** Whether a link can be sent at all. The same for every email address. */
export const canSendReset = (req: Request) => mailReady("password") && resetOrigin(req) !== null;

export async function sendPasswordReset(email: string, origin: string): Promise<void> {
  const found = await getUserByEmail(email);
  if (!found?.user.isActive) return;
  const { user } = found;
  const db = await getDb();
  const now = Date.now();
  const recent = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > ?",
    user.id,
    new Date(now - 3_600_000).toISOString()
  );
  if (Number(recent?.n ?? 0) >= MAX_LINKS_PER_HOUR) return;

  const token = crypto.randomBytes(32).toString("base64url");
  await db.run(
    `INSERT INTO password_resets (token_hash, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
    hashSessionToken(token),
    user.id,
    user.email,
    new Date(now).toISOString(),
    new Date(now + RESET_MINUTES * 60_000).toISOString()
  );
  await logSecurityEvent({
    userId: user.id,
    eventType: "PASSWORD_RESET_REQUESTED",
    detail: `A password reset link was requested (${user.email}).`,
  });
  await sendMail({
    purpose: "password",
    to: user.email,
    subject: "Reset your LawOffice.tech password",
    // After a #, so the token never reaches a server log.
    text: [
      `Hello ${user.fullName},`,
      "",
      "Use this link to choose a new password:",
      `${origin}/reset-password#${token}`,
      "",
      `It works once, for ${RESET_MINUTES} minutes. If you didn't ask for it, ignore this email and your password stays the same.`,
    ].join("\n"),
    userId: user.id,
  });
}

export async function resetPassword(token: string, password: string): Promise<void> {
  if (password.length < 8) throw new UserFacingError("Password must be at least 8 characters long.");
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new UserFacingError(`Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`);
  }
  const db = await getDb();
  const now = new Date().toISOString();
  const tokenHash = hashSessionToken(token);
  // A link sent to an address the account has since moved away from no longer counts.
  const row = await db.get<{ user_id: string; email: string; full_name: string }>(
    `SELECT r.user_id, u.email, u.full_name FROM password_resets r JOIN users u ON u.id = r.user_id
     WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > ? AND u.is_active = 1 AND u.email = r.email`,
    tokenHash,
    now
  );
  if (!row) throw new UserFacingError(EXPIRED);
  // Claimed first, so two requests at once can't both use it.
  const claimed = await db.run(
    "UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL",
    now,
    tokenHash
  );
  if (claimed.changes !== 1) throw new UserFacingError(EXPIRED);

  await db.batch([
    {
      sql: `UPDATE users SET password_hash = ?, password_algo = 'scrypt-v1', failed_attempts = 0, locked_until = NULL WHERE id = ?`,
      args: [hashPassword(password), row.user_id],
    },
    // Whoever was signed in may be the reason for the reset.
    { sql: "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", args: [now, row.user_id] },
    { sql: "UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL", args: [now, row.user_id] },
  ]);
  await logSecurityEvent({
    userId: row.user_id,
    eventType: "PASSWORD_RESET",
    detail: `Password reset with an emailed link (${row.email}). Every session was signed out.`,
  });
  await sendMail({
    purpose: "password",
    to: row.email,
    subject: "Your LawOffice.tech password was changed",
    text: `Hello ${row.full_name},\n\nYour password was just changed, and every device was signed out. If this wasn't you, tell us right away with the Contact button on the site.`,
    userId: row.user_id,
  });
}
