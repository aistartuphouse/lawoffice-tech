import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authenticateCredentials,
  createSession,
  createUserAccount,
  ensureEnvAdminBootstrapped,
  getUserFromSessionToken,
} from "@/lib/auth/auth";
import {
  canUserAccessMatter,
  createMatter,
  listMatterQueue,
  listSecurityLogs,
  logSecurityEvent,
  resetDbConnectionForTests,
} from "@/lib/domain/db";
import type { Matter, UserAccount } from "@/lib/domain/types";

let mockCurrentUser: UserAccount | null = null;

vi.mock("@/lib/auth/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/auth")>(
    "@/lib/auth/auth"
  );
  return {
    ...actual,
    getCurrentUser: async () => mockCurrentUser,
  };
});

import { POST as registerPost } from "@/app/api/auth/register/route";
import { GET as securityGet } from "@/app/api/security/route";
import { GET as securityExport } from "@/app/api/security/export/route";
import { toCsv } from "@/lib/text/csv";
import { GET as matterGet, DELETE as matterDelete } from "@/app/api/matters/[id]/route";
import { GET as adminUsersGet, PATCH as adminUsersPatch } from "@/app/api/admin/users/route";
import { POST as adminAccessPost, DELETE as adminAccessDelete } from "@/app/api/admin/access/route";

function makeMatter(id: string, ownerUserId: string, title: string): Matter {
  const now = new Date().toISOString();
  return {
    id,
    title,
    clientName: "Acme Client",
    clientEmail: "acme@example.com",
    opposingParty: "Vendor Co",
    opposingAliases: [],
    jurisdiction: "California",
    disputeType: "Contract Dispute",
    clientSummary: "Test dispute.",
    stage: "triage",
    urgency: "normal",
    conflictStatus: "clear",
    engagementAcknowledged: true,
    extractionProvider: "deterministic",
    ownerUserId,
    isSample: false,
    createdAt: now,
    updatedAt: now,
  };
}

describe("Admin Bootstrap, Oversight View & Strict User Scoping", () => {
  let tmpDir: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-admin-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "admin-test.db");
    for (const k of [
      "ADMIN_BOOTSTRAP_EMAIL",
      "ADMIN_BOOTSTRAP_PASSWORD",
      "ADMIN_BOOTSTRAP_NAME",
      "ADMIN_BOOTSTRAP_ORG",
    ]) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    await resetDbConnectionForTests();
    mockCurrentUser = null;
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("blocks self-registering as admin and bootstraps admin strictly from env vars with >= 12 char password", async () => {
    const regRes = await registerPost(
      new Request("https://app.example.com/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-real-ip": "198.51.100.77" },
        body: JSON.stringify({
          email: "sneaky@example.com",
          fullName: "Sneaky Admin",
          password: "StrongPassword123!",
          role: "admin",
        }),
      })
    );
    expect(regRes.status).toBe(403);

    // Weak env password (< 12 chars) is rejected safely
    process.env.ADMIN_BOOTSTRAP_EMAIL = "admin@firm.example";
    process.env.ADMIN_BOOTSTRAP_PASSWORD = "short";
    expect(await ensureEnvAdminBootstrapped()).toBeNull();

    // Valid env bootstrap creates exactly one admin and respects 8h TTL
    process.env.ADMIN_BOOTSTRAP_PASSWORD = "SuperStrongAdminPass!2026";
    process.env.ADMIN_BOOTSTRAP_NAME = "Chief Admin";
    const admin = await ensureEnvAdminBootstrapped();
    expect(admin?.role).toBe("admin");
    expect(admin?.fullName).toBe("Chief Admin");

    const authCheck = await authenticateCredentials(
      "admin@firm.example",
      "SuperStrongAdminPass!2026"
    );
    expect(authCheck.ok).toBe(true);

    const session = await createSession(admin!.id);
    const ttlMs = new Date(session.expiresAt).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(7 * 60 * 60 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(8 * 60 * 60 * 1000 + 5000);

    // Subsequent bootstrap with different env email does nothing once an admin exists
    process.env.ADMIN_BOOTSTRAP_EMAIL = "other@firm.example";
    const second = await ensureEnvAdminBootstrapped();
    expect(second?.email).toBe("admin@firm.example");
  });

  it("handles concurrent ensureEnvAdminBootstrapped calls without UNIQUE constraint errors", async () => {
    process.env.ADMIN_BOOTSTRAP_EMAIL = "race@firm.example";
    process.env.ADMIN_BOOTSTRAP_PASSWORD = "SuperStrongAdminPass!2026";
    const results = await Promise.all([
      ensureEnvAdminBootstrapped(),
      ensureEnvAdminBootstrapped(),
      ensureEnvAdminBootstrapped(),
    ]);
    expect(results.every((r) => r?.email === "race@firm.example")).toBe(true);
  });

  it("scopes non-admin accounts to own/shared matters while admin sees all cases with audit logging", async () => {
    const client1 = await createUserAccount({
      email: "c1@example.com",
      fullName: "Client One",
      password: "Password123!",
      role: "client",
    });
    const attorney1 = await createUserAccount({
      email: "a1@example.com",
      fullName: "Attorney One",
      password: "Password123!",
      role: "attorney",
    });
    const admin = await createUserAccount({
      email: "admin@example.com",
      fullName: "Admin User",
      password: "AdminPassword123!",
      role: "admin",
    });

    const m1 = await createMatter(makeMatter("m-1", client1.id, "Client 1 Case"));
    const m2 = await createMatter(makeMatter("m-2", attorney1.id, "Attorney 1 Case"));

    expect(await canUserAccessMatter(client1, m2)).toBe(false);
    expect(await canUserAccessMatter(attorney1, m1)).toBe(false);
    expect(await canUserAccessMatter(admin, m1)).toBe(true);
    expect(await canUserAccessMatter(admin, m2)).toBe(true);

    const adminQueue = await listMatterQueue(admin);
    expect(adminQueue).toHaveLength(2);
    expect(adminQueue.find((q) => q.matter.id === "m-1")?.owner?.email).toBe(
      "c1@example.com"
    );

    // Security logs & admin endpoints deny non-admins
    mockCurrentUser = attorney1;
    expect((await securityGet()).status).toBe(403);
    expect((await securityExport()).status).toBe(403);
    expect(
      (await adminUsersGet(new Request("https://app.example.com/api/admin/users"))).status
    ).toBe(403);

    // Admin viewing another user's matter logs ADMIN_MATTER_VIEWED (deduped)
    mockCurrentUser = admin;
    const view1 = await matterGet(
      new Request("https://app.example.com/api/matters/m-1"),
      { params: Promise.resolve({ id: "m-1" }) }
    );
    expect(view1.status).toBe(200);
    await matterGet(
      new Request("https://app.example.com/api/matters/m-1"),
      { params: Promise.resolve({ id: "m-1" }) }
    );
    const viewLogs = (await listSecurityLogs(20)).filter(
      (l) => l.eventType === "ADMIN_MATTER_VIEWED" && l.targetMatterId === "m-1"
    );
    expect(viewLogs).toHaveLength(1);

    // Admin grants access to attorney1 on m-1 -> now attorney1 can access m-1
    const grantRes = await adminAccessPost(
      new Request("https://app.example.com/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matterId: "m-1",
          email: attorney1.email,
          accessRole: "attorney",
        }),
      })
    );
    expect(grantRes.status).toBe(200);
    expect(await canUserAccessMatter(attorney1, m1)).toBe(true);

    // Admin revokes access -> attorney1 loses access again
    const revokeRes = await adminAccessDelete(
      new Request("https://app.example.com/api/admin/access", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matterId: "m-1", userId: attorney1.id }),
      })
    );
    expect(revokeRes.status).toBe(200);
    expect(await canUserAccessMatter(attorney1, m1)).toBe(false);

    // Admin deleting another user's matter logs ADMIN_MATTER_DELETED
    const delRes = await matterDelete(
      new Request("https://app.example.com/api/matters/m-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "m-1" }) }
    );
    expect(delRes.status).toBe(200);
    expect(
      (await listSecurityLogs(20)).some(
        (l) => l.eventType === "ADMIN_MATTER_DELETED" && l.targetMatterId === "m-1"
      )
    ).toBe(true);
  });

  it("exports every security log entry as a file and records that it did", async () => {
    const admin = await createUserAccount({
      email: "admin@example.com",
      fullName: "Admin User",
      password: "AdminPassword123!",
      role: "admin",
    });
    // More than the 100 the screen shows, and one a spreadsheet would run.
    for (let i = 0; i < 105; i++) {
      await logSecurityEvent({ userId: admin.id, eventType: "TEST_EVENT", detail: `Entry ${i}, "quoted"` });
    }
    await logSecurityEvent({ userId: admin.id, eventType: "TEST_EVENT", detail: "=HYPERLINK(1)" });

    mockCurrentUser = admin;
    const res = await securityExport();
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="security-log-.*\.csv"$/);
    const text = await res.text();
    expect(text.match(/Test event/g)).toHaveLength(106);
    expect(text).toContain('"Entry 0, ""quoted""",admin@example.com');
    expect(text).toContain("'=HYPERLINK(1)");
    expect((await listSecurityLogs(null)).filter((l) => l.eventType === "SECURITY_LOG_EXPORTED")).toHaveLength(1);
  });

  it("keeps commas, line breaks and formulas in one CSV cell", () => {
    expect(toCsv([["a,b", "two\nlines", " +1", undefined, "plain"]])).toBe(
      "\uFEFF\"a,b\",\"two\nlines\",' +1,,plain\r\n"
    );
  });

  it("prevents admin self-demotion/deactivation and revokes user sessions on role change or deactivation", async () => {
    const admin = await createUserAccount({
      email: "admin@example.com",
      fullName: "Admin User",
      password: "AdminPassword123!",
      role: "admin",
    });
    const client = await createUserAccount({
      email: "user@example.com",
      fullName: "Normal User",
      password: "Password123!",
      role: "client",
    });
    const userSession = await createSession(client.id);
    expect((await getUserFromSessionToken(userSession.token))?.id).toBe(client.id);

    mockCurrentUser = admin;

    // Self-demotion & self-deactivation blocked
    const selfDemote = await adminUsersPatch(
      new Request("https://app.example.com/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: admin.id, role: "client" }),
      })
    );
    expect(selfDemote.status).toBe(400);

    const selfDeactivate = await adminUsersPatch(
      new Request("https://app.example.com/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: admin.id, isActive: false }),
      })
    );
    expect(selfDeactivate.status).toBe(400);

    // Promoting another user revokes their old session so new role applies cleanly
    const promoteRes = await adminUsersPatch(
      new Request("https://app.example.com/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: client.id, role: "attorney" }),
      })
    );
    expect(promoteRes.status).toBe(200);
    expect(await getUserFromSessionToken(userSession.token)).toBeNull();
  });
});
