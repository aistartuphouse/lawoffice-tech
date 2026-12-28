import crypto from "node:crypto";
import { getDb, logSecurityEvent, mapUserRow } from "@/lib/domain/db";
import type { LinkedOAuthAccount, OAuthProviderId, UserAccount } from "@/lib/domain/types";
import { UserFacingError } from "@/lib/errors";
import {
  getUserByEmail,
  getUserById,
  hashSessionToken,
  normalizeEmail,
} from "./auth";
import {
  isDevOAuthMockEnabled,
  type OAuthNormalizedProfile,
  isRetiredOAuthProvider,
} from "./oauth-providers";

export const OAUTH_TX_COOKIE_NAME = "ja_oauth_tx";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MOCK_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const globalForOAuth = globalThis as unknown as {
  __jaDevOAuthMockSecret?: string;
};

function getDevMockSecret(): string {
  if (!globalForOAuth.__jaDevOAuthMockSecret) {
    globalForOAuth.__jaDevOAuthMockSecret =
      process.env.OAUTH_STATE_SECRET?.trim() ||
      crypto.randomBytes(32).toString("hex");
  }
  return globalForOAuth.__jaDevOAuthMockSecret;
}

export function safeInternalPath(raw?: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/portal";
  }
  return raw;
}

export function resolveRequestOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall back to request headers
    }
  }
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.headers.get("host")?.trim();
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (host) {
    const proto =
      forwardedProto ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1")
        ? "http"
        : "https");
    return `${proto}://${host}`;
  }
  return new URL(req.url).origin;
}

export async function createOAuthTransaction(input: {
  provider: OAuthProviderId;
  intent: "login" | "link";
  linkUserId?: string;
  nextPath?: string;
}): Promise<{
  state: string;
  txId: string;
  codeVerifier: string;
  codeChallenge: string;
  expiresAt: string;
}> {
  const db = await getDb();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OAUTH_STATE_TTL_MS).toISOString();
  const state = crypto.randomBytes(24).toString("base64url");
  const txId = crypto.randomBytes(24).toString("base64url");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  await db.run(
    `DELETE FROM oauth_states WHERE expires_at <= ?`,
    now.toISOString()
  );

  await db.run(
    `INSERT INTO oauth_states (
      state_hash, tx_id_hash, provider, intent, link_user_id,
      code_verifier, next_path, created_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    hashSessionToken(state),
    hashSessionToken(txId),
    input.provider,
    input.intent,
    input.linkUserId || null,
    codeVerifier,
    safeInternalPath(input.nextPath),
    now.toISOString(),
    expiresAt
  );

  return {
    state,
    txId,
    codeVerifier,
    codeChallenge,
    expiresAt,
  };
}

export async function consumeOAuthTransaction(input: {
  state: string;
  txId: string;
  provider: OAuthProviderId;
}): Promise<{
  intent: "login" | "link";
  linkUserId?: string;
  codeVerifier: string;
  nextPath: string;
} | null> {
  if (!input.state || !input.txId) return null;
  const db = await getDb();
  const stateHash = hashSessionToken(input.state);
  const row = await db.get<{
    state_hash: string;
    tx_id_hash: string;
    provider: string;
    intent: string;
    link_user_id: string | null;
    code_verifier: string;
    next_path: string;
    expires_at: string;
  }>(`SELECT * FROM oauth_states WHERE state_hash = ? LIMIT 1`, stateHash);

  if (!row) return null;

  // Single-use: delete immediately regardless of validation outcome.
  await db.run(`DELETE FROM oauth_states WHERE state_hash = ?`, stateHash);

  if (row.provider !== input.provider) return null;
  const exp = new Date(row.expires_at).getTime();
  if (Number.isNaN(exp) || exp <= Date.now()) return null;

  const expectedTxHash = Buffer.from(row.tx_id_hash, "hex");
  const actualTxHash = Buffer.from(hashSessionToken(input.txId), "hex");
  if (
    expectedTxHash.length !== actualTxHash.length ||
    !crypto.timingSafeEqual(expectedTxHash, actualTxHash)
  ) {
    return null;
  }

  return {
    intent: row.intent === "link" ? "link" : "login",
    linkUserId: row.link_user_id || undefined,
    codeVerifier: row.code_verifier,
    nextPath: safeInternalPath(row.next_path),
  };
}

export function createMockAuthorizationCode(input: {
  provider: OAuthProviderId;
  state: string;
  providerUserId: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
}): string {
  if (!isDevOAuthMockEnabled()) {
    throw new Error("Mock OAuth codes are disabled outside dev mock mode.");
  }
  const payload = Buffer.from(
    JSON.stringify({
      provider: input.provider,
      state: input.state,
      providerUserId: input.providerUserId.trim(),
      email: normalizeEmail(input.email),
      fullName: input.fullName.trim(),
      emailVerified: Boolean(input.emailVerified),
      exp: Date.now() + MOCK_CODE_TTL_MS,
    }),
    "utf8"
  ).toString("base64url");

  const sig = crypto
    .createHmac("sha256", getDevMockSecret())
    .update(payload)
    .digest("base64url");
  return `mock.${payload}.${sig}`;
}

export function verifyMockAuthorizationCode(
  code: string,
  expectedProvider: OAuthProviderId,
  expectedState: string
): OAuthNormalizedProfile {
  if (!isDevOAuthMockEnabled()) {
    throw new UserFacingError("Mock OAuth is disabled.");
  }
  const parts = code.split(".");
  if (parts.length !== 3 || parts[0] !== "mock") {
    throw new UserFacingError("Invalid mock authorization code.");
  }
  const [, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getDevMockSecret())
    .update(payload)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    throw new UserFacingError("Mock authorization code signature mismatch.");
  }

  const parsed = JSON.parse(
    Buffer.from(payload, "base64url").toString("utf8")
  ) as {
    provider?: string;
    state?: string;
    providerUserId?: string;
    email?: string;
    fullName?: string;
    emailVerified?: boolean;
    exp?: number;
  };

  if (parsed.provider !== expectedProvider || parsed.state !== expectedState) {
    throw new UserFacingError("Mock authorization code does not match request.");
  }
  if (!parsed.exp || parsed.exp <= Date.now()) {
    throw new UserFacingError("Mock authorization code has expired.");
  }
  if (!parsed.providerUserId) {
    throw new UserFacingError("Mock provider identity is missing a user ID.");
  }

  return {
    providerUserId: parsed.providerUserId,
    email: parsed.email,
    fullName: parsed.fullName,
    emailVerified: Boolean(parsed.emailVerified),
  };
}

function deriveSafeFullName(rawName: string | undefined, email: string): string {
  const cleaned = (rawName || "").trim();
  if (cleaned.length >= 2 && cleaned.length <= 120) return cleaned;
  const localPart = email.split("@")[0]?.replace(/[._-]+/g, " ").trim() || "";
  if (localPart.length >= 2) return localPart.slice(0, 120);
  return "Workspace User";
}

export async function completeOAuthSignInOrLink(input: {
  intent: "login" | "link";
  linkUserId?: string;
  currentSessionUserId?: string;
  provider: OAuthProviderId;
  profile: OAuthNormalizedProfile;
}): Promise<{
  outcome: "login" | "registered" | "linked";
  user: UserAccount;
}> {
  const db = await getDb();
  const providerUserId = input.profile.providerUserId.trim();
  if (!providerUserId) {
    throw new UserFacingError(
      "The identity provider did not return an account identifier."
    );
  }
  const normalizedEmail = input.profile.email
    ? normalizeEmail(input.profile.email)
    : undefined;
  const now = new Date().toISOString();

  // 1. Authenticated "link later" flow
  if (input.intent === "link") {
    if (isRetiredOAuthProvider(input.provider)) {
      throw new UserFacingError("That sign-in can no longer be connected.");
    }
    if (
      !input.linkUserId ||
      !input.currentSessionUserId ||
      input.linkUserId !== input.currentSessionUserId
    ) {
      throw new UserFacingError(
        "Your session changed during linking. Please sign in and try linking again."
      );
    }

    const user = await getUserById(input.linkUserId);
    if (!user || !user.isActive) {
      throw new UserFacingError("Active workspace account not found.");
    }

    const existingLink = await db.get<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ? LIMIT 1`,
      input.provider,
      providerUserId
    );

    if (existingLink && existingLink.user_id !== user.id) {
      await logSecurityEvent({
        userId: user.id,
        eventType: "OAUTH_LINK_CONFLICT",
        detail: `Blocked linking ${input.provider} identity already owned by another account.`,
      });
      throw new UserFacingError(
        `That ${input.provider} account is already linked to another user.`
      );
    }

    if (existingLink) {
      await db.run(
        `UPDATE oauth_accounts
         SET provider_email = ?, provider_name = ?, last_used_at = ?
         WHERE id = ?`,
        normalizedEmail || null,
        input.profile.fullName?.trim().slice(0, 120) || null,
        now,
        existingLink.id
      );
    } else {
      await db.run(
        `INSERT INTO oauth_accounts (
          id, user_id, provider, provider_user_id, provider_email, provider_name, created_at, last_used_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        user.id,
        input.provider,
        providerUserId,
        normalizedEmail || null,
        input.profile.fullName?.trim().slice(0, 120) || null,
        now,
        now
      );
    }

    await logSecurityEvent({
      userId: user.id,
      eventType: "OAUTH_ACCOUNT_LINKED",
      detail: `Linked ${input.provider} (${normalizedEmail || providerUserId}) to ${user.email}.`,
    });

    return { outcome: "linked", user };
  }

  // 2. Unauthenticated login/register flow
  const linked = await db.get<{ id: string; user_id: string }>(
    `SELECT id, user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ? LIMIT 1`,
    input.provider,
    providerUserId
  );

  if (linked) {
    const existingUser = await getUserById(linked.user_id);
    if (!existingUser) {
      throw new UserFacingError("Linked account no longer exists.");
    }
    if (!existingUser.isActive) {
      throw new UserFacingError(
        "This account has been deactivated. Contact an administrator."
      );
    }
    await db.run(
      `UPDATE oauth_accounts SET provider_email = ?, provider_name = ?, last_used_at = ? WHERE id = ?`,
      normalizedEmail || null,
      input.profile.fullName?.trim().slice(0, 120) || null,
      now,
      linked.id
    );
    await db.run(
      `UPDATE users SET last_login_at = ? WHERE id = ?`,
      now,
      existingUser.id
    );
    await logSecurityEvent({
      userId: existingUser.id,
      eventType: "OAUTH_LOGIN_SUCCEEDED",
      detail: `Signed in via ${input.provider} as ${existingUser.role} (${existingUser.email}).`,
    });
    return {
      outcome: "login",
      user: { ...existingUser, lastLoginAt: now },
    };
  }

  if (isRetiredOAuthProvider(input.provider)) {
    throw new UserFacingError(
      "New accounts can't be created this way anymore. Please create an account with your email address."
    );
  }

  // Not yet linked: require a verified email from the provider before matching or creating an account.
  if (
    !normalizedEmail ||
    normalizedEmail.length > 254 ||
    !EMAIL_PATTERN.test(normalizedEmail) ||
    !input.profile.emailVerified
  ) {
    await logSecurityEvent({
      eventType: "OAUTH_LOGIN_BLOCKED",
      detail: `Blocked ${input.provider} login without a verified email address.`,
    });
    throw new UserFacingError(
      "That account didn't come with a verified email address. Use your email and password here, then connect it in Account Settings."
    );
  }

  const byEmail = await getUserByEmail(normalizedEmail);
  if (byEmail) {
    if (!byEmail.user.isActive) {
      throw new UserFacingError(
        "This account has been deactivated. Contact an administrator."
      );
    }
    // Never silently link an unlinked OAuth login to privileged roles; require explicit linking in settings.
    if (byEmail.user.role !== "client") {
      await logSecurityEvent({
        userId: byEmail.user.id,
        eventType: "OAUTH_AUTO_LINK_BLOCKED",
        detail: `Blocked unlinked ${input.provider} auto-link for ${byEmail.user.role} (${normalizedEmail}).`,
      });
      throw new UserFacingError(
        "Attorney, staff, and admin accounts must sign in with password first and link social providers in Account Settings."
      );
    }

    await db.run(
      `INSERT INTO oauth_accounts (
        id, user_id, provider, provider_user_id, provider_email, provider_name, created_at, last_used_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      byEmail.user.id,
      input.provider,
      providerUserId,
      normalizedEmail,
      input.profile.fullName?.trim().slice(0, 120) || null,
      now,
      now
    );
    await db.run(
      `UPDATE users SET last_login_at = ? WHERE id = ?`,
      now,
      byEmail.user.id
    );
    await logSecurityEvent({
      userId: byEmail.user.id,
      eventType: "OAUTH_ACCOUNT_LINKED",
      detail: `Auto-linked verified ${input.provider} account to client ${normalizedEmail}.`,
    });
    await logSecurityEvent({
      userId: byEmail.user.id,
      eventType: "OAUTH_LOGIN_SUCCEEDED",
      detail: `Signed in via ${input.provider} as client (${normalizedEmail}).`,
    });
    return {
      outcome: "login",
      user: { ...byEmail.user, lastLoginAt: now },
    };
  }

  // Create new client account (strictly client-only, same as self-registration)
  const newUserId = crypto.randomUUID();
  const fullName = deriveSafeFullName(input.profile.fullName, normalizedEmail);

  await db.run(
    `INSERT INTO users (
      id, email, full_name, role, organization, password_hash,
      password_algo, is_active, failed_attempts, created_at, last_login_at
    ) VALUES (?, ?, ?, 'client', NULL, '', 'oauth-only', 1, 0, ?, ?)`,
    newUserId,
    normalizedEmail,
    fullName,
    now,
    now
  );

  await db.run(
    `INSERT INTO oauth_accounts (
      id, user_id, provider, provider_user_id, provider_email, provider_name, created_at, last_used_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    newUserId,
    input.provider,
    providerUserId,
    normalizedEmail,
    fullName,
    now,
    now
  );

  await logSecurityEvent({
    userId: newUserId,
    eventType: "USER_REGISTERED",
    detail: `Registered client account via ${input.provider} (${normalizedEmail}).`,
  });
  await logSecurityEvent({
    userId: newUserId,
    eventType: "OAUTH_ACCOUNT_LINKED",
    detail: `Linked initial ${input.provider} identity to ${normalizedEmail}.`,
  });

  const created = await db.get(
    `SELECT * FROM users WHERE id = ? LIMIT 1`,
    newUserId
  );
  if (!created) {
    throw new Error("Failed to load newly created OAuth user.");
  }

  return {
    outcome: "registered",
    user: mapUserRow(created),
  };
}

export async function listLinkedOAuthAccounts(
  userId: string
): Promise<LinkedOAuthAccount[]> {
  const db = await getDb();
  const rows = await db.all<{
    id: string;
    provider: string;
    provider_email: string | null;
    provider_name: string | null;
    created_at: string;
    last_used_at: string | null;
  }>(
    `SELECT id, provider, provider_email, provider_name, created_at, last_used_at
     FROM oauth_accounts
     WHERE user_id = ?
     ORDER BY created_at ASC`,
    userId
  );

  return rows.map((r) => ({
    id: r.id,
    provider: r.provider as OAuthProviderId,
    providerEmail: r.provider_email || undefined,
    providerName: r.provider_name || undefined,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at || undefined,
  }));
}

export async function unlinkOAuthAccount(
  userId: string,
  provider: OAuthProviderId
): Promise<void> {
  const db = await getDb();
  const userRow = await db.get<{
    email: string;
    password_hash: string;
    password_algo: string;
  }>(
    `SELECT email, password_hash, password_algo FROM users WHERE id = ? LIMIT 1`,
    userId
  );
  if (!userRow) {
    throw new UserFacingError("Account not found.");
  }

  const linked = await listLinkedOAuthAccounts(userId);
  const target = linked.find((l) => l.provider === provider);
  if (!target) {
    throw new UserFacingError("That provider is not linked to your account.");
  }

  const hasPassword =
    Boolean(userRow.password_hash) && userRow.password_algo !== "oauth-only";
  if (!hasPassword && linked.length <= 1) {
    throw new UserFacingError(
      "Set a workspace password or link another provider before unlinking your only sign-in method."
    );
  }

  await db.run(
    `DELETE FROM oauth_accounts WHERE user_id = ? AND provider = ?`,
    userId,
    provider
  );

  await logSecurityEvent({
    userId,
    eventType: "OAUTH_ACCOUNT_UNLINKED",
    detail: `Unlinked ${provider} from ${userRow.email}.`,
  });
}
