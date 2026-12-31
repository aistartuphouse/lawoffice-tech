import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { LAST_SIGN_IN_COOKIE, LAST_SIGN_IN_DAYS, optionalCookiesAllowed } from "@/lib/cookie-choice";
import {
  getDb,
  logSecurityEvent,
  mapUserRow,
} from "@/lib/domain/db";
import type { UserAccount, UserPreferences, UserRole } from "@/lib/domain/types";
import { UserFacingError } from "@/lib/errors";

export const SESSION_COOKIE_NAME = "ja_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours for admin accounts
const MIN_ADMIN_BOOTSTRAP_PASSWORD_LENGTH = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_PASSWORD_LENGTH = 256;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_IN_USE = "An account with this email already exists.";
const PHONE_PATTERN = /^\+?[\d\s().-]+(?:\s*(?:x|ext\.?)\s*\d{1,6})?$/i;
const MAX_ADDRESS_LENGTH = 300;

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  const msg = err instanceof Error ? err.message : String(err);
  return code === "23505" || /UNIQUE constraint|duplicate key/i.test(msg);
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (proto) return proto === "https";
  if (req.url.startsWith("https://")) return true;
  if (
    req.url.startsWith("http://localhost") ||
    req.url.startsWith("http://127.0.0.1")
  ) {
    return false;
  }
  return process.env.VERCEL === "1";
}

export function sessionCookieOptions(req: Request, expires: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isSecureRequest(req),
    expires,
  };
}

/** With permission only: lets the sign-in page point out the way used last time. */
export function rememberSignIn(req: Request, res: NextResponse, method: string): void {
  if (!optionalCookiesAllowed(req.headers.get("cookie"))) return;
  res.cookies.set(
    LAST_SIGN_IN_COOKIE,
    method,
    sessionCookieOptions(req, new Date(Date.now() + LAST_SIGN_IN_DAYS * 86_400_000))
  );
}

export function getClientIp(req: Request): string {
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return "local";
}

export async function consumeAuthRateLimit(
  req: Request,
  bucket: "login" | "register" | "account" | "assistant" | "support" | "recovery",
  maxAttempts: number,
  windowMs: number
): Promise<{ allowed: true } | { allowed: false; retryAfterSec: number }> {
  const db = await getDb();
  const now = Date.now();
  const ip = getClientIp(req);
  const key = `${bucket}:${ip}`;

  const row = await db.get<{ count: number; reset_at: number }>(
    "SELECT count, reset_at FROM auth_rate_limits WHERE key = ? LIMIT 1",
    key
  );

  if (!row || Number(row.reset_at) <= now) {
    await db.run(
      `INSERT INTO auth_rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
      key,
      now + windowMs
    );
    return { allowed: true };
  }

  if (Number(row.count) >= maxAttempts) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((Number(row.reset_at) - now) / 1000)
    );
    await logSecurityEvent({
      eventType: "RATE_LIMIT_EXCEEDED",
      detail: `Rate limit exceeded for ${bucket} from IP ${ip}.`,
    });
    return { allowed: false, retryAfterSec };
  }

  await db.run(
    "UPDATE auth_rate_limits SET count = count + 1 WHERE key = ?",
    key
  );
  return { allowed: true };
}

export function isDemoUsersEnabled(): boolean {
  return (
    process.env.ENABLE_DEMO_USERS === "true" &&
    process.env.NODE_ENV !== "production"
  );
}

export const isEmail = (email: string) => email.length <= 254 && EMAIL_PATTERN.test(email);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || password.length > MAX_PASSWORD_LENGTH) return false;
  if (!storedHash || storedHash === "oauth-only") return false;
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, "hex");
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function getUserByEmail(email: string): Promise<{
  user: UserAccount;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil?: string;
} | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT * FROM users WHERE email = ? LIMIT 1",
    normalizeEmail(email)
  );
  if (!row) return null;
  return {
    user: mapUserRow(row),
    passwordHash: String(row.password_hash),
    failedAttempts: Number(row.failed_attempts || 0),
    lockedUntil: row.locked_until ? String(row.locked_until) : undefined,
  };
}

export async function getUserById(id: string): Promise<UserAccount | null> {
  const db = await getDb();
  const row = await db.get("SELECT * FROM users WHERE id = ? LIMIT 1", id);
  return row ? mapUserRow(row) : null;
}

export async function createUserAccount(input: {
  email: string;
  fullName: string;
  password: string;
  role?: UserRole;
  organization?: string;
}): Promise<UserAccount> {
  const db = await getDb();
  const email = normalizeEmail(input.email);
  const fullName = input.fullName.trim();
  const role: UserRole =
    input.role === "admin" || input.role === "attorney" || input.role === "staff"
      ? input.role
      : "client";

  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new UserFacingError("A valid email address is required.");
  }
  if (fullName.length < 2 || fullName.length > 120) {
    throw new UserFacingError("Full name must be between 2 and 120 characters.");
  }
  if (input.organization && input.organization.trim().length > 160) {
    throw new UserFacingError(
      "Organization name must be 160 characters or fewer."
    );
  }
  if (input.password.length < 8) {
    throw new UserFacingError("Password must be at least 8 characters long.");
  }
  if (input.password.length > MAX_PASSWORD_LENGTH) {
    throw new UserFacingError(
      `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`
    );
  }

  const existing = await getUserByEmail(email);
  if (existing) {
    throw new UserFacingError(EMAIL_IN_USE);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(input.password);

  try {
    await db.run(
      `INSERT INTO users (
        id, email, full_name, role, organization, password_hash,
        password_algo, is_active, failed_attempts, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'scrypt-v1', 1, 0, ?)`,
      id,
      email,
      fullName,
      role,
      input.organization?.trim() || null,
      passwordHash,
      now
    );
  } catch (err) {
    if (isUniqueViolation(err)) throw new UserFacingError(EMAIL_IN_USE);
    throw err;
  }

  await logSecurityEvent({
    userId: id,
    eventType: "USER_REGISTERED",
    detail: `Registered ${role} account (${email}).`,
  });

  return {
    id,
    email,
    fullName,
    role,
    organization: input.organization?.trim() || undefined,
    isActive: true,
    createdAt: now,
  };
}

export async function authenticateCredentials(
  emailInput: string,
  password: string
): Promise<
  | { ok: true; user: UserAccount }
  | { ok: false; error: string; status: number }
> {
  const email = normalizeEmail(emailInput);
  const record = await getUserByEmail(email);

  if (!record) {
    await logSecurityEvent({
      eventType: "LOGIN_FAILED",
      detail: `Failed login attempt for unknown email (${email}).`,
    });
    return { ok: false, error: "Invalid email or password.", status: 401 };
  }

  if (!record.user.isActive) {
    return {
      ok: false,
      error: "This account has been deactivated. Contact an administrator.",
      status: 403,
    };
  }

  let priorFailures = record.failedAttempts;
  if (record.lockedUntil) {
    const lockTime = new Date(record.lockedUntil).getTime();
    if (Number.isNaN(lockTime) || lockTime <= Date.now()) {
      priorFailures = 0;
    } else {
      const minsLeft = Math.ceil((lockTime - Date.now()) / 60000);
      return {
        ok: false,
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${minsLeft} minute(s).`,
        status: 429,
      };
    }
  }

  const valid = verifyPassword(password, record.passwordHash);
  const db = await getDb();

  if (!valid) {
    const nextFailed = priorFailures + 1;
    const lockedUntil =
      nextFailed >= MAX_FAILED_ATTEMPTS
        ? new Date(Date.now() + LOCKOUT_MS).toISOString()
        : null;
    await db.run(
      `UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?`,
      nextFailed,
      lockedUntil,
      record.user.id
    );

    await logSecurityEvent({
      userId: record.user.id,
      eventType: lockedUntil ? "ACCOUNT_LOCKED" : "LOGIN_FAILED",
      detail: `Invalid password attempt (${nextFailed}/${MAX_FAILED_ATTEMPTS}) for ${email}.`,
    });

    return {
      ok: false,
      error: lockedUntil
        ? "Too many failed attempts. Account locked for 10 minutes."
        : "Invalid email or password.",
      status: lockedUntil ? 429 : 401,
    };
  }

  const now = new Date().toISOString();
  await db.run(
    `UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?`,
    now,
    record.user.id
  );

  await logSecurityEvent({
    userId: record.user.id,
    eventType: "LOGIN_SUCCEEDED",
    detail: `Signed in as ${record.user.role} (${email}).`,
  });

  return {
    ok: true,
    user: { ...record.user, lastLoginAt: now },
  };
}

export async function createSession(
  userId: string,
  userAgent?: string
): Promise<{ token: string; sessionId: string; expiresAt: string }> {
  const db = await getDb();
  const userRow = await db.get<{ role?: string }>(
    "SELECT role FROM users WHERE id = ? LIMIT 1",
    userId
  );
  const ttlMs = userRow?.role === "admin" ? ADMIN_SESSION_TTL_MS : SESSION_TTL_MS;

  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const sessionId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

  await db.run(
    `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`,
    sessionId,
    userId,
    tokenHash,
    now.toISOString(),
    expiresAt,
    userAgent ? userAgent.slice(0, 240) : null
  );

  return { token, sessionId, expiresAt };
}

export async function getUserFromSessionToken(
  token: string
): Promise<UserAccount | null> {
  if (!token) return null;
  const db = await getDb();
  const tokenHash = hashSessionToken(token);
  const row = await db.get(
    `SELECT u.*, s.expires_at, s.revoked_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?
     LIMIT 1`,
    tokenHash
  );

  if (!row) return null;
  if (row.revoked_at) return null;
  const exp = new Date(String(row.expires_at)).getTime();
  if (Number.isNaN(exp) || exp <= Date.now()) return null;
  if (!row.is_active) return null;

  return mapUserRow(row);
}

export async function revokeSessionToken(token: string): Promise<void> {
  if (!token) return;
  const db = await getDb();
  const tokenHash = hashSessionToken(token);
  await db.run(
    `UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`,
    new Date().toISOString(),
    tokenHash
  );
}

export async function getCurrentUser(): Promise<UserAccount | null> {
  let token: string | undefined;
  try {
    const cookieStore = await cookies();
    token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  } catch {
    return null;
  }
  if (!token) return null;
  try {
    return await getUserFromSessionToken(token);
  } catch (err) {
    console.error("[auth] Failed to resolve session user:", err);
    return null;
  }
}

export async function updateUserProfileAndSettings(
  userId: string,
  input: {
    fullName?: string;
    /** Changing the sign-in email needs currentPassword when one is set. */
    email?: string;
    phone?: string | null;
    address?: string | null;
    organization?: string | null;
    avatarDataUrl?: string | null;
    preferences?: UserPreferences;
    currentPassword?: string;
    newPassword?: string;
  },
  /** The session making this change; it stays signed in after a password change. */
  currentSessionToken?: string
): Promise<UserAccount> {
  const db = await getDb();
  const row = await db.get("SELECT * FROM users WHERE id = ? LIMIT 1", userId);
  if (!row) {
    throw new UserFacingError("Account not found.");
  }

  const current = mapUserRow(row);
  let nextFullName = current.fullName;
  if (input.fullName !== undefined) {
    const trimmed = input.fullName.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      throw new UserFacingError(
        "Full name must be between 2 and 120 characters."
      );
    }
    nextFullName = trimmed;
  }

  let nextPhone: string | null = current.phone ?? null;
  if (input.phone !== undefined) {
    const trimmed = (input.phone ?? "").trim();
    const digits = trimmed.replace(/\s*(?:x|ext).*$/i, "").replace(/\D/g, "");
    if (
      trimmed &&
      (trimmed.length > 40 ||
        !PHONE_PATTERN.test(trimmed) ||
        digits.length < 7 ||
        digits.length > 15)
    ) {
      throw new UserFacingError("Enter a valid phone number, including area code.");
    }
    nextPhone = trimmed || null;
  }

  let nextAddress: string | null = current.address ?? null;
  if (input.address !== undefined) {
    const trimmed = (input.address ?? "").replace(/\r\n?/g, "\n").trim();
    if (trimmed.length > MAX_ADDRESS_LENGTH) {
      throw new UserFacingError(
        `Address must be ${MAX_ADDRESS_LENGTH} characters or fewer.`
      );
    }
    nextAddress = trimmed || null;
  }

  let nextOrg: string | null = current.organization ?? null;
  if (input.organization !== undefined) {
    const trimmedOrg = input.organization ? input.organization.trim() : "";
    if (trimmedOrg.length > 160) {
      throw new UserFacingError(
        "Organization name must be 160 characters or fewer."
      );
    }
    nextOrg = trimmedOrg || null;
  }

  let nextAvatar: string | null = current.avatarDataUrl ?? null;
  if (input.avatarDataUrl !== undefined) {
    if (input.avatarDataUrl === null || input.avatarDataUrl === "") {
      nextAvatar = null;
    } else {
      const validPrefix =
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(
          input.avatarDataUrl
        );
      if (!validPrefix || input.avatarDataUrl.length > 450_000) {
        throw new UserFacingError(
          "Profile picture must be a valid PNG/JPG/WebP image under 300 KB."
        );
      }
      nextAvatar = input.avatarDataUrl;
    }
  }

  let nextPrefs: UserPreferences = current.preferences || {};
  if (input.preferences !== undefined) {
    // Only keys actually sent are changed; an omitted key keeps its saved value.
    const sent = Object.fromEntries(
      Object.entries(input.preferences).filter(([, v]) => v !== undefined)
    ) as UserPreferences;
    nextPrefs = { ...nextPrefs, ...sent };
  }

  let nextPasswordHash = String(row.password_hash || "");
  let nextPasswordAlgo = String(row.password_algo || "scrypt-v1");
  let passwordChanged = false;
  const hasExistingPassword =
    Boolean(nextPasswordHash) && nextPasswordAlgo !== "oauth-only";

  let nextEmail = current.email;
  if (input.email !== undefined && normalizeEmail(input.email) !== current.email) {
    nextEmail = normalizeEmail(input.email);
    if (nextEmail.length > 254 || !EMAIL_PATTERN.test(nextEmail)) {
      throw new UserFacingError("A valid email address is required.");
    }
    // Checked before the lookup, so a borrowed session can't probe for accounts.
    if (
      hasExistingPassword &&
      !verifyPassword(input.currentPassword ?? "", nextPasswordHash)
    ) {
      throw new UserFacingError(
        "Enter your current password to change your email address."
      );
    }
    if (await getUserByEmail(nextEmail)) throw new UserFacingError(EMAIL_IN_USE);
  }

  if (input.newPassword !== undefined && input.newPassword !== "") {
    if (
      hasExistingPassword &&
      (!input.currentPassword ||
        !verifyPassword(input.currentPassword, nextPasswordHash))
    ) {
      throw new UserFacingError("Current password is incorrect.");
    }
    if (input.newPassword.length < 8) {
      throw new UserFacingError("New password must be at least 8 characters.");
    }
    if (input.newPassword.length > MAX_PASSWORD_LENGTH) {
      throw new UserFacingError(
        `New password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`
      );
    }
    nextPasswordHash = hashPassword(input.newPassword);
    nextPasswordAlgo = "scrypt-v1";
    passwordChanged = true;
    await logSecurityEvent({
      userId,
      eventType: hasExistingPassword ? "PASSWORD_CHANGED" : "PASSWORD_SET",
      detail: `${hasExistingPassword ? "Account password updated" : "Initial workspace password set"} (${current.email}).`,
    });
  }

  try {
    await db.run(
      `UPDATE users SET
         email = ?,
         full_name = ?,
         phone = ?,
         address = ?,
         organization = ?,
         avatar_data_url = ?,
         preferences_json = ?,
         password_hash = ?,
         password_algo = ?
       WHERE id = ?`,
      nextEmail,
      nextFullName,
      nextPhone,
      nextAddress,
      nextOrg,
      nextAvatar,
      Object.keys(nextPrefs).length > 0 ? JSON.stringify(nextPrefs) : null,
      nextPasswordHash,
      nextPasswordAlgo,
      userId
    );
  } catch (err) {
    if (isUniqueViolation(err)) throw new UserFacingError(EMAIL_IN_USE);
    throw err;
  }

  if (nextEmail !== current.email) {
    await logSecurityEvent({
      userId,
      eventType: "EMAIL_CHANGED",
      detail: `Sign-in email changed from ${current.email} to ${nextEmail}.`,
    });
  }

  if (passwordChanged) {
    await db.run("DELETE FROM password_resets WHERE user_id = ?", userId);
    // Sign out every other session (e.g. a stolen cookie or a forgotten device).
    await db.run(
      `UPDATE sessions SET revoked_at = ?
       WHERE user_id = ? AND revoked_at IS NULL AND token_hash != ?`,
      new Date().toISOString(),
      userId,
      currentSessionToken ? hashSessionToken(currentSessionToken) : ""
    );
  }

  const updated = await db.get(
    "SELECT * FROM users WHERE id = ? LIMIT 1",
    userId
  );
  if (!updated) {
    throw new UserFacingError("Account not found.");
  }
  return mapUserRow(updated);
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
    new Date().toISOString(),
    userId
  );
}

export async function revokeOtherUserSessions(
  userId: string,
  currentSessionToken?: string
): Promise<number> {
  const db = await getDb();
  const currentHash = currentSessionToken
    ? hashSessionToken(currentSessionToken)
    : "";
  const result = await db.run(
    `UPDATE sessions SET revoked_at = ?
     WHERE user_id = ? AND revoked_at IS NULL AND token_hash != ?`,
    new Date().toISOString(),
    userId,
    currentHash
  );

  if (result.changes > 0) {
    await logSecurityEvent({
      userId,
      eventType: "OTHER_SESSIONS_REVOKED",
      detail: `Signed out ${result.changes} other active session${result.changes === 1 ? "" : "s"}.`,
    });
  }

  return result.changes;
}

const globalForBootstrap = globalThis as unknown as {
  __jaAdminBootstrapInFlight?: Promise<UserAccount | null>;
};

export async function ensureEnvAdminBootstrapped(): Promise<UserAccount | null> {
  if (globalForBootstrap.__jaAdminBootstrapInFlight) {
    return globalForBootstrap.__jaAdminBootstrapInFlight;
  }

  const promise = runEnvAdminBootstrap();
  globalForBootstrap.__jaAdminBootstrapInFlight = promise;
  try {
    return await promise;
  } finally {
    if (globalForBootstrap.__jaAdminBootstrapInFlight === promise) {
      globalForBootstrap.__jaAdminBootstrapInFlight = undefined;
    }
  }
}

async function runEnvAdminBootstrap(): Promise<UserAccount | null> {
  const rawEmail = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim() || "";
  const rawPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD || "";
  if (!rawEmail || !rawPassword) return null;

  const db = await getDb();
  const existingAdmin = await db.get(
    "SELECT * FROM users WHERE role = 'admin' LIMIT 1"
  );
  if (existingAdmin) {
    return mapUserRow(existingAdmin);
  }

  const email = normalizeEmail(rawEmail);
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    console.warn("[auth] ADMIN_BOOTSTRAP_EMAIL is not a valid email; skipping admin bootstrap.");
    return null;
  }
  if (rawPassword.length < MIN_ADMIN_BOOTSTRAP_PASSWORD_LENGTH) {
    console.warn(
      `[auth] ADMIN_BOOTSTRAP_PASSWORD must be at least ${MIN_ADMIN_BOOTSTRAP_PASSWORD_LENGTH} characters; skipping admin bootstrap.`
    );
    return null;
  }
  if (rawPassword.length > MAX_PASSWORD_LENGTH) {
    console.warn("[auth] ADMIN_BOOTSTRAP_PASSWORD exceeds max password length; skipping admin bootstrap.");
    return null;
  }

  const fullName =
    (process.env.ADMIN_BOOTSTRAP_NAME?.trim() || "Platform Administrator").slice(0, 120);
  const organization =
    process.env.ADMIN_BOOTSTRAP_ORG?.trim().slice(0, 160) || undefined;

  const existingByEmail = await getUserByEmail(email);
  if (existingByEmail) {
    await db.run(
      `UPDATE users SET role = 'admin', is_active = 1, password_hash = ?, password_algo = 'scrypt-v1', failed_attempts = 0, locked_until = NULL WHERE id = ?`,
      hashPassword(rawPassword),
      existingByEmail.user.id
    );
    await revokeAllUserSessions(existingByEmail.user.id);
    await logSecurityEvent({
      userId: existingByEmail.user.id,
      eventType: "ADMIN_BOOTSTRAPPED",
      detail: `Promoted existing account (${email}) to admin via environment bootstrap.`,
    });
    return getUserById(existingByEmail.user.id);
  }

  try {
    const admin = await createUserAccount({
      email,
      fullName,
      password: rawPassword,
      role: "admin",
      organization,
    });
    await logSecurityEvent({
      userId: admin.id,
      eventType: "ADMIN_BOOTSTRAPPED",
      detail: `Created initial admin account (${email}) via environment bootstrap.`,
    });
    return admin;
  } catch (err) {
    // Another serverless worker may have created the admin concurrently.
    const code = (err as { code?: string } | null)?.code;
    const msg = err instanceof Error ? err.message : String(err);
    if (code === "23505" || /already exists|UNIQUE constraint|duplicate key/i.test(msg)) {
      const winner = await db.get(
        "SELECT * FROM users WHERE role = 'admin' LIMIT 1"
      );
      if (winner) return mapUserRow(winner);
      const existing = await getUserByEmail(email);
      if (existing) return existing.user;
    }
    throw err;
  }
}

export async function ensureDemoUsersSeeded(): Promise<void> {
  if (!isDemoUsersEnabled()) return;
  const db = await getDb();
  const demoUsers: Array<{
    email: string;
    fullName: string;
    password: string;
    role: UserRole;
    organization: string;
  }> = [
    {
      email: "attorney@pinnacle.example",
      fullName: "Amanda Todd",
      password: "AttorneyPass123!",
      role: "attorney",
      organization: "Pinnacle Collective",
    },
    {
      email: "client@cascadia.example",
      fullName: "Dana Lin",
      password: "ClientPass123!",
      role: "client",
      organization: "Cascadia Cloud Systems LLC",
    },
    {
      email: "intern@alg.example",
      fullName: "Legal Operations Intern",
      password: "InternPass123!",
      role: "staff",
      organization: "ALG / LawOffice.Tech",
    },
  ];

  for (const u of demoUsers) {
    const existing = await db.get(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      u.email
    );
    if (!existing) {
      await db.run(
        `INSERT INTO users (
          id, email, full_name, role, organization, password_hash,
          password_algo, is_active, failed_attempts, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'scrypt-v1', 1, 0, ?)`,
        crypto.randomUUID(),
        u.email,
        u.fullName,
        u.role,
        u.organization,
        hashPassword(u.password),
        new Date().toISOString()
      );
    }
  }
}
