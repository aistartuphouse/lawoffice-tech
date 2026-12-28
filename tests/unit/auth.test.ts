import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  authenticateCredentials,
  consumeAuthRateLimit,
  createSession,
  createUserAccount,
  ensureDemoUsersSeeded,
  getUserByEmail,
  getUserFromSessionToken,
  hashPassword,
  revokeOtherUserSessions,
  revokeSessionToken,
  SESSION_COOKIE_NAME,
  updateUserProfileAndSettings,
  verifyPassword,
} from "@/lib/auth/auth";
import { sanitizeUserPreferences } from "@/lib/auth/preferences";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as registerPost } from "@/app/api/auth/register/route";
import {
  canUserAccessMatter,
  createMatter,
  getDb,
  listMatterQueue,
  resetDbConnectionForTests,
} from "@/lib/domain/db";
import { ingestUploadedFile } from "@/lib/pipeline/ingest";

describe("Authentication, Session Security & Matter Isolation", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-auth-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "auth-test.db");
    await resetDbConnectionForTests();
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("hashes passwords with unique salts and verifies with timing-safe comparison", () => {
    const h1 = hashPassword("StrongPass!2026");
    const h2 = hashPassword("StrongPass!2026");
    expect(h1).not.toBe(h2);
    expect(verifyPassword("StrongPass!2026", h1)).toBe(true);
    expect(verifyPassword("WrongPass!2026", h1)).toBe(false);
  });

  it("registers users, validates passwords, prevents duplicates, and locks after repeated failures", async () => {
    const user = await createUserAccount({
      email: "Jordan.Client@Example.com",
      fullName: "Jordan Rivera",
      password: "Password123!",
      role: "client",
    });
    expect(user.email).toBe("jordan.client@example.com");

    await expect(
      createUserAccount({
        email: "jordan.client@example.com",
        fullName: "Duplicate",
        password: "Password123!",
      })
    ).rejects.toThrow(/already exists/i);

    await expect(
      createUserAccount({
        email: "short@example.com",
        fullName: "Short Pass",
        password: "123",
      })
    ).rejects.toThrow(/at least 8/i);

    const okLogin = await authenticateCredentials(
      "JORDAN.CLIENT@EXAMPLE.COM",
      "Password123!"
    );
    expect(okLogin.ok).toBe(true);

    for (let i = 0; i < 4; i++) {
      const bad = await authenticateCredentials(
        "jordan.client@example.com",
        "bad-pass"
      );
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.status).toBe(401);
    }

    const locked = await authenticateCredentials(
      "jordan.client@example.com",
      "bad-pass"
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.status).toBe(429);
  });

  it("creates, validates, and revokes opaque session tokens without storing plaintext tokens", async () => {
    const user = await createUserAccount({
      email: "attorney@firm.example",
      fullName: "Counsel One",
      password: "FirmPassword123!",
      role: "attorney",
    });

    const session = await createSession(user.id, "vitest-agent");
    const fetched = await getUserFromSessionToken(session.token);
    expect(fetched?.id).toBe(user.id);
    expect(fetched?.role).toBe("attorney");

    await revokeSessionToken(session.token);
    expect(await getUserFromSessionToken(session.token)).toBeNull();
  });

  it("enforces matter isolation per client and preserves folder relativePath on upload", async () => {
    const clientA = await createUserAccount({
      email: "clienta@example.com",
      fullName: "Client A",
      password: "Password123!",
      role: "client",
    });
    const clientB = await createUserAccount({
      email: "clientb@example.com",
      fullName: "Client B",
      password: "Password123!",
      role: "client",
    });
    const attorney = await createUserAccount({
      email: "lawyer@pinnacle.example",
      fullName: "Attorney",
      password: "Password123!",
      role: "attorney",
    });

    const admin = await createUserAccount({
      email: "admin@pinnacle.example",
      fullName: "Platform Admin",
      password: "AdminPassword123!",
      role: "admin",
    });

    const now = new Date().toISOString();
    const matterA = await createMatter({
      id: "matter-a",
      title: "Client A Case",
      clientName: "Client A",
      clientEmail: clientA.email,
      opposingParty: "Vendor X",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Contract",
      clientSummary: "Summary A",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      ownerUserId: clientA.id,
      isSample: false,
      createdAt: now,
      updatedAt: now,
    });

    expect(await canUserAccessMatter(clientA, matterA)).toBe(true);
    expect(await canUserAccessMatter(clientB, matterA)).toBe(false);
    // Attorneys are scoped to their own or explicitly shared cases; admins have global oversight
    expect(await canUserAccessMatter(attorney, matterA)).toBe(false);
    expect(await canUserAccessMatter(admin, matterA)).toBe(true);

    expect((await listMatterQueue(clientA)).map((q) => q.matter.id)).toEqual([
      "matter-a",
    ]);
    expect(await listMatterQueue(clientB)).toEqual([]);
    expect(await listMatterQueue(attorney)).toEqual([]);
    expect((await listMatterQueue(admin)).map((q) => q.matter.id)).toEqual([
      "matter-a",
    ]);

    const ingested = await ingestUploadedFile("matter-a", {
      filename: "MSA.txt",
      relativePath: "Case_Folder/Contracts/MSA.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Master Services Agreement between Client A and Vendor X.",
        "utf8"
      ),
    });
    expect(ingested.document.relativePath).toBe("Case_Folder/Contracts/MSA.txt");
  });

  it("updates user profile picture, site preferences, and validates password changes", async () => {
    const user = await createUserAccount({
      email: "profile@example.com",
      fullName: "Original Name",
      organization: "Old Firm",
      password: "Password123!",
      role: "attorney",
    });

    const avatarDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ";
    const updated = await updateUserProfileAndSettings(user.id, {
      fullName: "Updated Counsel",
      organization: "Pinnacle Law",
      avatarDataUrl,
      preferences: {
        defaultShowTextLayer: false,
        compactMode: true,
      },
    });

    expect(updated.fullName).toBe("Updated Counsel");
    expect(updated.organization).toBe("Pinnacle Law");
    expect(updated.avatarDataUrl).toBe(avatarDataUrl);
    expect(updated.preferences).toEqual({
      defaultShowTextLayer: false,
      compactMode: true,
    });

    await expect(
      updateUserProfileAndSettings(user.id, {
        avatarDataUrl: "javascript:alert(1)",
      })
    ).rejects.toThrow(/Profile picture must be/i);

    await expect(
      updateUserProfileAndSettings(user.id, {
        currentPassword: "WrongPassword!",
        newPassword: "NewPassword123!",
      })
    ).rejects.toThrow(/incorrect/i);

    await updateUserProfileAndSettings(user.id, {
      currentPassword: "Password123!",
      newPassword: "NewPassword123!",
    });

    const authNew = await authenticateCredentials(
      "profile@example.com",
      "NewPassword123!"
    );
    expect(authNew.ok).toBe(true);
    if (authNew.ok) {
      expect(authNew.user.avatarDataUrl).toBe(avatarDataUrl);
      expect(authNew.user.preferences?.compactMode).toBe(true);
    }
  });

  it("gives a clean slate once a lockout expires instead of re-locking on the next typo", async () => {
    await createUserAccount({
      email: "lock@example.com",
      fullName: "Lock Test",
      password: "Password123!",
    });
    for (let i = 0; i < 5; i++) {
      await authenticateCredentials("lock@example.com", "wrong");
    }
    expect(
      (await authenticateCredentials("lock@example.com", "Password123!")).ok
    ).toBe(false);

    // Simulate the 10-minute lock running out.
    const db = await getDb();
    await db.run(
      "UPDATE users SET locked_until = ? WHERE email = ?",
      new Date(Date.now() - 1000).toISOString(),
      "lock@example.com"
    );

    const typo = await authenticateCredentials("lock@example.com", "wrong");
    expect(typo.ok).toBe(false);
    if (!typo.ok) expect(typo.status).toBe(401); // not re-locked
    expect(
      (await authenticateCredentials("lock@example.com", "Password123!")).ok
    ).toBe(true);
  });

  it("signs out other sessions on password change but keeps the current one", async () => {
    const user = await createUserAccount({
      email: "sessions@example.com",
      fullName: "Session Test",
      password: "Password123!",
    });
    const current = (await createSession(user.id)).token;
    const other = (await createSession(user.id)).token;

    await updateUserProfileAndSettings(
      user.id,
      { currentPassword: "Password123!", newPassword: "NewPassword123!" },
      current
    );

    expect((await getUserFromSessionToken(current))?.id).toBe(user.id);
    expect(await getUserFromSessionToken(other)).toBeNull();
  });

  it("changes only the preferences that are sent", async () => {
    const user = await createUserAccount({
      email: "prefs@example.com",
      fullName: "Prefs Test",
      password: "Password123!",
    });
    await updateUserProfileAndSettings(user.id, {
      preferences: { defaultShowTextLayer: false, compactMode: true },
    });
    const updated = await updateUserProfileAndSettings(user.id, {
      preferences: { compactMode: false, defaultShowTextLayer: undefined },
    });
    expect(updated.preferences).toEqual({
      defaultShowTextLayer: false,
      compactMode: false,
    });
  });

  it("rejects privileged self-registration roles and forces client-only signup via /api/auth/register", async () => {
    for (const attemptedRole of ["attorney", "staff", "admin"]) {
      const req = new Request("https://app.example.com/api/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "198.51.100.10",
        },
        body: JSON.stringify({
          email: `escalate.${attemptedRole}@example.com`,
          fullName: "Attacker User",
          password: "Password123!",
          role: attemptedRole,
        }),
      });
      const res = await registerPost(req);
      expect(res.status).toBe(403);
      expect(
        await getUserByEmail(`escalate.${attemptedRole}@example.com`)
      ).toBeNull();
    }

    const okReq = new Request("https://app.example.com/api/auth/register", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-real-ip": "198.51.100.11",
      },
      body: JSON.stringify({
        email: "new.client@example.com",
        fullName: "New Client",
        password: "Password123!",
      }),
    });
    const okRes = await registerPost(okReq);
    expect(okRes.status).toBe(201);
    const body = (await okRes.json()) as { user: { role: string } };
    expect(body.user.role).toBe("client");
    expect(okRes.headers.get("set-cookie")).toContain("HttpOnly");
    expect(okRes.headers.get("set-cookie")).toContain("Secure");
  });

  it("gates demo user seeding behind non-production ENABLE_DEMO_USERS=true", async () => {
    const prevDemo = process.env.ENABLE_DEMO_USERS;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      delete process.env.ENABLE_DEMO_USERS;
      await ensureDemoUsersSeeded();
      expect(await getUserByEmail("attorney@pinnacle.example")).toBeNull();

      process.env.ENABLE_DEMO_USERS = "true";
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      await ensureDemoUsersSeeded();
      expect(await getUserByEmail("attorney@pinnacle.example")).toBeNull();

      (process.env as Record<string, string | undefined>).NODE_ENV = "test";
      await ensureDemoUsersSeeded();
      expect(
        (await getUserByEmail("attorney@pinnacle.example"))?.user.role
      ).toBe("attorney");
    } finally {
      if (prevDemo === undefined) delete process.env.ENABLE_DEMO_USERS;
      else process.env.ENABLE_DEMO_USERS = prevDemo;
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  });

  it("enforces IP rate limiting and rejects oversized passwords", async () => {
    const req = new Request("https://app.example.com/api/auth/login", {
      headers: { "x-real-ip": "203.0.113.5" },
    });
    expect((await consumeAuthRateLimit(req, "login", 2, 60_000)).allowed).toBe(
      true
    );
    expect((await consumeAuthRateLimit(req, "login", 2, 60_000)).allowed).toBe(
      true
    );
    const blocked = await consumeAuthRateLimit(req, "login", 2, 60_000);
    expect(blocked.allowed).toBe(false);

    await expect(
      createUserAccount({
        email: "hugepass@example.com",
        fullName: "Huge Pass",
        password: "a".repeat(300),
      })
    ).rejects.toThrow(/256/);
    expect(verifyPassword("a".repeat(300), hashPassword("Password123!"))).toBe(
      false
    );
  });

  it("logs in bootstrapped admin, sets Secure cookie only on HTTPS, and resolves session user", async () => {
    const prevEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
    const prevPass = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    const prevVercel = process.env.VERCEL;
    try {
      process.env.ADMIN_BOOTSTRAP_EMAIL = "admin@justiceamplified.test";
      process.env.ADMIN_BOOTSTRAP_PASSWORD = "AdminLongPassword123!";
      process.env.VERCEL = "1";

      const localReq = new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@justiceamplified.test",
          password: "AdminLongPassword123!",
        }),
      });
      const localRes = await loginPost(localReq);
      expect(localRes.status).toBe(200);
      const localCookie = localRes.headers.get("set-cookie") || "";
      expect(localCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(localCookie).toContain("HttpOnly");
      expect(localCookie).not.toContain("; Secure");

      const tokenMatch = new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`).exec(localCookie);
      expect(tokenMatch?.[1]).toBeTruthy();
      const sessionUser = await getUserFromSessionToken(tokenMatch![1]);
      expect(sessionUser?.role).toBe("admin");

      const httpsReq = new Request("https://app.vercel.app/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-proto": "https",
        },
        body: JSON.stringify({
          email: "admin@justiceamplified.test",
          password: "AdminLongPassword123!",
        }),
      });
      const httpsRes = await loginPost(httpsReq);
      expect(httpsRes.status).toBe(200);
      expect(httpsRes.headers.get("set-cookie")).toContain("Secure");
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_BOOTSTRAP_EMAIL;
      else process.env.ADMIN_BOOTSTRAP_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
      else process.env.ADMIN_BOOTSTRAP_PASSWORD = prevPass;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }
  });

  it("sanitizes and merges expanded UserPreferences across partial updates", async () => {
    const user = await createUserAccount({
      email: "prefs.user@example.com",
      fullName: "Prefs Tester",
      password: "Password123!",
      role: "attorney",
    });

    const sanitized = sanitizeUserPreferences({
      compactMode: true,
      sidebarPinned: true,
      reducedMotion: true,
      defaultAttorneyTab: "documents",
      defaultTimelineOrder: "desc",
      defaultShowUndatedInTimeline: true,
      defaultChatState: "expanded",
      defaultDraftVisibility: "attorney_only",
      calendarView: "week",
      calendarWeekStartsOn: 1,
      calendarDensity: "compact",
      calendarScope: "deadlines_only",
      calendarShowCompleted: false,
      calendarShowWeekends: false,
      unknownKey: "ignored",
    });

    expect(sanitized).toEqual({
      compactMode: true,
      sidebarPinned: true,
      reducedMotion: true,
      defaultAttorneyTab: "documents",
      defaultTimelineOrder: "desc",
      defaultShowUndatedInTimeline: true,
      defaultChatState: "expanded",
      defaultDraftVisibility: "attorney_only",
      calendarView: "week",
      calendarWeekStartsOn: 1,
      calendarDensity: "compact",
      calendarScope: "deadlines_only",
      calendarShowCompleted: false,
      calendarShowWeekends: false,
    });

    const first = await updateUserProfileAndSettings(user.id, {
      preferences: sanitized,
    });
    expect(first.preferences?.compactMode).toBe(true);
    expect(first.preferences?.calendarView).toBe("week");

    // Partial update preserves existing keys
    const second = await updateUserProfileAndSettings(user.id, {
      preferences: { defaultShowTextLayer: false },
    });
    expect(second.preferences?.defaultShowTextLayer).toBe(false);
    expect(second.preferences?.compactMode).toBe(true);
    expect(second.preferences?.defaultDraftVisibility).toBe("attorney_only");
    expect(second.preferences?.calendarWeekStartsOn).toBe(1);
  });

  it("saves contact details, clears them with null, and rejects bad values", async () => {
    const user = await createUserAccount({
      email: "contact@example.com",
      fullName: "Contact Tester",
      password: "Password123!",
    });

    const saved = await updateUserProfileAndSettings(user.id, {
      phone: " +1 (415) 555-0132 ext. 7 ",
      address: "500 Market St\r\nSan Francisco, CA 94105 ",
    });
    expect(saved.phone).toBe("+1 (415) 555-0132 ext. 7");
    expect(saved.address).toBe("500 Market St\nSan Francisco, CA 94105");

    // Fields that aren't sent are left alone.
    const renamed = await updateUserProfileAndSettings(user.id, { fullName: "New Name" });
    expect(renamed).toMatchObject({ phone: saved.phone, address: saved.address });

    const cleared = await updateUserProfileAndSettings(user.id, { phone: null, address: "" });
    expect(cleared.phone).toBeUndefined();
    expect(cleared.address).toBeUndefined();

    for (const phone of ["12345", "call me", "1234567890123456"]) {
      await expect(updateUserProfileAndSettings(user.id, { phone })).rejects.toThrow(
        /valid phone number/i
      );
    }
    await expect(
      updateUserProfileAndSettings(user.id, { address: "x".repeat(301) })
    ).rejects.toThrow(/300 characters/);
  });

  it("changes the sign-in email only with the current password and a free address", async () => {
    const user = await createUserAccount({
      email: "old@example.com",
      fullName: "Email Tester",
      password: "Password123!",
    });
    await createUserAccount({
      email: "taken@example.com",
      fullName: "Someone Else",
      password: "Password123!",
    });
    const change = (email: string, currentPassword?: string) =>
      updateUserProfileAndSettings(user.id, { email, currentPassword });

    await expect(change("new@example.com")).rejects.toThrow(/current password/i);
    await expect(change("new@example.com", "wrong")).rejects.toThrow(/current password/i);
    // Without the password, a taken address must not be distinguishable.
    await expect(change("taken@example.com")).rejects.toThrow(/current password/i);
    await expect(change("Taken@Example.com", "Password123!")).rejects.toThrow(/already exists/i);
    await expect(change("not-an-email", "Password123!")).rejects.toThrow(/valid email/i);

    // Re-sending the same address isn't a change.
    expect((await change(" OLD@example.com ")).email).toBe("old@example.com");

    expect((await change("New@Example.com", "Password123!")).email).toBe("new@example.com");
    expect((await authenticateCredentials("new@example.com", "Password123!")).ok).toBe(true);
    expect((await authenticateCredentials("old@example.com", "Password123!")).ok).toBe(false);

    const log = await (await getDb()).get(
      "SELECT detail FROM security_audit_logs WHERE event_type = 'EMAIL_CHANGED' AND user_id = ?",
      user.id
    );
    expect(log?.detail).toContain("old@example.com");
  });

  it("revokes all other active sessions while keeping the current session valid", async () => {
    const user = await createUserAccount({
      email: "sessions.user@example.com",
      fullName: "Session Tester",
      password: "Password123!",
      role: "client",
    });

    const s1 = await createSession(user.id, "browser-1");
    const s2 = await createSession(user.id, "browser-2");
    const s3 = await createSession(user.id, "browser-3");

    const revoked = await revokeOtherUserSessions(user.id, s1.token);
    expect(revoked).toBe(2);

    expect((await getUserFromSessionToken(s1.token))?.id).toBe(user.id);
    expect(await getUserFromSessionToken(s2.token)).toBeNull();
    expect(await getUserFromSessionToken(s3.token)).toBeNull();

    const secondPass = await revokeOtherUserSessions(user.id, s1.token);
    expect(secondPass).toBe(0);
  });
});
