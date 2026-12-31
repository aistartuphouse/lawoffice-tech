import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUserAccount } from "@/lib/auth/auth";
import { dutyOf, isDeskStaff, mayVerifyDrafts } from "@/lib/auth/duties";
import { setSuperAdmin } from "@/lib/auth/super-admin";
import { listInbox, listWorkItems } from "@/lib/domain/case-activity";
import {
  canUserAccessMatter, getDb, getDraft, insertDocumentWithPages, listMatterAccessUsers, listMatterQueue, upsertDraft,
} from "@/lib/domain/db";
import type { LegalDraft, StaffDuty, UserAccount } from "@/lib/domain/types";
import { sortCaseTeams } from "@/components/admin/CaseTeams";
import { startCase, type TestCase } from "../helpers/server-case";

let me: UserAccount | null = null;
vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => me,
}));

import { POST as grantAsAdmin } from "@/app/api/admin/access/route";
import { GET as caseTeams, PATCH as reassign } from "@/app/api/admin/cases/route";
import { GET as purchases } from "@/app/api/admin/purchases/route";
import { DELETE as removeAccount, GET as firmAccounts } from "@/app/api/admin/super/account/route";
import { GET as serverStatus } from "@/app/api/admin/status/route";
import { GET as support } from "@/app/api/admin/support/route";
import { PATCH as changeUser } from "@/app/api/admin/users/route";
import { GET as openMatter } from "@/app/api/matters/[id]/route";
import { DELETE as deleteDraft, PATCH as editDraft } from "@/app/api/matters/[id]/drafts/[draftId]/route";
import { POST as review } from "@/app/api/matters/[id]/drafts/[draftId]/review/route";
import { PATCH as patchWork } from "@/app/api/matters/[id]/work-items/[itemId]/route";
import { POST as createMatterRoute } from "@/app/api/matters/route";

let t: TestCase;
beforeEach(async () => {
  t = await startCase();
});
afterEach(async () => {
  me = null;
  await t.stop();
});

const PASSWORD = "Str0ngPass123!";
const call = async (user: UserAccount | null, res: () => Promise<Response>) => {
  me = user;
  const r = await res();
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, never> & { error?: string } };
};

describe("human review of a document", () => {
  const ALL = { files: true, citations: true, law: true, claims: true };

  /** A letter Amanda (attorney) prepared, resting on one passage of the contract. */
  async function letter(extra: Partial<LegalDraft> = {}) {
    const ws = await t.view(t.attorney);
    const now = new Date().toISOString();
    return upsertDraft({
      id: "d1", matterId: "m1", taskType: "persuasive_demand_letter", formatStyle: "letterhead", title: "Demand letter",
      metadata: {}, sections: [{ id: "s1", heading: "Facts", body: "The agreement was signed March 3, 2024. [1]" }],
      citations: [ws.facts.find((f) => f.id === "f1")!.anchor!], status: "draft", visibility: "shared",
      createdByUserId: t.attorney.id, providerUsed: "deterministic", createdAt: now, updatedAt: now, ...extra,
    } as LegalDraft);
  }
  const step = (user: UserAccount | null, body: object) =>
    call(user, () => review(t.send("POST", { version: 1, ...body }), t.params({ draftId: "d1" })));
  const verify = (user: UserAccount, body: object = {}) =>
    step(user, { step: "verify", checkedSources: [1], confirmed: ALL, ...body });
  const edit = (user: UserAccount, body: object) =>
    call(user, () => editDraft(t.send("PATCH", body), t.params({ draftId: "d1" })));
  const clientSees = async () => ((await t.view(t.client)).drafts ?? []).length;

  it("goes from prepared to verified to approved to filed, by more than one person", async () => {
    await letter();
    expect((await step(t.attorney, { step: "approve" })).status).toBe(409);
    expect((await verify(t.staff)).status).toBe(200);
    const v = (await getDraft("m1", "d1"))!.review!.verified!;
    expect(v).toMatchObject({ byUserId: t.staff.id, version: 1, sources: [{ documentName: "contract.pdf", pageNumber: 1 }] });
    expect(Date.parse(v.at)).not.toBeNaN();
    expect(await clientSees()).toBe(0);
    expect((await step(t.attorney, { step: "file", where: "Clark County", on: "2026-01-02" })).status).toBe(409);

    expect((await step(t.attorney, { step: "approve" })).status).toBe(200);
    expect(await clientSees()).toBe(1);
    // The client gets the letter without the notes about who checked it.
    expect((await t.view(t.client)).drafts![0].review).toBeUndefined();

    expect((await step(t.attorney, { step: "file", where: "Redwood, by courier", on: "2099-01-02" })).status).toBe(400);
    expect((await step(t.attorney, { step: "file", where: "Redwood, by courier", on: "2026-01-02" })).status).toBe(200);
    expect((await edit(t.attorney, { version: 1, title: "Changed after filing" })).status).toBe(409);
    expect((await call(t.attorney, () => deleteDraft(t.send("DELETE"), t.params({ draftId: "d1" })))).status).toBe(409);
  });

  it("refuses people checking their own work, and everyone without the standing to check", async () => {
    await letter();
    expect((await verify(t.attorney)).body.error).toMatch(/someone else/i);
    expect((await verify(t.secondAttorney)).status).toBe(200);
    // Whoever verified it can't approve it.
    expect((await step(t.secondAttorney, { step: "approve" })).status).toBe(403);
    expect((await step(t.staff, { step: "approve" })).status).toBe(403);
    for (const user of [t.client, t.otherClient, t.outsider, t.admin, null]) {
      for (const s of ["verify", "return", "approve", "file"]) {
        expect([401, 403, 404], `${user?.email} ${s}`).toContain((await step(user, { step: s, note: "x" })).status);
      }
    }
    // The old way of approving is closed too.
    expect((await edit(t.attorney, { status: "ready_for_submission" })).status).toBe(409);
    expect((await getDraft("m1", "d1"))!.status).toBe("draft");
    const denied = await (await getDb()).all("SELECT detail FROM security_audit_logs WHERE event_type = 'DRAFT_REVIEW_DENIED'");
    expect(denied.length).toBeGreaterThanOrEqual(4);
  });

  it("counts everyone who edited it as a preparer, and starts over after any change", async () => {
    await letter();
    await verify(t.staff);
    await step(t.attorney, { step: "approve" });
    expect(await clientSees()).toBe(1);
    expect((await edit(t.staff, { version: 1, title: "Second demand letter" })).status).toBe(200);
    const next = (await getDraft("m1", "d1"))!;
    expect(next).toMatchObject({ version: 2, status: "draft", lastEditedByUserId: t.staff.id });
    expect(next.review?.verified).toBeUndefined();
    expect(await clientSees()).toBe(0);
    expect((await verify(t.staff, { version: 2 })).status).toBe(403);
    expect((await verify(t.attorney, { version: 2 })).status).toBe(403);
    expect((await verify(t.secondAttorney, { version: 2 })).status).toBe(200);
    // Both versions can still be read.
    expect(await (await getDb()).all("SELECT version, title FROM draft_versions WHERE draft_id = 'd1' ORDER BY version")).toEqual([
      { version: 1, title: "Demand letter" },
      { version: 2, title: "Second demand letter" },
    ]);
  });

  it("stops two people from overwriting each other, or signing off on words they didn't read", async () => {
    await letter();
    expect((await edit(t.staff, { version: 1, title: "Edited first" })).status).toBe(200);
    expect((await edit(t.attorney, { version: 1, title: "Edited from an old copy" })).status).toBe(409);
    expect((await verify(t.secondAttorney)).status).toBe(409);
    expect((await getDraft("m1", "d1"))!.title).toBe("Edited first");
  });

  it("needs every source opened, every point confirmed and every gap closed", async () => {
    await letter();
    expect((await verify(t.staff, { checkedSources: [] })).body.error).toMatch(/source 1/);
    expect((await verify(t.staff, { confirmed: { ...ALL, law: false } })).status).toBe(400);
    await letter({ sections: [{ id: "s1", heading: "Facts", body: "A Notice of Discontinuation dated November 1, 2024 was sent." }] as LegalDraft["sections"] });
    expect((await verify(t.staff)).body.error).toMatch(/no source/);
    expect((await verify(t.staff, { note: "The notice is in the paper file, tab 4." })).status).toBe(200);
    await letter({ sections: [{ id: "s1", heading: "Facts", body: "It was signed on [date to be verified]." }] as LegalDraft["sections"] });
    expect((await verify(t.staff, { note: "Looks fine to me, go ahead." })).status).toBe(409);
  });

  it("puts a verified document on hold when a source changes", async () => {
    await letter();
    await verify(t.staff);
    const doc = (await t.view(t.attorney)).documents.find((d) => d.id === "contract-pdf")!;
    await insertDocumentWithPages({ ...doc, id: "contract-2", filename: "contract signed.pdf", sha256: "f".repeat(64) }, []);
    await (await getDb()).run("UPDATE documents SET replaces_document_id = 'contract-pdf' WHERE id = 'contract-2'");
    expect((await t.view(t.attorney)).drafts![0].review?.verified?.stale).toBe(true);
    expect((await step(t.attorney, { step: "approve" })).body.error).toMatch(/source changed/i);
  });

  it("sends a document back with a reason, as one task that closes when it is corrected", async () => {
    await letter();
    expect((await step(t.staff, { step: "return" })).status).toBe(400);
    expect((await step(t.staff, { step: "return", note: "Add the invoice numbers." })).status).toBe(200);
    const task = async () => (await listWorkItems("m1")).find((w) => w.kind === "revise_draft")!;
    expect(await task()).toMatchObject({ refId: "d1", detail: "Add the invoice numbers.", status: "pending" });
    await edit(t.attorney, { version: 1, title: "Demand letter with invoices" });
    expect((await task()).status).toBe("completed");
    expect((await getDraft("m1", "d1"))!.review?.returned).toBeUndefined();
  });
});

describe("staff duties and the owner's account control", () => {
  const setDuty = (staffDuty: StaffDuty, userId = t.staff.id) =>
    call(t.admin, () => changeUser(t.send("PATCH", { userId, staffDuty })));
  const as = (u: UserAccount, staffDuty: StaffDuty): UserAccount => ({ ...u, staffDuty });

  it("keeps support and billing staff out of cases, by every way in", async () => {
    expect(await canUserAccessMatter(t.staff, "m1")).toBe(true);
    expect((await setDuty("support")).status).toBe(200);
    const desk = as(t.staff, "support");
    expect(isDeskStaff(desk)).toBe(true);
    expect((await listMatterAccessUsers("m1")).some((m) => m.userId === desk.id)).toBe(false);
    expect(await canUserAccessMatter(desk, "m1")).toBe(false);
    expect((await call(desk, () => openMatter(t.send("GET"), t.params({})))).status).toBe(403);
    expect(await listMatterQueue(desk)).toHaveLength(0);
    // Even a leftover access row opens nothing.
    await (await getDb()).run("INSERT INTO matter_access VALUES ('m1', ?, 'staff', '2026-01-01')", desk.id);
    expect((await call(desk, () => openMatter(t.send("GET"), t.params({})))).status).toBe(403);
    expect(await listInbox(desk.id)).toHaveLength(0);
    expect((await call(t.admin, () => grantAsAdmin(t.send("POST", { matterId: "m1", email: desk.email, accessRole: "staff" })))).status).toBe(409);
    expect((await call(desk, () => createMatterRoute(t.send("POST", { clientName: "New Person" })))).status).toBe(403);
    expect(mayVerifyDrafts(desk)).toBe(false);
  });

  it("gives each desk only its own list", async () => {
    const open = async (user: UserAccount) => [
      (await call(user, () => support())).status,
      (await call(user, () => purchases())).status,
      (await call(user, () => caseTeams())).status,
    ];
    expect(await open(t.admin)).toEqual([200, 200, 200]);
    expect(await open(as(t.staff, "support"))).toEqual([200, 403, 200]);
    expect(await open(as(t.staff, "billing"))).toEqual([403, 200, 403]);
    for (const user of [t.staff, t.attorney, t.client]) expect(await open(user)).toEqual([403, 403, 403]);
    expect(dutyOf(t.staff)).toBe("paralegal");
  });

  it("assigns a support person, who sees who is on that case and nothing in it", async () => {
    const assign = (user: UserAccount, supportUserId: string | null) =>
      call(user, () => reassign(t.send("PATCH", { matterId: "m1", supportUserId })));
    expect((await assign(t.admin, t.staff.id)).status).toBe(400);
    await setDuty("support");
    const desk = as(t.staff, "support");
    expect((await call(desk, () => caseTeams())).body.cases).toEqual([]);
    expect((await assign(desk, desk.id)).status).toBe(403);
    expect((await assign(t.admin, desk.id)).status).toBe(200);
    const { cases, people } = (await call(desk, () => caseTeams())).body as unknown as { cases: object[]; people?: object };
    expect(people).toBeUndefined();
    expect(cases).toHaveLength(1);
    expect(Object.keys(cases[0]).sort()).toEqual(
      ["attorneys", "clientEmail", "clientName", "id", "stage", "support", "title", "updatedAt"].sort()
    );
  });

  it("hands a case to another attorney, and closes it to the first", async () => {
    const move = (user: UserAccount, attorneyId: string) =>
      call(user, () => reassign(t.send("PATCH", { matterId: "m1", attorneyId, fromAttorneyId: t.attorney.id })));
    for (const user of [t.client, t.staff, t.attorney]) expect((await move(user, t.outsider.id)).status).toBe(403);
    expect((await move(t.admin, t.client.id)).status).toBe(400);
    expect((await move(t.admin, t.outsider.id)).status).toBe(200);
    expect(await canUserAccessMatter(t.attorney, "m1")).toBe(false);
    expect(await canUserAccessMatter(t.outsider, "m1")).toBe(true);
    expect(await canUserAccessMatter(t.client, "m1")).toBe(true);
    // Someone else got there first.
    expect((await move(t.admin, t.secondAttorney.id)).status).toBe(409);
    const [log] = await (await getDb()).all("SELECT previous_value, new_value FROM security_audit_logs WHERE event_type = 'ADMIN_CASE_REASSIGNED'");
    expect(log).toEqual({ previous_value: "Amanda Todd", new_value: "Olga Outside" });
  });

  it("leaves accounts of people who work here to the owner", async () => {
    const owner = { ...(await createUserAccount({ email: "owner@example.com", fullName: "Orla Owner", role: "admin", password: PASSWORD })), isSuperAdmin: true };
    await setSuperAdmin(owner.id, true);
    const patch = (user: UserAccount, body: object) => call(user, () => changeUser(t.send("PATCH", body)));
    // Daily support by an administrator still works for clients.
    expect((await patch(t.admin, { userId: t.otherClient.id, isActive: false })).status).toBe(200);
    expect((await patch(t.admin, { userId: t.staff.id, staffDuty: "billing" })).status).toBe(403);
    expect((await patch(t.admin, { userId: t.outsider.id, isActive: false })).status).toBe(403);
    expect((await patch(t.admin, { userId: t.client.id, role: "admin" })).status).toBe(403);
    expect((await patch(owner, { userId: t.staff.id, staffDuty: "billing" })).status).toBe(200);

    const remove = (user: UserAccount, userId: string, extra: object = {}) =>
      call(user, () => removeAccount(t.send("DELETE", { userId, password: PASSWORD, reason: "Left the firm", ...extra })));
    for (const user of [t.admin, t.attorney, t.staff, t.client]) {
      expect((await call(user, () => firmAccounts())).status).toBe(403);
      expect((await remove(user, t.outsider.id)).status).toBe(403);
    }
    expect((await remove(owner, owner.id)).status).toBe(400);
    expect((await remove(owner, t.client.id)).status).toBe(404);
    expect((await remove(owner, t.attorney.id)).body.error).toMatch(/owns 1 case/);
    expect((await remove(owner, t.admin.id, { password: "wrong" })).status).toBeGreaterThanOrEqual(400);
    expect((await remove(owner, t.admin.id)).status).toBe(200);
    const row = await (await getDb()).get("SELECT * FROM users WHERE id = ?", t.admin.id);
    expect(row).toMatchObject({ is_active: 0, full_name: "Ada Admin", password_hash: "" });
    expect(String(row!.email)).not.toContain("ada@");
    const { accounts } = (await call(owner, () => firmAccounts())).body as unknown as { accounts: Array<{ id: string }> };
    expect(accounts.some((a) => a.id === t.admin.id)).toBe(false);
  });

  it("tells administrators what isn't set up, without giving away a key", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_should_not_appear";
    const res = await call(t.admin, () => serverStatus());
    delete process.env.STRIPE_SECRET_KEY;
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("should_not_appear");
    expect(text).toMatch(/live charges are switched off/);
    expect(text).toMatch(/nothing is sent/);
    for (const user of [t.client, t.attorney, t.staff]) expect((await call(user, () => serverStatus())).status).toBe(403);
  });

  it("sorts cases by any column, with unassigned ones last", () => {
    const row = (title: string, attorney?: string) =>
      ({ id: title, title, clientName: "C", clientEmail: "", stage: "triage", updatedAt: title, attorneys: attorney ? [{ id: "a", fullName: attorney }] : [] }) as never;
    const cases = [row("a"), row("b", "Zed"), row("c", "Amy")];
    expect(sortCaseTeams(cases, "attorney", "asc").map((c) => c.title)).toEqual(["c", "b", "a"]);
    expect(sortCaseTeams(cases, "attorney", "desc").map((c) => c.title)).toEqual(["b", "c", "a"]);
    expect(sortCaseTeams(cases, "updated", "desc").map((c) => c.title)).toEqual(["c", "b", "a"]);
  });

  it("won't close a document's review from the task list", async () => {
    const now = new Date().toISOString();
    await upsertDraft({ id: "d9", matterId: "m1", taskType: "draft_complaint", formatStyle: "court_filing", title: "Complaint", metadata: {}, sections: [], citations: [], status: "draft", visibility: "attorney_only", createdByUserId: t.attorney.id, providerUsed: "deterministic", createdAt: now, updatedAt: now } as unknown as LegalDraft);
    const { openWorkItem } = await import("@/lib/domain/case-activity");
    const item = await openWorkItem({ matterId: "m1", kind: "review_complaint", title: "Review it", detail: "", status: "awaiting_attorney", refType: "draft", refId: "d9" });
    expect((await call(t.attorney, () => patchWork(t.send("PATCH", { status: "completed" }), t.params({ itemId: item.id })))).status).toBe(409);
  });
});
