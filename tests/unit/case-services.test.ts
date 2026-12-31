import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { polishText } from "@/lib/ai/style";
import { buildGuidance, listQuestions } from "@/lib/assistant/guidance";
import { createUserAccount, getUserById, updateUserProfileAndSettings } from "@/lib/auth/auth";
import { setSuperAdmin } from "@/lib/auth/super-admin";
import { billingStatus, encodeForm, planOf, verifyWebhook } from "@/lib/billing/stripe";
import { PLANS } from "@/lib/billing/plans";
import { buildTimeline, explainStrength } from "@/lib/client/case-story";
import { getSubscription, listServiceRequests } from "@/lib/domain/account-services";
import { insertCaseMessage, listInbox, listWorkItems, openWorkItem } from "@/lib/domain/case-activity";
import {
  createMatter,
  getDb,
  getMatter,
  getMatterWorkspaceForUser,
  grantMatterAccess,
  insertDeadline,
  listMatterAccessUsers,
  resetDbConnectionForTests,
  setClientRoleAssessment,
} from "@/lib/domain/db";
import { listShareNews } from "@/lib/domain/share-requests";
import type { Matter, MatterWorkspace, ShareRequest, UserAccount } from "@/lib/domain/types";
import { buildSummaryPdf } from "@/lib/export/summary-pdf";
import { REMINDER_SUBJECT, reminderText, runReminders } from "@/lib/notify/reminders";

let me: UserAccount | null = null;
vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => me,
}));

import { PATCH as superAccount } from "@/app/api/admin/super/account/route";
import { POST as viewAs } from "@/app/api/admin/super/view-as/route";
import { POST as checkout } from "@/app/api/billing/checkout/route";
import { POST as webhook } from "@/app/api/billing/webhook/route";
import { PATCH as steveState, POST as steveAnswer } from "@/app/api/matters/[id]/assistant/route";
import { POST as createDraft } from "@/app/api/matters/[id]/drafts/route";
import { PATCH as patchDraft } from "@/app/api/matters/[id]/drafts/[draftId]/route";
import { POST as reviewDraft } from "@/app/api/matters/[id]/drafts/[draftId]/review/route";
import { GET as accessList } from "@/app/api/matters/[id]/access/route";
import { GET as shareList, PATCH as shareDecide, POST as shareAsk } from "@/app/api/matters/[id]/share-requests/route";
import { PATCH as patchWork } from "@/app/api/matters/[id]/work-items/[itemId]/route";

const PASSWORD = "Str0ngPass123!";
const ENV = [
  "JA_DB_PATH", "DATA_DIR", "AI_PROVIDER", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET",
  "STRIPE_ALLOW_LIVE", "REMINDERS_ENABLED", "RESEND_API_KEY", "REMINDER_FROM_EMAIL",
];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
let dir: string;
let client: UserAccount;
let attorney: UserAccount;
let admin: UserAccount;
let matter: Matter;

const send = (method: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://app.example.com/api", {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const on = <T extends object>(extra: T) => ({ params: Promise.resolve({ id: matter.id, ...extra }) });
const account = (email: string, role: UserAccount["role"], fullName: string) =>
  createUserAccount({ email, role, fullName, password: PASSWORD });
const workspaceFor = async (user: UserAccount) =>
  (await getMatterWorkspaceForUser(matter.id, user)) as MatterWorkspace;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "case-services-"));
  for (const k of ENV) delete process.env[k];
  process.env.JA_DB_PATH = path.join(dir, "test.db");
  process.env.DATA_DIR = dir;
  process.env.AI_PROVIDER = "deterministic";
  await resetDbConnectionForTests();
  client = await account("dana@example.com", "client", "Dana Lin");
  attorney = await account("amanda@example.com", "attorney", "Amanda Todd");
  admin = await account("admin@example.com", "admin", "Ada Admin");
  const now = new Date().toISOString();
  matter = await createMatter({
    id: "m-1",
    title: "Lin v. Redwood Group",
    titleSource: "auto",
    clientName: "Dana Lin",
    clientEmail: client.email,
    opposingParty: "Redwood Group",
    opposingAliases: [],
    jurisdiction: "California",
    disputeType: "Contract Dispute",
    clientSummary: "Redwood did not pay two invoices after accepting the work in writing last year.",
    stage: "attorney_review",
    urgency: "normal",
    conflictStatus: "clear",
    engagementAcknowledged: true,
    extractionProvider: "deterministic",
    ownerUserId: attorney.id,
    isSample: false,
    createdAt: now,
    updatedAt: now,
  });
  await grantMatterAccess(matter.id, client.id, "viewer");
});

afterEach(async () => {
  vi.unstubAllGlobals();
  me = null;
  await resetDbConnectionForTests();
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("sharing a case with an attorney", () => {
  const ask = async (email: string, note = "") => shareAsk(send("POST", { email, note }), on({}));
  const decide = async (requestId: string, decision: string) =>
    shareDecide(send("PATCH", { requestId, decision }), on({}));
  const requests = async () =>
    ((await (await shareList(send("GET", undefined), on({}))).json()) as {
      requests: Array<ShareRequest & { attorneyName?: string; ended?: boolean }>;
    }).requests;
  const as = async <T>(user: UserAccount, run: () => Promise<T>) => {
    me = user;
    return run();
  };

  it("lets the attorney in only after the legal team approves", async () => {
    const lee = await account("lee@example.com", "attorney", "Lee Park");
    expect((await as(client, () => ask(" LEE@example.com ", "Second opinion"))).status).toBe(201);
    expect((await ask("lee@example.com")).status).toBe(409);
    expect((await as(lee, async () => accessList(send("GET", undefined), on({})))).status).toBe(403);

    // Neither the client nor the attorney who was asked for can approve it.
    const [asked] = await as(client, requests);
    expect(asked).toMatchObject({ attorneyEmail: "lee@example.com", status: "pending" });
    expect((await decide(asked.id, "approved")).status).toBe(403);
    expect((await as(lee, () => decide(asked.id, "approved"))).status).toBe(403);

    // Everyone who may decide is told. The client hears once there is an answer.
    for (const user of [attorney, admin]) {
      expect((await listShareNews(user)).map((r) => r.id)).toEqual([asked.id]);
    }
    expect(await listShareNews(client)).toEqual([]);
    expect(await as(attorney, requests)).toMatchObject([{ attorneyName: "Lee Park", note: "Second opinion" }]);

    expect((await decide(asked.id, "approved")).status).toBe(200);
    expect((await decide(asked.id, "declined")).status).toBe(409);
    expect((await as(lee, async () => accessList(send("GET", undefined), on({})))).status).toBe(200);
    expect(await listShareNews(admin)).toEqual([]);
    expect(await listShareNews(client)).toMatchObject([{ status: "approved" }]);
    expect(await as(client, requests)).toMatchObject([{ status: "approved", ended: false }]);
  });

  it("gives no access when declined, taken back, or without an attorney account", async () => {
    const other = await account("sam@example.com", "client", "Sam Client");
    for (const email of ["not-an-email", client.email, attorney.email]) {
      expect((await as(client, () => ask(email))).status).toBeGreaterThanOrEqual(400);
    }
    expect((await as(attorney, () => ask("x@example.com"))).status).toBe(403);
    expect((await as(other, () => ask("x@example.com"))).status).toBe(403);

    // The client is not told whether an address has an account, or what kind.
    await as(client, () => ask(other.email));
    await ask("nobody@example.com");
    expect((await requests()).some((r) => "attorneyName" in r)).toBe(false);
    const [nobody, sam] = await as(admin, requests);
    for (const r of [nobody, sam]) expect((await decide(r.id, "approved")).status).toBe(409);
    expect((await decide(sam.id, "declined")).status).toBe(200);
    expect((await as(client, () => decide(nobody.id, "cancelled"))).status).toBe(200);
    expect((await requests()).map((r) => r.status)).toEqual(["cancelled", "declined"]);
    expect((await listMatterAccessUsers(matter.id)).map((m) => m.email).sort()).toEqual([attorney.email, client.email]);
  });
});

describe("Steve", () => {
  it("asks one question at a time, keeps the exact answer as unverified, and tells the legal team", async () => {
    const before = await workspaceFor(client);
    const first = buildGuidance(before, { role: "client", state: {} }).question!;
    expect(first.why).not.toBe("");

    me = client;
    const answer = "  I want the $38,000 \u2014 nothing more.  ";
    const res = await steveAnswer(send("POST", { key: first.key, response: answer }), on({}));
    expect(res.status).toBeLessThan(300);

    const after = await workspaceFor(client);
    expect(after.clientStatements).toHaveLength(1);
    expect(after.clientStatements![0]).toMatchObject({ response: answer.trim(), status: "unverified" });
    expect(listQuestions(after).some((q) => q.key === first.key)).toBe(false);
    expect((await listWorkItems(matter.id)).map((w) => w.kind)).toContain("review_client_responses");

    // The same question can't be answered twice, and nobody can answer for the client.
    expect((await steveAnswer(send("POST", { key: first.key, response: "x" }), on({}))).status).toBe(409);
    me = attorney;
    expect((await steveAnswer(send("POST", { key: "witnesses", response: "x" }), on({}))).status).toBe(403);
  });

  it("raises a near deadline as urgent once, and again only when the situation changes", async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    await insertDeadline({
      id: "d-1",
      matterId: matter.id,
      title: "Answer the complaint",
      dueDate: day(10),
      kind: "custom",
      priority: "high",
      completed: false,
      source: "user",
      entryType: "official",
      createdAt: new Date().toISOString(),
    });
    const ws = await workspaceFor(client);
    const look = (state: object, now = new Date()) =>
      buildGuidance(ws, { role: "client", state, now }).notices.find((n) => n.key === "deadline:d-1");
    const early = look({})!;
    expect(early.level).toBe("important");

    me = client;
    const res = await steveState(send("PATCH", { acknowledge: [early] }), on({}));
    const { guidance } = (await res.json()) as { guidance: ReturnType<typeof buildGuidance> };
    expect(guidance.notices.some((n) => n.key === "deadline:d-1")).toBe(false);

    const later = look({ acknowledged: { [early.key]: early.signature } }, new Date(Date.now() + 8 * 86_400_000));
    expect(later?.level).toBe("urgent");
  });

  it("remembers what was read without dropping it, and always has something to offer", async () => {
    me = client;
    await openWorkItem({
      matterId: matter.id, kind: "questionnaire", title: "Tell us about the delivery", detail: "", status: "awaiting_client",
    });
    const before = buildGuidance(await workspaceFor(client), { role: "client", state: {} });
    const notice = before.notices.find((n) => n.key.startsWith("work:"))!;
    expect(notice).toMatchObject({ read: false, unanswered: true });
    const res = await steveState(send("PATCH", { read: [notice] }), on({}));
    const { guidance } = (await res.json()) as { guidance: ReturnType<typeof buildGuidance> };
    // Reading a request is not answering it.
    expect(guidance.notices.find((n) => n.key === notice.key)).toMatchObject({ read: false, unanswered: true });
    // It counts as new again when the situation changes.
    const changed = buildGuidance(await workspaceFor(client), {
      role: "client",
      state: { read: { [notice.key]: "earlier" } },
    });
    expect(changed.notices.find((n) => n.key === notice.key)?.read).toBe(false);
    for (const user of [client, attorney]) {
      const quiet = buildGuidance(await workspaceFor(user), { role: user.role, state: {} });
      expect(quiet.suggestions.length).toBeGreaterThan(0);
    }
  });

  it("only interrupts for to-dos, not for questions or files nobody is waiting for", async () => {
    const pressing = async () => {
      const { notices } = buildGuidance(await workspaceFor(client), { role: "client", state: {} });
      return { all: notices.map((n) => n.key), pressing: notices.filter((n) => !n.optional).map((n) => n.key) };
    };
    // His own interview question is there to answer, but it is not a to-do.
    expect(await pressing()).toEqual({ all: ["question:what-happened"], pressing: [] });

    await openWorkItem({
      matterId: matter.id, kind: "questionnaire", title: "Tell us about the delivery", detail: "", status: "awaiting_client",
    });
    const asked = await pressing();
    expect(asked.pressing).toHaveLength(1);
    expect(asked.pressing[0]).toMatch(/^work:/);

    // A question raised about the case itself is waiting for an answer.
    const ws = await workspaceFor(client);
    const { notices } = buildGuidance(
      { ...ws, questions: [{ id: "q-1", status: "pending", question: "When did it arrive?", reason: "" }] as typeof ws.questions },
      { role: "client", state: {} }
    );
    expect(notices.find((n) => n.key.includes("q-1"))?.optional).toBe(false);
  });

  it("leads with the most urgent to-do, and keeps bringing it up until it is done", async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const add = (id: string, title: string, days: number) =>
      insertDeadline({
        id, matterId: matter.id, title, dueDate: day(days), kind: "custom", priority: "high",
        completed: false, source: "user", entryType: "official", createdAt: new Date().toISOString(),
      });
    await add("d-far", "Mediation", 60);
    await add("d-near", "Send the list", 9);
    await add("d-late", "Reply to the notice", -2);
    await openWorkItem({
      matterId: matter.id, kind: "questionnaire", title: "Tell us about the delivery", detail: "", status: "awaiting_client",
    });
    const look = async (state: object) => buildGuidance(await workspaceFor(client), { role: "client", state });
    const { todos } = await look({});
    expect(todos.slice(0, 2).map((n) => n.key)).toEqual(["deadline:d-late", "deadline:d-near"]);
    expect(todos[2].key).toMatch(/^work:/);
    // Later dates and undated steps come last, once each.
    expect(todos.slice(3).every((n) => n.optional)).toBe(true);
    expect(todos.filter((n) => n.text.startsWith("Mediation"))).toHaveLength(1);
    expect(new Set(todos.map((n) => n.text)).size).toBe(todos.length);

    // What has to be done comes before a new message, even when it isn't marked important.
    const counsel = buildGuidance(
      { ...(await workspaceFor(attorney)), deadlines: [], workItems: [{ id: "w-1", kind: "review_client_responses", title: "Review the answers", detail: "", status: "awaiting_attorney" }] as never },
      { role: "attorney", state: { read: { "work:w-1": "awaiting_attorney||Awaiting Attorney" } }, unreadMessages: 2 }
    );
    expect(counsel.todos.slice(0, 2).map((n) => [n.key, n.read])).toEqual([["work:w-1", true], ["messages", false]]);

    // Closing a prompt takes it off the badge, not off the list.
    const closed = await look({ acknowledged: { [todos[0].key]: todos[0].signature } });
    expect(closed.notices.some((n) => n.key === todos[0].key)).toBe(false);
    expect(closed.todos[0].key).toBe(todos[0].key);

    // A question that was skipped or paused isn't prompted again, but it still counts.
    const asked = todos[2].key;
    for (const state of [{ skipped: [asked] }, { paused: true }]) {
      const later = await look(state);
      expect(later.todos.some((n) => n.key === asked)).toBe(false);
      expect(later.notices.some((n) => n.key === asked && n.unanswered)).toBe(true);
    }
  });

  it("pauses and resumes without losing its place", async () => {
    me = client;
    const set = async (body: object) =>
      ((await (await steveState(send("PATCH", body), on({}))).json()) as { guidance: ReturnType<typeof buildGuidance> }).guidance;
    const paused = await set({ paused: true });
    expect(paused.question).toBeNull();
    expect(paused.remaining).toBeGreaterThan(0);
    expect((await set({ paused: false })).question).not.toBeNull();
  });
});

describe("requests and reviews", () => {
  it("lets a client hand a request back, and only counsel complete it", async () => {
    const item = await openWorkItem({
      matterId: matter.id, kind: "questionnaire", title: "Tell us about the delivery", detail: "", status: "awaiting_client",
    });
    me = client;
    expect((await patchWork(send("PATCH", { status: "completed" }), on({ itemId: item.id }))).status).toBe(403);
    expect((await patchWork(send("PATCH", { status: "awaiting_attorney" }), on({ itemId: item.id }))).status).toBe(200);
    me = attorney;
    expect((await patchWork(send("PATCH", { status: "completed" }), on({ itemId: item.id }))).status).toBe(200);
  });

  it("shows a letter to the client only after an attorney approves it, and withdraws approval when it changes", async () => {
    me = attorney;
    const made = await createDraft(
      send("POST", { taskType: "persuasive_demand_letter", visibility: "shared" }),
      on({})
    );
    expect(made.status).toBe(201);
    const { draft } = (await made.json()) as { draft: { id: string } };
    const seen = async () => ((await workspaceFor(client)).drafts ?? []).length;
    expect(await seen()).toBe(0);

    // The review can't be ticked off without approving the letter itself.
    const review = (await listWorkItems(matter.id)).find((w) => w.refId === draft.id)!;
    expect((await patchWork(send("PATCH", { status: "completed" }), on({ itemId: review.id }))).status).toBe(409);
    const { sections, citations } = (await workspaceFor(attorney)).drafts!.find((d) => d.id === draft.id)!;
    const step = (version: number, body: object) =>
      reviewDraft(send("POST", { version, checkedSources: citations.map((_, i) => i + 1), confirmed: { files: true, citations: true, law: true, claims: true }, note: "Checked against the paper file.", ...body }), on({ draftId: draft.id }));
    // Close the gaps the generator marked, then have someone else verify it.
    await patchDraft(send("PATCH", { sections: sections.map((s) => ({ ...s, body: s.body.replace(/\[[a-z ]+ to be verified\]/g, "as agreed") })) }), on({ draftId: draft.id }));
    const { version = 1 } = (await workspaceFor(attorney)).drafts!.find((d) => d.id === draft.id)!;
    expect((await step(version, { step: "approve" })).status).toBe(409);
    me = await account("sam@example.com", "staff", "Sam Paralegal");
    await grantMatterAccess(matter.id, me.id, "staff");
    expect((await step(version, { step: "verify" })).status).toBe(200);
    me = admin;
    expect((await step(version, { step: "approve" })).status).toBe(403);
    me = attorney;
    expect((await step(version, { step: "approve" })).status).toBe(200);
    expect(await seen()).toBe(1);
    expect((await listWorkItems(matter.id)).find((w) => w.id === review.id)?.status).toBe("completed");

    await patchDraft(send("PATCH", { title: "A different letter" }), on({ draftId: draft.id }));
    expect(await seen()).toBe(0);
  });

  it("keeps the attorney memo private whatever is asked, and rewrites one section at a time", async () => {
    me = attorney;
    const made = await createDraft(send("POST", { taskType: "attorney_case_memo", visibility: "shared" }), on({}));
    const { draft } = (await made.json()) as {
      draft: { id: string; visibility: string; sections: Array<{ id: string; heading: string; body: string }> };
    };
    expect(draft.visibility).toBe("attorney_only");
    expect(draft.sections).toHaveLength(3);
    const [facts, analysis, end] = draft.sections;
    await patchDraft(
      send("PATCH", { sections: [facts, { ...analysis, body: "Replace me." }, { ...end, body: "Keep me." }] }),
      on({ draftId: draft.id })
    );
    const res = await patchDraft(send("PATCH", { regenerateSectionId: analysis.id }), on({ draftId: draft.id }));
    const next = ((await res.json()) as { draft: typeof draft & { citations: unknown[] } }).draft;
    expect(next.sections[1].body).not.toBe("Replace me.");
    expect(next.sections[2].body).toBe("Keep me.");
    const used = next.sections.flatMap((s) => [...s.body.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
    expect(Math.max(0, ...used)).toBeLessThanOrEqual(next.citations.length);
  });
});

describe("super administrators", () => {
  it("are never created automatically and can't be reached without the level", async () => {
    expect((await getUserById(admin.id))?.isSuperAdmin).toBeFalsy();
    me = admin;
    const body = { userId: admin.id, isSuperAdmin: true, password: PASSWORD, reason: "I would like it" };
    expect((await superAccount(send("PATCH", body))).status).toBe(403);
    // Nor through the ordinary account form.
    await updateUserProfileAndSettings(admin.id, { isSuperAdmin: true } as never);
    expect((await getUserById(admin.id))?.isSuperAdmin).toBeFalsy();
    // The level only ever applies to administrators.
    await setSuperAdmin(client.id, true);
    expect((await getUserById(client.id))?.isSuperAdmin).toBeFalsy();
  });

  it("have to confirm, leave a permanent record, and can't remove the last one", async () => {
    await setSuperAdmin(admin.id, true);
    me = await getUserById(admin.id);
    const change = (body: object) => superAccount(send("PATCH", { userId: client.id, phone: "555-0100", ...body }));
    expect((await change({ password: PASSWORD, reason: "" })).status).toBe(400);
    expect((await change({ password: "wrong", reason: "Client asked by phone" })).status).toBe(403);
    expect((await change({ password: PASSWORD, reason: "Client asked by phone" })).status).toBe(200);

    const db = await getDb();
    const log = await db.get("SELECT * FROM security_audit_logs WHERE event_type = 'SUPER_ADMIN_ACCOUNT_EDITED'");
    expect(log).toMatchObject({ user_id: admin.id, target_user_id: client.id, result: "success" });
    expect(JSON.parse(String(log?.new_value))).toEqual({ phone: "555-0100" });
    await expect(db.run("UPDATE security_audit_logs SET detail = 'x'")).rejects.toThrow(/append-only/);
    await expect(db.run("DELETE FROM security_audit_logs")).rejects.toThrow(/append-only/);

    const last = await superAccount(
      send("PATCH", { userId: admin.id, isSuperAdmin: false, password: PASSWORD, reason: "Stepping down" })
    );
    expect(last.status).toBe(409);
  });

  it("see a case as the client does, as themselves", async () => {
    await setSuperAdmin(admin.id, true);
    me = await getUserById(admin.id);
    const res = await viewAs(send("POST", { userId: client.id, matterId: matter.id, reason: "Helping with a support call" }));
    const data = (await res.json()) as { viewingAs: { id: string }; workspace: MatterWorkspace };
    expect(data.viewingAs.id).toBe(client.id);
    expect(data.workspace.matter.legalPlan).toBeUndefined();
    const log = await (await getDb()).get("SELECT user_id FROM security_audit_logs WHERE event_type = 'SUPER_ADMIN_VIEWED_AS'");
    expect(log?.user_id).toBe(admin.id);
  });
});

describe("billing", () => {
  const sign = (payload: string, secret: string, at = Math.floor(Date.now() / 1000)) =>
    `t=${at},v1=${crypto.createHmac("sha256", secret).update(`${at}.${payload}`).digest("hex")}`;

  it("has the three published monthly prices", () => {
    expect(PLANS.map((p) => p.priceCents)).toEqual([29_500, 39_500, 49_500]);
  });

  it("refuses live keys unless they are switched on", () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_example";
    expect(billingStatus()).toEqual({ ready: false, reason: "live_blocked" });
    process.env.STRIPE_SECRET_KEY = "sk_test_example";
    expect(billingStatus().ready).toBe(true);
  });

  it("encodes nested values the way Stripe reads them", () => {
    expect(encodeForm({ a: { b: 1 }, c: [{ d: "x" }], e: undefined })).toEqual([["a[b]", "1"], ["c[0][d]", "x"]]);
  });

  it("accepts only signed, recent, unaltered webhooks", () => {
    expect(verifyWebhook("{}", sign("{}", "s"), "s")).toBe(true);
    expect(verifyWebhook("{ }", sign("{}", "s"), "s")).toBe(false);
    expect(verifyWebhook("{}", sign("{}", "other"), "s")).toBe(false);
    expect(verifyWebhook("{}", sign("{}", "s", 1_000), "s")).toBe(false);
    expect(verifyWebhook("{}", null, "s")).toBe(false);
  });

  it("records a request without charging when payment isn't set up, and needs a clear yes", async () => {
    me = client;
    const ask = (body: object) => checkout(send("POST", { planId: "guided", ...body }));
    expect((await ask({})).status).toBe(400);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect((await ask({ confirmed: true })).status).toBe(202);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await listServiceRequests(client.id)).toHaveLength(1);
    me = attorney;
    expect((await ask({ confirmed: true })).status).toBe(403);
  });

  it("follows subscription changes in order", async () => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const event = (id: string, created: number, status: string, amount: number) => {
      const payload = JSON.stringify({
        id, created, type: "customer.subscription.updated",
        data: {
          object: {
            id: "sub_1", customer: "cus_1", status, metadata: { user_id: client.id, plan_id: "guided" },
            items: { data: [{ price: { unit_amount: amount }, current_period_end: 1_800_000_000 }] },
          },
        },
      });
      return webhook(send("POST", payload, { "stripe-signature": sign(payload, "whsec_test") }));
    };
    expect((await event("e1", 100, "active", 29_500)).status).toBe(200);
    expect((await event("e2", 300, "active", 39_500)).status).toBe(200);
    // An older event that arrives late changes nothing.
    await event("e3", 200, "canceled", 29_500);
    expect(await getSubscription(client.id)).toMatchObject({ planId: "attorney_assistance", status: "active" });
    expect(planOf({ id: "s", customer: "c", status: "active", metadata: { plan_id: "premier" } })).toBe("premier");
  });
});

describe("reminder emails", () => {
  it("say nothing about the case", () => {
    expect(REMINDER_SUBJECT).toBe("Steve has a question about your case.");
    expect(reminderText("https://app.example.com")).not.toMatch(/Redwood|Lin|invoice/);
  });

  it("go only to people who opted in, once per situation, and only when switched on", async () => {
    await openWorkItem({ matterId: matter.id, kind: "questionnaire", title: "Tell us more", detail: "", status: "awaiting_client" });
    const fetchSpy = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchSpy);
    expect(await runReminders("https://x.example", true)).toMatchObject({ due: 0 });
    await updateUserProfileAndSettings(client.id, { preferences: { steveEmailReminders: true } });
    expect(await runReminders("https://x.example", true)).toMatchObject({ due: 1, sent: 0, dryRun: true });
    expect(fetchSpy).not.toHaveBeenCalled();

    process.env.REMINDERS_ENABLED = "true";
    process.env.RESEND_API_KEY = "re_test";
    process.env.REMINDER_FROM_EMAIL = "Steve <steve@example.com>";
    expect(await runReminders("https://x.example", true)).toMatchObject({ sent: 1 });
    expect(await runReminders("https://x.example", true)).toMatchObject({ sent: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("what the case page shows", () => {
  it("polishes our writing and leaves quotations alone", () => {
    expect(polishText('The deal \u2014 signed in May \u2014 says "pay \u2014 or else".')).toBe(
      'The deal, signed in May, says "pay \u2014 or else".'
    );
    expect(polishText("Please note that the invoice is late.")).toBe("The invoice is late.");
  });

  it("never shows a strength score without an assessment, and explains the one it shows", async () => {
    const ws = await workspaceFor(client);
    expect(explainStrength({ ...ws, elements: [] })).toBeNull();
    const element = (status: "supported" | "missing_evidence", label: string) => ({
      id: label, matterId: matter.id, elementKey: "formation" as const, label, status,
      summary: "", supportingFactIds: [], missingDetails: status === "supported" ? [] : ["bank records"],
    });
    const s = explainStrength({ ...ws, elements: [element("supported", "1. Agreement"), element("missing_evidence", "2. Amount owed")] });
    expect(s).toMatchObject({ supported: 1, total: 2, backed: ["Agreement"] });
    expect(s?.needs).toHaveLength(1);
  });

  it("puts events and tasks on one timeline, oldest first", async () => {
    await openWorkItem({ matterId: matter.id, kind: "signature", title: "Sign the letter", detail: "", status: "awaiting_client", dueDate: "2027-03-01" });
    const ws = await workspaceFor(client);
    const fact = {
      id: "f", matterId: matter.id, category: "event" as const, title: "Work accepted", summary: "", eventDate: "2026-02-01",
      sourceType: "primary_document" as const, verificationStatus: "verified_quote" as const, createdAt: "2026-02-01",
    };
    const items = buildTimeline({ ...ws, facts: [fact] }, { audience: "client", userId: client.id });
    expect(items.map((i) => i.title)).toEqual(["Work accepted", "Sign the letter"]);
  });

  it("renames an automatic title when the client turns out to be defending, and keeps a chosen one", async () => {
    const defending = {
      role: "defendant" as const, source: "user" as const, confidence: "high" as const, rationale: "", evidence: [],
      decidedAt: new Date().toISOString(),
    };
    expect((await setClientRoleAssessment(matter.id, defending))?.title).toBe("Redwood Group v. Lin");
    await (await getDb()).run("UPDATE matters SET title = 'My case', title_source = 'user'");
    await setClientRoleAssessment(matter.id, null);
    expect((await getMatter(matter.id))?.title).toBe("My case");
  });

  it("makes a readable summary PDF", async () => {
    const pdf = await PDFDocument.load(await buildSummaryPdf(await workspaceFor(client), "client"));
    expect(pdf.getTitle()).toBe("Lin v. Redwood Group - Case Summary");
    expect(pdf.getPageCount()).toBeGreaterThan(0);
  });
});

describe("messages", () => {
  it("reach the other people on the case, marked with who sent them", async () => {
    await insertCaseMessage(matter.id, attorney, "Please send the receipt.", []);
    const thread = (await listInbox(client.id)).find((t) => t.matterId === matter.id);
    expect(thread?.unread).toBe(1);
    expect((await listInbox(attorney.id)).find((t) => t.matterId === matter.id)?.unread ?? 0).toBe(0);
  });
});
