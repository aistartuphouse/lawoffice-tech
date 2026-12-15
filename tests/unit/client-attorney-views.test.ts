import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUserAccount } from "@/lib/auth/auth";
import {
  addAuditEvent,
  createMatter,
  getMatterWorkspaceForUser,
  grantMatterAccess,
  insertDeadline,
  replaceMatterAnalysis,
  resetDbConnectionForTests,
  upsertDraft,
} from "@/lib/domain/db";
import type {
  ExtractedFact,
  LegalDraft,
  Matter,
  MatterDeadline,
  UserAccount,
} from "@/lib/domain/types";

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

import { POST as clientRolePost } from "@/app/api/matters/[id]/client-role/route";
import { POST as opposingPartyPost } from "@/app/api/matters/[id]/opposing-party/route";
import { POST as draftsPost } from "@/app/api/matters/[id]/drafts/route";
import {
  PATCH as draftPatch,
  DELETE as draftDelete,
} from "@/app/api/matters/[id]/drafts/[draftId]/route";
import { POST as deadlinesPost } from "@/app/api/matters/[id]/deadlines/route";
import {
  PATCH as deadlinePatch,
  DELETE as deadlineDelete,
} from "@/app/api/matters/[id]/deadlines/[deadlineId]/route";
import {
  GET as matterAccessGet,
  POST as matterAccessPost,
  DELETE as matterAccessDelete,
} from "@/app/api/matters/[id]/access/route";

function makeMatter(id: string, ownerUserId: string): Matter {
  const now = new Date().toISOString();
  return {
    id,
    title: "Cascadia v. Redwood",
    clientName: "Dana Lin",
    clientEmail: "client@example.com",
    opposingParty: "Redwood Group",
    opposingAliases: [],
    jurisdiction: "Washington",
    disputeType: "Contract Dispute",
    clientSummary: "Breach of MSA.",
    stage: "attorney_review",
    urgency: "normal",
    conflictStatus: "clear",
    engagementAcknowledged: true,
    extractionProvider: "deterministic",
    legalPlan: {
      executiveThesis: "Attorney-only confidential thesis.",
      winningLeverage: ["Cure notice defect"],
      keyVulnerabilities: ["Cap clause"],
      steps: [],
    },
    ownerUserId,
    isSample: false,
    createdAt: now,
    updatedAt: now,
  };
}

describe("Attorney View & Client View Permissions, Redaction & Sharing", () => {
  let tmpDir: string;
  let attorney: UserAccount;
  let client: UserAccount;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-views-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "views-test.db");
    await resetDbConnectionForTests();

    attorney = await createUserAccount({
      email: "counsel@firm.example",
      fullName: "Amanda Todd",
      password: "Password123!",
      role: "attorney",
    });
    client = await createUserAccount({
      email: "client@example.com",
      fullName: "Dana Lin",
      password: "Password123!",
      role: "client",
    });
    mockCurrentUser = null;
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("redacts legalPlan, attorney_only drafts, rejected facts, internal notes, and internal audit events for clients", async () => {
    const matter = await createMatter(makeMatter("m-redact-1", attorney.id));
    await grantMatterAccess(matter.id, client.id, "viewer");

    const now = new Date().toISOString();
    const facts: ExtractedFact[] = [
      {
        id: "f-approved",
        matterId: matter.id,
        category: "contract_term",
        title: "Payment term",
        summary: "Net 30",
        sourceType: "primary_document",
        verificationStatus: "attorney_approved",
        attorneyNote: "Internal counsel strategy note — do not expose.",
        createdAt: now,
      },
      {
        id: "f-rejected",
        matterId: matter.id,
        category: "event",
        title: "Rejected rumor",
        summary: "Struck by attorney",
        sourceType: "ai_inference",
        verificationStatus: "attorney_rejected",
        createdAt: now,
      },
    ];
    await replaceMatterAnalysis(matter.id, facts, [], [], []);

    const privateDraft: LegalDraft = {
      id: "d-priv",
      matterId: matter.id,
      taskType: "objective_memorandum",
      title: "Private Memo",
      formatStyle: "memo_header",
      metadata: {},
      sections: [{ id: "s1", heading: "I", body: "Internal" }],
      citations: [],
      providerUsed: "deterministic",
      status: "draft",
      createdByUserId: attorney.id,
      visibility: "attorney_only",
      createdAt: now,
      updatedAt: now,
    };
    const sharedDraft: LegalDraft = {
      ...privateDraft,
      id: "d-shared",
      taskType: "persuasive_demand_letter",
      title: "Shared Demand",
      formatStyle: "letterhead",
      visibility: "shared",
    };
    await upsertDraft(privateDraft);
    await upsertDraft(sharedDraft);
    await addAuditEvent(matter.id, "attorney", "FACT_ATTORNEY_REJECTED", "Rejected internal item");
    await addAuditEvent(matter.id, "client", "FILES_UPLOADED", "Uploaded contract");

    const clientWs = (await getMatterWorkspaceForUser(matter.id, client))!;
    expect(clientWs.matter.legalPlan).toBeUndefined();
    expect(clientWs.facts.map((f) => f.id)).toEqual(["f-approved"]);
    expect(clientWs.facts[0].attorneyNote).toBeUndefined();
    expect(clientWs.drafts?.map((d) => d.id)).toEqual(["d-shared"]);
    expect(clientWs.auditEvents.some((e) => e.action === "FACT_ATTORNEY_REJECTED")).toBe(false);
    expect(clientWs.auditEvents.some((e) => e.action === "FILES_UPLOADED")).toBe(true);

    const attorneyWs = (await getMatterWorkspaceForUser(matter.id, attorney))!;
    expect(attorneyWs.matter.legalPlan).toBeDefined();
    expect(attorneyWs.facts).toHaveLength(2);
    expect(attorneyWs.facts[0].attorneyNote).toContain("Internal counsel strategy note");
    expect(attorneyWs.drafts).toHaveLength(2);
  });

  it("enforces read-only client-role and opposing-party for clients", async () => {
    const matter = await createMatter(makeMatter("m-ro-1", client.id));
    mockCurrentUser = client;

    const r1 = await clientRolePost(
      new Request(`https://app.example.com/api/matters/${matter.id}/client-role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "plaintiff" }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(r1.status).toBe(403);

    const r2 = await opposingPartyPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/opposing-party`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opposingParty: "New Corp" }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(r2.status).toBe(403);
  });

  it("allows client self-help drafting while blocking attorney-only templates and attorney draft mutations", async () => {
    const matter = await createMatter(makeMatter("m-draft-1", attorney.id));
    await grantMatterAccess(matter.id, client.id, "viewer");
    const now = new Date().toISOString();

    await upsertDraft({
      id: "att-shared",
      matterId: matter.id,
      taskType: "persuasive_demand_letter",
      title: "Attorney Shared Demand",
      formatStyle: "letterhead",
      metadata: {},
      sections: [{ id: "s1", heading: "I", body: "Counsel text" }],
      citations: [],
      providerUsed: "deterministic",
      status: "draft",
      createdByUserId: attorney.id,
      visibility: "shared",
      createdAt: now,
      updatedAt: now,
    });

    mockCurrentUser = client;
    // Blocked from generating attorney-only work product
    const blockedRes = await draftsPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskType: "objective_memorandum" }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(blockedRes.status).toBe(403);

    // Allowed to generate self-help document
    const selfHelpRes = await draftsPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskType: "persuasive_demand_letter" }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(selfHelpRes.status).toBe(201);
    const createdId = (await selfHelpRes.json()).draft.id as string;

    // Can edit own self-help draft
    const editOwnRes = await draftPatch(
      new Request(`https://app.example.com/api/matters/${matter.id}/drafts/${createdId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Updated Self-Help Letter" }),
      }),
      { params: Promise.resolve({ id: matter.id, draftId: createdId }) }
    );
    expect(editOwnRes.status).toBe(200);

    // Cannot edit or delete attorney-created shared draft
    const editAttRes = await draftPatch(
      new Request(`https://app.example.com/api/matters/${matter.id}/drafts/att-shared`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Tampered" }),
      }),
      { params: Promise.resolve({ id: matter.id, draftId: "att-shared" }) }
    );
    expect(editAttRes.status).toBe(403);

    const delAttRes = await draftDelete(
      new Request(`https://app.example.com/api/matters/${matter.id}/drafts/att-shared`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: matter.id, draftId: "att-shared" }) }
    );
    expect(delAttRes.status).toBe(403);
  });

  it("supports client personal deadlines, client suggestions, and attorney approval", async () => {
    const matter = await createMatter(makeMatter("m-dl-1", attorney.id));
    await grantMatterAccess(matter.id, client.id, "viewer");

    const officialDl: MatterDeadline = {
      id: "dl-official",
      matterId: matter.id,
      title: "Filing Cutoff",
      dueDate: "2026-08-01",
      kind: "filing",
      priority: "critical",
      completed: false,
      source: "user",
      entryType: "official",
      createdByUserId: attorney.id,
      createdAt: new Date().toISOString(),
    };
    await insertDeadline(officialDl);

    mockCurrentUser = client;
    // Client cannot create official deadline
    const badOfficial = await deadlinesPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/deadlines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Fake official",
          dueDate: "2026-08-10",
          entryType: "official",
        }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(badOfficial.status).toBe(403);

    // Client cannot edit or delete attorney official deadline
    const badPatch = await deadlinePatch(
      new Request(`https://app.example.com/api/matters/${matter.id}/deadlines/dl-official`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: true }),
      }),
      { params: Promise.resolve({ id: matter.id, deadlineId: "dl-official" }) }
    );
    expect(badPatch.status).toBe(403);

    const badDelete = await deadlineDelete(
      new Request(`https://app.example.com/api/matters/${matter.id}/deadlines/dl-official`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: matter.id, deadlineId: "dl-official" }) }
    );
    expect(badDelete.status).toBe(403);

    // Client creates & marks personal deadline
    const personalRes = await deadlinesPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/deadlines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Gather bank statements",
          dueDate: "2026-07-15",
          entryType: "client_personal",
        }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(personalRes.status).toBe(201);
    const personalId = (await personalRes.json()).deadline.id as string;

    const completePersonal = await deadlinePatch(
      new Request(`https://app.example.com/api/matters/${matter.id}/deadlines/${personalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: true }),
      }),
      { params: Promise.resolve({ id: matter.id, deadlineId: personalId }) }
    );
    expect(completePersonal.status).toBe(200);

    // Client submits suggestion for attorney
    const suggestRes = await deadlinesPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/deadlines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Proposed Mediation Date",
          dueDate: "2026-09-01",
          entryType: "client_suggestion",
        }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(suggestRes.status).toBe(201);
    const suggestJson = await suggestRes.json();
    expect(suggestJson.deadline.suggestionStatus).toBe("pending_review");

    // Attorney approves suggestion -> becomes official on case calendar
    mockCurrentUser = attorney;
    const approveRes = await deadlinePatch(
      new Request(
        `https://app.example.com/api/matters/${matter.id}/deadlines/${suggestJson.deadline.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ suggestionDecision: "approve" }),
        }
      ),
      { params: Promise.resolve({ id: matter.id, deadlineId: suggestJson.deadline.id }) }
    );
    expect(approveRes.status).toBe(200);
    const approveJson = await approveRes.json();
    expect(approveJson.deadline.entryType).toBe("official");
    expect(approveJson.deadline.suggestionStatus).toBe("approved");
  });

  it("lets matter-owning attorneys share and revoke client access while blocking clients from sharing", async () => {
    const matter = await createMatter(makeMatter("m-share-1", attorney.id));

    mockCurrentUser = attorney;
    const grantRes = await matterAccessPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: client.email, accessRole: "viewer" }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(grantRes.status).toBe(200);
    const grantBody = await grantRes.json();
    expect(grantBody.members.some((m: { email: string }) => m.email === client.email)).toBe(true);

    // Client cannot access sharing controls
    mockCurrentUser = client;
    const clientGetRes = await matterAccessGet(
      new Request(`https://app.example.com/api/matters/${matter.id}/access`),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(clientGetRes.status).toBe(403);

    // Attorney revokes client access
    mockCurrentUser = attorney;
    const revokeRes = await matterAccessDelete(
      new Request(`https://app.example.com/api/matters/${matter.id}/access`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: client.id }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(revokeRes.status).toBe(200);
    const revokeBody = await revokeRes.json();
    expect(revokeBody.members.some((m: { email: string }) => m.email === client.email)).toBe(false);
  });
});
