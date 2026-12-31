import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openWorkItem } from "@/lib/domain/case-activity";
import { getDb, insertDeadline, updateDocumentScanResult } from "@/lib/domain/db";
import type { DocumentPage, LikelihoodView, MatterWorkspace, UserAccount } from "@/lib/domain/types";
import { startCase, type TestCase } from "../helpers/server-case";

let me: UserAccount | null = null;
/** Reading a file goes on after the answer is sent. */
const jobs: Array<Promise<unknown>> = [];
const filesRead = () => Promise.all(jobs.splice(0));
/** Stands in for the AI reader, which isn't available here. */
async function read(filename: string, textContent: string | null) {
  await filesRead();
  const doc = (await t.view(t.attorney)).documents.find((d) => d.filename === filename)!;
  await updateDocumentScanResult(
    doc.id,
    { ingestionStatus: textContent ? "parsed_ok" : "ai_scan_failed", pageCount: 1 },
    textContent ? [{ id: `${doc.id}-1`, documentId: doc.id, pageNumber: 1, textContent, readabilityStatus: "parsed_ok" } as DocumentPage] : []
  );
}
vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => me,
}));
vi.mock("next/server", async () => ({
  ...(await vi.importActual<typeof import("next/server")>("next/server")),
  after: (work: () => unknown) => jobs.push(Promise.resolve(work())),
}));

import { POST as claims } from "@/app/api/matters/[id]/claims/route";
import { PATCH as patchDeadline } from "@/app/api/matters/[id]/deadlines/[deadlineId]/route";
import { DELETE as deleteDoc } from "@/app/api/matters/[id]/documents/[docId]/route";
import { POST as likelihood } from "@/app/api/matters/[id]/likelihood/route";
import { POST as upload } from "@/app/api/matters/[id]/upload/route";

let t: TestCase;
beforeEach(async () => {
  t = await startCase();
});
afterEach(async () => {
  await filesRead();
  me = null;
  await t.stop();
});

type Answer = { error?: string; workspace?: MatterWorkspace };
const call = async (user: UserAccount | null, res: () => Promise<Response>) => {
  me = user;
  const r = await res();
  return { status: r.status, body: (await r.json()) as Answer };
};

describe("uploads that answer a request", () => {
  const send = (user: UserAccount, name: string, text: string, requestKey?: string) => {
    const form = new FormData();
    form.append("files", new File([text], name, { type: "text/plain" }));
    form.append("paths", name);
    if (requestKey) form.append("requestKey", requestKey);
    return call(user, () => upload(new Request("http://x/upload", { method: "POST", body: form }), t.params({})));
  };
  const statement = (year: number) =>
    `First Bank account statement for ${year}. Opening balance $1,200. Deposits $4,000 on March 3, ${year}. Withdrawals $900. Closing balance $4,300.`;

  async function ask() {
    const item = await openWorkItem({
      matterId: "m1", kind: "missing_documents", title: "Bank statements", detail: "To show what was paid.", status: "awaiting_client",
      evidence: { record: "Bank statements", period: "2023 to 2024", dispute: "Whether the invoices were paid" } as never,
    });
    const state = async () => (await t.view(t.client)).workItems!.find((w) => w.id === item.id)!;
    return { key: `work-${item.id}`, state };
  }

  it("completes only when the whole period has arrived, and opens again when a file goes", async () => {
    const { key, state } = await ask();
    expect((await send(t.client, "notes.txt", "Lunch ideas for the team offsite.", key)).status).toBe(202);
    await filesRead();
    // Arrived, but nobody has read it yet, so nothing is settled.
    expect(await state()).toMatchObject({ status: "in_progress", uploads: { state: "checking" } });
    await read("notes.txt", "Lunch ideas for the team offsite.");
    expect((await state()).uploads?.state).toBe("unrelated");

    await send(t.client, "bank 2023.txt", statement(2023), key);
    await read("bank 2023.txt", statement(2023));
    expect((await state()).uploads).toMatchObject({ state: "partial", message: expect.stringMatching(/2024/) });
    expect((await state()).status).not.toBe("completed");

    await send(t.client, "bank 2024.txt", statement(2024), key);
    await read("bank 2024.txt", statement(2024));
    expect((await state()).status).toBe("completed");

    const doc = (await t.view(t.client)).documents.find((d) => d.filename === "bank 2024.txt")!;
    expect((await call(t.client, () => deleteDoc(t.send("DELETE", { confirm: true }), t.params({ docId: doc.id })))).status).toBe(200);
    await filesRead();
    expect((await state()).status).not.toBe("completed");
  });

  it("leaves the request open when the file can't be read or the request isn't theirs to answer", async () => {
    const { key, state } = await ask();
    await send(t.client, "bank.pdf", "not really a pdf", key);
    await read("bank.pdf", null);
    expect(await state()).toMatchObject({ status: "awaiting_client", uploads: { state: "failed" } });
    expect((await send(t.client, "bank 2023.txt", statement(2023), "work-made-up")).status).toBe(409);
    expect((await send(t.outsider, "bank 2023.txt", statement(2023), key)).status).toBe(403);
    expect((await send(t.otherClient, "bank 2023.txt", statement(2023), key)).status).toBe(403);
  });
});

describe("statements the record doesn't support", () => {
  it("shows them to counsel, who can remove them; clients never see or change them", async () => {
    await (await getDb()).run(
      "UPDATE dispute_elements SET summary = ? WHERE id = 'e1'",
      "The parties signed an agreement. A Notice of Discontinuation and Claimed Offset was sent on November 1, 2024."
    );
    const ws = await t.view(t.attorney);
    expect(ws.elements[0].summary).not.toMatch(/November 1/);
    expect(ws.claimReview?.some((c) => c.refId === "e1")).toBe(true);
    expect((await t.view(t.client)).claimReview).toBeUndefined();
    const settle = (user: UserAccount) => call(user, () => claims(t.send("POST", { where: "element", refId: "e1" }), t.params({})));
    for (const user of [t.client, t.outsider]) expect((await settle(user)).status).toBe(403);
    expect((await settle(t.attorney)).status).toBe(200);
    expect((await settle(t.attorney)).status).toBe(409);
    // What it used to say stays in the case history.
    const events = await (await getDb()).all("SELECT detail FROM audit_events WHERE action = 'UNSUPPORTED_CLAIM_REMOVED'");
    expect(String(events[0].detail)).toMatch(/Notice of Discontinuation/);
  });
});

describe("the likelihood of success", () => {
  const good = {
    outcome: "Redwood pays both invoices in full",
    percent: 60,
    limitations: "The delivery log hasn't been produced yet.",
    factors: [
      { side: "client", text: "There is a signed agreement.", factId: "f1" },
      { side: "opposing", text: "Redwood says delivery was late.", factId: "f2" },
    ],
  };
  const post = (user: UserAccount, body: object) => call(user, () => likelihood(t.send("POST", body), t.params({})));
  const seen = async (user = t.client) => (await t.view(user)).likelihood as LikelihoodView;

  it("shows a number only after a second attorney's review, with a validated method", async () => {
    expect((await seen()).percent).toBeUndefined();
    for (const user of [t.client, t.staff, t.admin, t.outsider]) expect((await post(user, good)).status).toBe(403);
    expect((await post(t.attorney, good)).status).toBe(200);
    const { id } = (await seen(t.attorney)).assessment!;
    expect((await post(t.attorney, { decision: "approve", assessmentId: id })).status).toBe(403);
    expect((await post(t.secondAttorney, { decision: "approve", assessmentId: id })).status).toBe(200);
    // Reviewed, but the firm hasn't tested the method yet.
    expect(await seen()).toMatchObject({ state: "awaiting" });
    process.env.LIKELIHOOD_VALIDATED_METHOD = "attorney-judgment-v1";
    expect(await seen()).toMatchObject({ state: "ready", percent: 60 });
    expect((await seen()).assessment).toBeUndefined();
  });

  it("weighs both sides, and doesn't count the same passage twice", async () => {
    const [client, opposing] = good.factors;
    for (const factors of [[client], [opposing], [client, opposing, { ...opposing, text: "They filed it again." }], [client, { ...opposing, factId: "made-up" }]]) {
      expect((await post(t.attorney, { ...good, factors })).status).toBe(400);
    }
    expect((await post(t.attorney, { ...good, percent: undefined })).status).toBe(400);
  });
});

describe("confirming a date", () => {
  it("is for the attorney on the case, and is recorded with their name", async () => {
    await insertDeadline({
      id: "dl", matterId: "m1", title: "Answer due", dueDate: "2030-05-01", kind: "custom", priority: "high",
      completed: false, source: "user", entryType: "official", createdAt: new Date().toISOString(),
    });
    const confirm = (user: UserAccount) => call(user, () => patchDeadline(t.send("PATCH", { confirm: true }), t.params({ deadlineId: "dl" })));
    for (const user of [t.client, t.staff, t.outsider]) expect((await confirm(user)).status).toBe(403);
    expect((await confirm(t.attorney)).status).toBe(200);
    expect((await t.view(t.client)).deadlines?.find((d) => d.id === "dl")?.basis).toMatchObject({ confirmed: true });
  });
});
