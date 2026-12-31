import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSession,
  createUserAccount,
  getUserFromSessionToken,
} from "@/lib/auth/auth";
import {
  adminHref,
  parseAdminRoute,
  relationshipLabel,
  type AdminRoute,
  type UserCasePage,
  type UserPage,
} from "@/lib/admin/directory";
import {
  createMatter,
  grantMatterAccess,
  listMatterAccessUsers,
  listMatters,
  listSecurityLogs,
  resetDbConnectionForTests,
  revokeMatterAccess,
  updateUserAdminFields,
} from "@/lib/domain/db";
import type { Matter, UserAccount, UserRole } from "@/lib/domain/types";

let mockCurrentUser: UserAccount | null = null;

vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => mockCurrentUser,
}));

import { POST as accessPost } from "@/app/api/admin/access/route";
import { GET as activityGet } from "@/app/api/admin/users/[userId]/activity/route";
import { GET as userCasesGet } from "@/app/api/admin/users/[userId]/matters/route";
import { POST as revokeSessionsPost } from "@/app/api/admin/users/[userId]/revoke-sessions/route";
import { GET as userGet } from "@/app/api/admin/users/[userId]/route";
import { GET as usersGet, PATCH as usersPatch } from "@/app/api/admin/users/route";
import { setSuperAdmin } from "@/lib/auth/super-admin";
import { saveSubscription } from "@/lib/domain/account-services";
import { POST as mattersPost } from "@/app/api/matters/route";

const BASE = "https://app.example.com/api";

function makeMatter(id: string, ownerUserId?: string, patch: Partial<Matter> = {}): Matter {
  return {
    id,
    title: `Case ${id}`,
    // The same name and email on every case: neither may create a link.
    clientName: "Maya Reed",
    clientEmail: "maya@example.com",
    opposingParty: "Ashford",
    opposingAliases: [],
    jurisdiction: "Texas",
    disputeType: "Contract Dispute",
    clientSummary: "",
    stage: "attorney_review",
    urgency: "normal",
    conflictStatus: "clear",
    engagementAcknowledged: true,
    extractionProvider: "deterministic",
    ownerUserId,
    isSample: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  };
}

const withUser = (userId: string) => ({ params: Promise.resolve({ userId }) });

async function users(query = ""): Promise<UserPage> {
  const res = await usersGet(new Request(`${BASE}/admin/users?${query}`));
  expect(res.status).toBe(200);
  return res.json();
}

async function casesOf(userId: string, query = ""): Promise<UserCasePage> {
  const res = await userCasesGet(
    new Request(`${BASE}/admin/users/${userId}/matters?${query}`),
    withUser(userId)
  );
  expect(res.status).toBe(200);
  return res.json();
}

const ids = (page: UserCasePage) => page.cases.map((c) => c.id).sort();

const post = (url: string, body: unknown) =>
  new Request(`${BASE}${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("administrator user directory", () => {
  let tmpDir: string;
  let admin: UserAccount;
  let attorney: UserAccount;
  let coCounsel: UserAccount;
  let staff: UserAccount;
  let maya: UserAccount;

  const account = (email: string, fullName: string, role: UserRole) =>
    createUserAccount({ email, fullName, role, password: "Password123!" });

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-directory-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "directory-test.db");
    await resetDbConnectionForTests();
    admin = await account("root@firm.example", "Owen Cole", "admin");
    attorney = await account("elena@firm.example", "Elena Morgan", "attorney");
    coCounsel = await account("ben@firm.example", "Ben Hart", "attorney");
    staff = await account("priya@firm.example", "Priya Rao", "staff");
    maya = await account("maya@example.com", "Maya Reed", "client");

    // One case with a client, two attorneys and a staff member.
    await createMatter(makeMatter("shared", attorney.id));
    await grantMatterAccess("shared", maya.id, "viewer");
    await grantMatterAccess("shared", coCounsel.id, "attorney");
    await grantMatterAccess("shared", staff.id, "staff");
    await createMatter(makeMatter("bens-own", coCounsel.id));
    await createMatter(makeMatter("sample"));
    mockCurrentUser = admin;
  });

  afterEach(async () => {
    mockCurrentUser = null;
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("refuses every endpoint to anyone who isn't an administrator", async () => {
    const calls = () => [
      usersGet(new Request(`${BASE}/admin/users`)),
      userGet(new Request(BASE), withUser(maya.id)),
      userCasesGet(new Request(BASE), withUser(maya.id)),
      activityGet(new Request(BASE), withUser(maya.id)),
      revokeSessionsPost(new Request(BASE), withUser(maya.id)),
    ];
    for (const user of [attorney, staff, maya]) {
      mockCurrentUser = user;
      for (const call of calls()) expect((await call).status).toBe(403);
    }
    mockCurrentUser = null;
    for (const call of calls()) expect((await call).status).toBe(401);
  });

  it("lists every account once, including those with no cases", async () => {
    const page = await users();
    expect(page.total).toBe(5);
    expect(page.users.map((u) => u.fullName)).toEqual([
      "Ben Hart",
      "Elena Morgan",
      "Maya Reed",
      "Owen Cole",
      "Priya Rao",
    ]);
    // Only what the list shows.
    expect(Object.keys(page.users[0]).sort()).toEqual([
      "email",
      "fullName",
      "id",
      "isActive",
      "role",
    ]);
  });

  it("searches, filters and counts across all pages", async () => {
    for (let i = 1; i <= 12; i++) {
      await account(`c${i}@example.com`, `Client ${String(i).padStart(2, "0")}`, "client");
    }
    const second = await users("page=2");
    expect(second).toMatchObject({ total: 17, page: 2, pageCount: 3 });
    expect(second.users).toHaveLength(8);
    // Someone who isn't on the first page is still found, whatever the case.
    expect((await users("search=PRIYA")).users.map((u) => u.id)).toEqual([staff.id]);
    expect((await users("search=reed%20maya")).total).toBe(1);
    expect((await users("search=ben@firm")).total).toBe(1);
    expect((await users("role=attorney")).total).toBe(2);
    // These characters are wildcards in SQL, and must not match everything.
    expect((await users("search=%25")).total).toBe(0);
    expect((await users("search=_")).total).toBe(0);
    // Past the end shows the last page.
    expect((await users("page=99")).page).toBe(3);

    await updateUserAdminFields(maya.id, { isActive: false });
    expect((await users("status=inactive")).users.map((u) => u.id)).toEqual([maya.id]);
    expect((await users("status=active&role=client")).total).toBe(12);
    const bad = await usersGet(new Request(`${BASE}/admin/users?role=owner`));
    expect(bad.status).toBe(400);
  });

  it("shows a level for clients only, which any administrator can change without touching payments", async () => {
    const level = async (id: string) => (await users()).users.find((u) => u.id === id)?.level;
    const move = (userId: string, to: unknown) =>
      usersPatch(new Request(`${BASE}/admin/users`, { method: "PATCH", body: JSON.stringify({ userId, level: to }) }));
    expect((await users()).users.filter((u) => u.level).map((u) => u.id)).toEqual([maya.id]);
    expect(await level(maya.id)).toMatchObject({ level: 1, name: "AI Self-Help", given: false });

    // With an owner in place, an ordinary administrator still manages clients.
    const owner = await account("owner@firm.example", "Zoe Lane", "admin");
    await setSuperAdmin(owner.id, true);
    expect((await move(maya.id, 3)).status).toBe(200);
    expect(await level(maya.id)).toMatchObject({ level: 3, name: "Attorney Assistance", given: true, paidLevel: 1 });
    expect((await move(attorney.id, 3)).status).toBe(403);
    mockCurrentUser = { ...owner, isSuperAdmin: true };
    expect((await move(attorney.id, 3)).status).toBe(400);
    for (const bad of [0, 5, "3", null]) expect((await move(maya.id, bad)).status).toBe(400);
    for (const user of [attorney, staff, maya]) {
      mockCurrentUser = user;
      expect((await move(maya.id, 4)).status).toBe(403);
    }
    mockCurrentUser = admin;

    // Set back to what they pay for, it follows their plan again.
    await saveSubscription({ userId: maya.id, planId: "guided", status: "active", cancelAtPeriodEnd: false }, 5);
    expect(await level(maya.id)).toMatchObject({ level: 3, paidLevel: 2, paidName: "Guided Support" });
    expect((await move(maya.id, 2)).status).toBe(200);
    expect(await level(maya.id)).toMatchObject({ level: 2, given: false });

    // Sorted by level, people who aren't on one come last both ways.
    const free = await account("abe@example.com", "Abe Free", "client");
    for (const [direction, first] of [["asc", [free.id, maya.id]], ["desc", [maya.id, free.id]]] as const) {
      const sorted = (await users(`sort=level&direction=${direction}`)).users;
      expect(sorted.slice(0, 2).map((u) => u.id)).toEqual(first);
      expect(sorted.slice(2).every((u) => !u.level)).toBe(true);
    }
  });

  it("keeps people with the same name apart", async () => {
    const other = await account("other-maya@example.com", "Maya Reed", "client");
    expect((await users("search=maya+reed")).users.map((u) => u.id).sort()).toEqual(
      [maya.id, other.id].sort()
    );
    expect((await casesOf(maya.id)).total).toBe(1);
    expect((await casesOf(other.id)).associatedTotal).toBe(0);
  });

  it("shows a shared case under everyone on it, once, with their connection", async () => {
    const connection = async (user: UserAccount) =>
      (await casesOf(user.id)).cases
        .filter((c) => c.id === "shared")
        .map((c) => c.relationship);
    expect(await connection(attorney)).toEqual(["owner"]);
    expect(await connection(coCounsel)).toEqual(["attorney"]);
    expect(await connection(staff)).toEqual(["staff"]);
    expect(await connection(maya)).toEqual(["viewer"]);
    expect(ids(await casesOf(coCounsel.id))).toEqual(["bens-own", "shared"]);
    expect(relationshipLabel("viewer", "client")).toBe("Client");
    expect(relationshipLabel("viewer", "attorney")).toBe("View only");
  });

  it("does not list every case under an administrator", async () => {
    expect((await casesOf(admin.id)).associatedTotal).toBe(0);
    await createMatter(makeMatter("admins-own", admin.id));
    await grantMatterAccess("shared", admin.id, "viewer");
    expect(ids(await casesOf(admin.id))).toEqual(["admins-own", "shared"]);
  });

  it("drops revoked access, unless the user still owns the case", async () => {
    await revokeMatterAccess("shared", staff.id);
    expect((await casesOf(staff.id)).associatedTotal).toBe(0);
    await revokeMatterAccess("shared", attorney.id);
    expect((await casesOf(attorney.id)).cases[0].relationship).toBe("owner");
  });

  it("searches, filters and sorts within one user's cases", async () => {
    await createMatter(
      makeMatter("8c1f-22aa-lease", attorney.id, {
        title: "Vale Lease Dispute",
        clientName: "Daniel Vale",
        disputeType: "Real Estate",
        jurisdiction: "Dallas, TX",
        stage: "declined",
        createdAt: "2026-02-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
      })
    );
    await createMatter(
      makeMatter("won", attorney.id, {
        title: "Alder Claim",
        stage: "accepted",
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:00.000Z",
      })
    );
    const found = async (query: string) => ids(await casesOf(attorney.id, query));
    for (const search of ["lease", "daniel", "real estate", "dallas", "22AALEASE"]) {
      expect(await found(`search=${encodeURIComponent(search)}`)).toEqual([
        "8c1f-22aa-lease",
      ]);
    }
    // Another attorney's case never shows up in this user's search.
    expect(await found("search=bens")).toEqual([]);
    expect(await found("status=closed")).toEqual(["8c1f-22aa-lease"]);
    expect(await found("status=active")).toEqual(["won"]);
    expect(await found("status=pending")).toEqual(["shared"]);
    expect(await casesOf(attorney.id, "status=active")).toMatchObject({
      total: 1,
      associatedTotal: 3,
    });
    const order = async (sort: string) =>
      (await casesOf(attorney.id, `sort=${sort}`)).cases.map((c) => c.id);
    expect(await order("")).toEqual(["8c1f-22aa-lease", "won", "shared"]);
    expect(await order("created")).toEqual(["won", "8c1f-22aa-lease", "shared"]);
    expect(await order("title")).toEqual(["won", "shared", "8c1f-22aa-lease"]);
    expect(ids(await casesOf(coCounsel.id, "relationship=attorney"))).toEqual(["shared"]);
    // What they could still be added to.
    expect(ids(await casesOf(maya.id, "relationship=none"))).toEqual(
      ["8c1f-22aa-lease", "bens-own", "sample", "won"].sort()
    );
  });

  it("reports logins, including the one that registering makes", async () => {
    const profile = async () =>
      (await (await userGet(new Request(BASE), withUser(maya.id))).json()).user;
    expect(await profile()).toMatchObject({ activeSessions: 0, role: "client" });
    expect((await profile()).lastLoginAt).toBeUndefined();
    await createSession(maya.id);
    expect((await profile()).lastLoginAt).toBeTruthy();
    expect((await profile()).activeSessions).toBe(1);
    expect(JSON.stringify(await profile())).not.toMatch(/password|phone|address/i);
    expect((await userGet(new Request(BASE), withUser("nobody"))).status).toBe(404);
  });

  it("signs a user out everywhere, but not yourself", async () => {
    const { token } = await createSession(maya.id);
    expect((await revokeSessionsPost(new Request(BASE), withUser(maya.id))).status).toBe(200);
    expect(await getUserFromSessionToken(token)).toBeNull();
    expect((await listSecurityLogs(5))[0].eventType).toBe("ADMIN_SESSIONS_REVOKED");
    expect((await revokeSessionsPost(new Request(BASE), withUser(admin.id))).status).toBe(400);
  });

  it("assigns a case once and never downgrades its owner", async () => {
    const assign = (userId: string, accessRole: string) =>
      accessPost(post("/admin/access", { matterId: "bens-own", userId, accessRole }));
    expect((await assign(staff.id, "staff")).status).toBe(200);
    expect((await assign(staff.id, "staff")).status).toBe(200);
    const granted = (await listSecurityLogs(20)).filter(
      (l) => l.eventType === "ADMIN_MATTER_ACCESS_GRANTED"
    );
    expect(granted).toHaveLength(1);
    expect((await casesOf(staff.id)).associatedTotal).toBe(2);
    expect((await assign(coCounsel.id, "viewer")).status).toBe(409);
    expect((await casesOf(coCounsel.id, "relationship=owner")).total).toBe(1);
  });

  it("starts a case with the people the administrator chose", async () => {
    const res = await mattersPost(
      post("/matters", {
        intakeFor: "client",
        participants: [
          { userId: maya.id, accessRole: "viewer" },
          { userId: attorney.id, accessRole: "attorney" },
          { userId: attorney.id, accessRole: "attorney" },
          { userId: staff.id, accessRole: "staff" },
        ],
      })
    );
    expect(res.status).toBe(201);
    const { matter } = (await res.json()) as { matter: Matter };
    expect(matter).toMatchObject({ clientName: "Maya Reed", clientEmail: maya.email });
    const access = Object.fromEntries(
      (await listMatterAccessUsers(matter.id)).map((m) => [m.userId, m.accessRole])
    );
    expect(access).toEqual({
      [admin.id]: "owner",
      [maya.id]: "viewer",
      [attorney.id]: "attorney",
      [staff.id]: "staff",
    });
    expect(ids(await casesOf(staff.id))).toContain(matter.id);
  });

  it("saves nothing when a chosen person can't be added", async () => {
    const before = (await listMatters()).length;
    const create = async (participants: unknown) =>
      (await mattersPost(post("/matters", { clientName: "X", participants }))).status;
    expect(await create([{ userId: "nobody", accessRole: "viewer" }])).toBe(400);
    // A client can't be made counsel on a case.
    expect(await create([{ userId: maya.id, accessRole: "attorney" }])).toBe(400);
    expect(await create([{ userId: maya.id, accessRole: "owner" }])).toBe(400);
    await updateUserAdminFields(staff.id, { isActive: false });
    expect(await create([{ userId: staff.id, accessRole: "staff" }])).toBe(400);
    mockCurrentUser = attorney;
    expect(await create([{ userId: maya.id, accessRole: "viewer" }])).toBe(403);
    expect(await listMatters()).toHaveLength(before);
  });
});

describe("administrator addresses", () => {
  it("reads back every address it writes", () => {
    const routes: AdminRoute[] = [
      { view: "directory" },
      { view: "user", userId: "u&1" },
      { view: "tool", tool: "security" },
      { view: "case", matterId: "m 1", userId: undefined },
      { view: "case", matterId: "m1", userId: "u1" },
      { view: "new", userId: undefined },
      { view: "new", userId: "u1" },
    ];
    for (const route of routes) {
      const url = new URL(adminHref(route), "https://app.example.com");
      expect(parseAdminRoute(url.searchParams)).toEqual(route);
    }
    expect(parseAdminRoute(new URLSearchParams("tool=nope"))).toEqual({
      view: "directory",
    });
  });
});
