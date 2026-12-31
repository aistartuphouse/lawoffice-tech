import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestedAction } from "@/lib/assistant/actions";
import { buildGuidance } from "@/lib/assistant/guidance";
import { listInbox } from "@/lib/domain/case-activity";
import { getDb, getMatterWorkspaceForUser, insertChatMessage, insertClarificationQuestion, listMatterQueue } from "@/lib/domain/db";
import type { MatterChatMessage, UserAccount } from "@/lib/domain/types";
import { caseArtifact } from "@/lib/export/artifacts";
import { startCase, type TestCase } from "../helpers/server-case";

let me: UserAccount | null = null;
vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => me,
}));

import { PATCH as steveState, POST as steveAnswer } from "@/app/api/matters/[id]/assistant/route";
import { PATCH as settle, POST as chat } from "@/app/api/matters/[id]/chat/route";
import { GET as openFile } from "@/app/api/matters/[id]/chat/files/[fileId]/route";
import { DELETE as deleteDoc, PATCH as patchDoc } from "@/app/api/matters/[id]/documents/[docId]/route";
import { POST as makeDraft } from "@/app/api/matters/[id]/drafts/route";
import { GET as summary } from "@/app/api/matters/[id]/summary/route";
import { POST as team } from "@/app/api/matters/[id]/team/route";
import { PATCH as patchEntry } from "@/app/api/matters/[id]/timeline/[entryId]/route";
import { POST as addEntry } from "@/app/api/matters/[id]/timeline/route";

let t: TestCase;
beforeEach(async () => {
  t = await startCase();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  me = null;
  await t.stop();
});

const say = async (user: UserAccount, message: string) => {
  me = user;
  const res = await chat(t.send("POST", { message }), t.params({}));
  return ((await res.json()) as { assistantMessage: MatterChatMessage }).assistantMessage;
};

describe("what Steve offers to do", () => {
  it("only proposes: nothing changes until the person confirms", async () => {
    const reply = await say(t.client, "Please delete the file contract.pdf");
    expect(reply.actions).toMatchObject([{ kind: "delete_file", summary: "contract.pdf", fields: { docId: "contract-pdf" } }]);
    expect((await t.view(t.client)).documents).toHaveLength(2);

    const added = await say(t.client, "Add to my timeline that I joined Redwood in June 2019");
    expect(added.actions?.[0]).toMatchObject({ kind: "timeline_add", fields: { title: "I joined Redwood" } });
    expect(added.actions?.[0].summary).toMatch(/June 2019/);
    expect((await t.view(t.client)).timelineEntries ?? []).toHaveLength(0);
  });

  it("asks for what is missing instead of guessing it", async () => {
    const ws = await t.view(t.client);
    const ask = (m: string) => requestedAction(ws, t.client, m);
    expect(ask("Add to the timeline that we met")).toMatchObject({ actions: [], text: expect.stringMatching(/When/) });
    expect(ask("Delete the file budget.xlsx")).toMatchObject({ actions: [], text: expect.stringMatching(/Which file/) });
    expect(ask("Email my attorney")).toMatchObject({ actions: [] });
    expect(ask("What does the contract say about dates?")).toBeNull();
  });

  it("sends a client who can't delete a file to the people who can", async () => {
    const reply = await say(t.client, "Delete the file reply.pdf");
    expect(reply.actions).toMatchObject([{ kind: "email_team" }]);
    me = t.client;
    const res = await deleteDoc(t.send("DELETE", { confirm: true }), t.params({ docId: "reply-pdf" }));
    expect(res.status).toBe(403);
  });

  it("settles an offer once", async () => {
    const reply = await say(t.client, "Raise a red flag that the invoice totals look wrong");
    const done = () =>
      settle(t.send("PATCH", { messageId: reply.id, actionId: reply.actions![0].id, outcome: "done", result: "Saved" }), t.params({}));
    expect((await done()).status).toBe(200);
    expect((await done()).status).toBe(409);
    // Nobody else can settle it for them.
    me = t.attorney;
    expect((await done()).status).toBe(409);
  });
});

describe("deleting a file", () => {
  it("needs a clear yes, keeps the original, and can be undone", async () => {
    me = t.client;
    const remove = (body: object) => deleteDoc(t.send("DELETE", body), t.params({ docId: "contract-pdf" }));
    expect((await remove({})).status).toBe(409);
    expect((await remove({ confirm: true, viaSteve: true })).status).toBe(200);
    const after = await t.view(t.client);
    expect(after.documents.map((d) => d.filename)).toEqual(["reply.pdf"]);
    // What rested on the file is no longer shown as backed up by it.
    expect(after.facts.find((f) => f.id === "f1")?.stale ?? true).toBeTruthy();
    expect(after.elements.find((e) => e.id === "e1")?.status).not.toBe("supported");
    const audit = await (await getDb()).get("SELECT detail FROM audit_events WHERE action = 'DOCUMENT_REMOVED'");
    expect(String(audit?.detail)).toMatch(/Dana Lin, through Steve/);
    expect((await patchDoc(t.send("PATCH", { restore: true }), t.params({ docId: "contract-pdf" }))).status).toBe(200);
    expect((await t.view(t.client)).documents).toHaveLength(2);
  });

  it("is closed to people outside the case", async () => {
    for (const user of [t.outsider, t.otherClient]) {
      me = user;
      const res = await deleteDoc(t.send("DELETE", { confirm: true }), t.params({ docId: "contract-pdf" }));
      expect([403, 404]).toContain(res.status);
    }
    expect((await t.view(t.attorney)).documents).toHaveLength(2);
  });
});

describe("timeline changes", () => {
  it("keep what they replaced and refuse to overwrite someone else's edit", async () => {
    me = t.client;
    const body = (eventDate: string, version?: number) => ({ kind: "event", title: "Joined Redwood", description: "", eventDate, version });
    const made = await addEntry(t.send("POST", { ...body("June 2019"), viaSteve: true }), t.params({}));
    expect(made.status).toBe(201);
    const entry = (await t.view(t.client)).timelineEntries![0];
    // A month is kept as a month. Nobody chose a day.
    expect(entry).toMatchObject({ eventDate: "2019-06", status: "pending_review" });
    const edit = (b: object) => patchEntry(t.send("PATCH", b), t.params({ entryId: entry.id }));
    expect((await edit(body("July 2019", entry.version))).status).toBe(200);
    expect((await edit(body("August 2019", entry.version))).status).toBe(409);
    me = t.otherClient;
    expect([403, 404]).toContain((await edit(body("2001", 2))).status);
    expect((await t.view(t.client)).timelineEntries![0]).toMatchObject({ eventDate: "2019-07" });
  });
});

describe("writing to the team", () => {
  const post = (body: object) => team(t.send("POST", body), t.params({}));
  const read = async (res: Response) => (await res.json()) as { message: string; delivery: string };

  it("says so when email is off, and still saves the message", async () => {
    me = t.client;
    const res = await read(await post({ kind: "email_team", text: "The other side called me." }));
    expect(res).toMatchObject({ delivery: "off", message: expect.stringMatching(/saved in Messages.*isn't turned on/) });
    expect(t.outbox).toHaveLength(0);
    me = t.attorney;
    expect(JSON.stringify(await listInbox(t.attorney.id))).toContain("The other side called me.");
  });

  it("emails the people on the case without the details, and reports failures", async () => {
    t.mail((m) => m.to.startsWith("ben"));
    me = t.client;
    const res = await read(await post({ kind: "red_flag", text: "Invoice 14 may be forged." }));
    expect(res.delivery).toBe("partly_sent");
    expect(res.message).toMatch(/failed/);
    expect(t.outbox.map((m) => m.to).sort()).toEqual(["amanda@example.com", "sam@example.com"]);
    expect(JSON.stringify(t.outbox)).not.toMatch(/forged|Invoice 14|Redwood/);
    // The same flag again is one flag and no second email.
    expect((await read(await post({ kind: "red_flag", text: "Invoice 14 may be forged." }))).delivery).toBe("already_open");
    expect(t.outbox).toHaveLength(2);
  });

  it("is only for people on the case", async () => {
    me = t.outsider;
    expect([403, 404]).toContain((await post({ kind: "referral", text: "Look at this" })).status);
  });
});

describe("kept summaries", () => {
  const get = async (user: UserAccount) => {
    me = user;
    const res = await summary(new Request("https://app.example.com/api/x"), t.params({}));
    return { status: res.status, state: res.headers.get("X-Case-Summary") };
  };

  it("are reused without calling the AI until the case changes", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await get(t.client)).toEqual({ status: 200, state: "new" });
    expect(await get(t.client)).toEqual({ status: 200, state: "reused" });
    // Counsel sees more than the client, so counsel gets a copy of their own.
    expect(await get(t.attorney)).toEqual({ status: 200, state: "new" });
    me = t.client;
    await addEntry(t.send("POST", { kind: "event", title: "Joined Redwood", description: "", eventDate: "2019" }), t.params({}));
    expect(await get(t.client)).toEqual({ status: 200, state: "stale" });
    await (await getDb()).run("UPDATE case_artifacts SET content_base64 = NULL");
    expect((await get(t.client)).state).toBe("missing");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await get(t.outsider)).status).toBeGreaterThanOrEqual(403);
  });

  it("are made once when several people ask at the same moment, and again after a failure", async () => {
    const ws = await t.view(t.client);
    let made = 0;
    const ask = (fail = false) =>
      caseArtifact({
        ws, kind: "summary_text", audience: "client", contentType: "text/plain",
        make: async () => {
          made++;
          await new Promise((r) => setTimeout(r, 80));
          if (fail) throw new Error("no");
          return { bytes: Buffer.from("text"), keep: true };
        },
      });
    await expect(ask(true)).rejects.toThrow("no");
    made = 0;
    const all = await Promise.all([ask(), ask(), ask()]);
    expect(made).toBe(1);
    expect(all.map((a) => a.state).sort()).toEqual(["reused", "reused", "stale"]);
  });
});

describe("questions waiting for an answer", () => {
  const notices = async (state = {}) =>
    buildGuidance(await t.view(t.client), { role: "client", state }).notices.filter((n) => n.unanswered);

  it("stay until that question is answered, whatever is opened, read or dismissed", async () => {
    for (const id of ["q1", "q2"]) {
      await insertClarificationQuestion({ id, matterId: "m1", question: `When did ${id} happen?`, reason: "", status: "pending" });
    }
    const open = (await notices()).filter((n) => /q1|q2/.test(n.key));
    expect(open).toHaveLength(2);
    me = t.client;
    const res = await steveState(
      t.send("PATCH", { read: open, acknowledged: open, acknowledge: open.map((n) => n.key) }),
      t.params({})
    );
    expect(res.status).toBe(200);
    const { guidance } = (await res.json()) as { guidance: ReturnType<typeof buildGuidance> };
    expect(guidance.notices.filter((n) => n.unanswered && /q1|q2/.test(n.key))).toHaveLength(2);

    const answered = await steveAnswer(
      t.send("POST", { key: guidance.questions.find((q) => q.key.includes("q1"))!.key, response: "On May 4, 2024" }),
      t.params({})
    );
    expect(answered.status).toBe(200);
    const left = ((await answered.json()) as { guidance: ReturnType<typeof buildGuidance> }).guidance.notices.filter((n) => /q1|q2/.test(n.key));
    expect(left.map((n) => n.key)).toEqual([expect.stringContaining("q2")]);
  });
});

describe("other people's cases", () => {
  it("never reach a client who isn't on them", async () => {
    expect(await listMatterQueue(t.otherClient)).toEqual([]);
    expect(await getMatterWorkspaceForUser("m1", t.otherClient)).toBeNull();
    me = t.otherClient;
    expect([403, 404]).toContain((await chat(t.send("POST", { message: "Summarize" }), t.params({}))).status);
  });
});

describe("papers only the legal team prepares", () => {
  const requests = async () =>
    (await t.view(t.attorney)).workItems!.filter((w) => w.kind === "document_request" && w.refType === "paper");

  it("go to counsel once, with the case around them, and nothing is made for the client", async () => {
    const first = await say(t.client, "Draft a subpoena for the bank records");
    expect(first.attachments ?? []).toEqual([]);
    expect(first.content).toMatch(/can't prepare a subpoena/);
    const again = await say(t.client, "Please prepare the subpoena now as a PDF");
    expect(again.attachments ?? []).toEqual([]);
    expect(again.content).toMatch(/already/);

    const waiting = await requests();
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ status: "awaiting_attorney", title: "Client asked for a subpoena" });
    expect(waiting[0].detail).toMatch(/Draft a subpoena for the bank records/);

    // A different paper is a request of its own.
    await say(t.client, "Write a demand letter to Redwood");
    expect(await requests()).toHaveLength(2);
    const trail = await (await getDb()).get("SELECT detail FROM audit_events WHERE action = 'ATTORNEY_DOCUMENT_REQUESTED'");
    expect(String(trail?.detail)).toContain("Dana Lin asked Steve for a subpoena");
  });

  it("can't be made or opened by calling another address", async () => {
    me = t.client;
    const drafted = await makeDraft(t.send("POST", { taskType: "persuasive_demand_letter", visibility: "shared" }), t.params({}));
    expect(drafted.status).toBe(403);

    // One made before the rule, still in the client's own conversation.
    const file = (id: string, name: string, content: string) => ({ id, name, format: "txt" as const, content });
    await insertChatMessage({
      id: "old-paper", matterId: "m1", userId: t.client.id, role: "assistant", content: "Here it is.", citations: [],
      createdAt: new Date().toISOString(),
      attachments: [
        file("old-1", "Notes.txt", "SUBPOENA DUCES TECUM. You are commanded to produce the records."),
        file("ok-1", "Payment list.txt", "January: paid. February: not paid."),
      ],
    });
    const open = (fileId: string) => openFile(t.send("GET"), t.params({ fileId }));
    expect((await open("old-1")).status).toBe(403);
    expect((await open("ok-1")).status).toBe(200);
  });
});
