import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUserAccount } from "@/lib/auth/auth";
import {
  canUserAccessMatter,
  createMatter,
  getMatter,
  grantMatterAccess,
  listMatterQueue,
  resetDbConnectionForTests,
  revokeMatterAccess,
} from "@/lib/domain/db";
import type { Matter, UserAccount, UserRole } from "@/lib/domain/types";

let mockCurrentUser: UserAccount | null = null;

vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => mockCurrentUser,
}));

import { GET as clientGet } from "@/app/api/clients/[id]/route";
import { GET as mattersGet, POST as mattersPost } from "@/app/api/matters/route";

function makeMatter(id: string, ownerUserId: string): Matter {
  const now = new Date().toISOString();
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
    createdAt: now,
    updatedAt: now,
  };
}

const getClient = (id: string) =>
  clientGet(new Request(`https://app.example.com/api/clients/${id}`), {
    params: Promise.resolve({ id }),
  });

const postMatter = (body: Record<string, unknown>) =>
  mattersPost(
    new Request("https://app.example.com/api/matters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );

describe("attorney client list permissions", () => {
  let tmpDir: string;
  let attorney: UserAccount;
  let otherAttorney: UserAccount;
  let maya: UserAccount;
  let leo: UserAccount;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-clients-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "clients-test.db");
    await resetDbConnectionForTests();
    const account = (email: string, fullName: string, role: UserRole) =>
      createUserAccount({ email, fullName, role, password: "Password123!" });
    attorney = await account("a@firm.example", "Amanda Todd", "attorney");
    otherAttorney = await account("b@firm.example", "Ben Cole", "attorney");
    maya = await account("maya@example.com", "Maya Reed", "client");
    leo = await account("leo@example.com", "Leo Tran", "client");

    await createMatter(makeMatter("shared", attorney.id));
    await grantMatterAccess("shared", maya.id, "viewer");
    await grantMatterAccess("shared", otherAttorney.id, "viewer");
    await createMatter(makeMatter("unlinked", attorney.id));
    await createMatter(makeMatter("others", otherAttorney.id));
    await grantMatterAccess("others", leo.id, "viewer");
  });

  afterEach(async () => {
    mockCurrentUser = null;
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("links clients by account, and only on cases the attorney can open", async () => {
    const queue = await listMatterQueue(attorney);
    const linked = Object.fromEntries(
      queue.map((q) => [q.matter.id, q.clients?.map((c) => c.id)])
    );
    // The unlinked case names Maya and her email, but isn't shared with her
    // account. The attorney given access to a case is not its client.
    expect(linked).toEqual({ shared: [maya.id], unlinked: [] });
  });

  it("links a client who opened the case themselves", async () => {
    await createMatter(makeMatter("own", leo.id));
    await grantMatterAccess("own", attorney.id, "attorney");
    const own = (await listMatterQueue(attorney)).find((q) => q.matter.id === "own");
    expect(own?.clients?.map((c) => c.id)).toEqual([leo.id]);
  });

  it("does not send client links to clients", async () => {
    mockCurrentUser = maya;
    const { matters } = await (await mattersGet()).json();
    expect(matters).toHaveLength(1);
    expect(matters[0].clients).toBeUndefined();
  });

  it("returns account details for the attorney's own client, without contact or login secrets", async () => {
    mockCurrentUser = attorney;
    const res = await getClient(maya.id);
    expect(res.status).toBe(200);
    const { client } = await res.json();
    expect(client).toMatchObject({
      id: maya.id,
      fullName: "Maya Reed",
      email: "maya@example.com",
    });
    expect(Object.keys(client).sort()).toEqual(
      expect.not.arrayContaining(["phone", "address", "preferences", "hasPassword", "createdAt", "lastLoginAt", "isActive"])
    );
  });

  it("answers the same for someone else's client, another attorney and an unknown id", async () => {
    mockCurrentUser = attorney;
    const bodies = [];
    for (const id of [leo.id, otherAttorney.id, "nobody"]) {
      const res = await getClient(id);
      expect(res.status).toBe(404);
      bodies.push(await res.json());
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
  });

  it("stops showing the account when access to the shared case ends", async () => {
    mockCurrentUser = attorney;
    await revokeMatterAccess("shared", maya.id);
    expect((await getClient(maya.id)).status).toBe(404);
  });

  it("refuses clients and signed-out visitors", async () => {
    mockCurrentUser = maya;
    expect((await getClient(maya.id)).status).toBe(403);
    mockCurrentUser = null;
    expect((await getClient(maya.id)).status).toBe(401);
  });

  it("opens a new case for an existing client and shares it with their account", async () => {
    mockCurrentUser = attorney;
    const res = await postMatter({
      intakeFor: "client",
      clientUserId: maya.id,
      clientName: "Reed Holdings LLC",
      clientEmail: "ignored@example.com",
    });
    expect(res.status).toBe(201);
    const { matter } = await res.json();
    expect(matter).toMatchObject({
      clientName: "Reed Holdings LLC",
      clientEmail: "maya@example.com",
      ownerUserId: attorney.id,
    });
    expect(await canUserAccessMatter(maya, (await getMatter(matter.id))!)).toBe(true);
  });

  it("refuses to open a case for a client outside the attorney's list", async () => {
    for (const [user, status] of [[attorney, 400], [maya, 403]] as const) {
      mockCurrentUser = user;
      const res = await postMatter({
        intakeFor: "client",
        clientUserId: leo.id,
        clientName: "Leo Tran",
      });
      expect(res.status).toBe(status);
    }
    expect(await listMatterQueue(leo)).toHaveLength(1);
  });
});
