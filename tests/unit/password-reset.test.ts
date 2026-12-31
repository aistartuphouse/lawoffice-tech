import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startCase, type TestCase } from "../helpers/server-case";

const later: Array<() => unknown> = [];
vi.mock("next/server", async () => ({
  ...(await vi.importActual<typeof import("next/server")>("next/server")),
  after: (job: () => unknown) => later.push(job),
}));

import { POST as forgot } from "@/app/api/auth/password/forgot/route";
import { POST as reset } from "@/app/api/auth/password/reset/route";
import { authenticateCredentials, createSession, getUserFromSessionToken, updateUserProfileAndSettings } from "@/lib/auth/auth";
import { resetOrigin } from "@/lib/auth/password-reset";
import { getDb, listSecurityLogs } from "@/lib/domain/db";

const NEW = "Br4ndNewPass!";
let t: TestCase;
beforeEach(async () => {
  t = await startCase();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com");
  later.length = 0;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await t.stop();
});

/** Asks for a link and returns the page's answer and the token that was emailed, if any. */
async function ask(email: string) {
  const before = t.outbox.length;
  const res = await forgot(t.send("POST", { email }));
  const body = await res.json();
  for (const job of later.splice(0)) await job();
  return { status: res.status, body, token: t.outbox.slice(before)[0]?.text.match(/reset-password#(\S+)/)?.[1] };
}
const use = async (token: string | undefined, password = NEW) => {
  const res = await reset(t.send("POST", { token, password }));
  return { status: res.status, error: (await res.json()).error as string | undefined };
};
const signsIn = async (password: string) => (await authenticateCredentials(t.client.email, password)).ok;

describe("a forgotten password", () => {
  it("is replaced through an emailed link that works once and signs out every device", async () => {
    t.mail();
    const session = await createSession(t.client.id);
    const { body, token } = await ask(" Dana@Example.com ");
    expect(body).toEqual({ delivery: "on" });
    expect(t.outbox[0].to).toBe(t.client.email);
    expect(t.outbox[0].text).toContain("https://app.example.com/reset-password#");

    expect(await use(token)).toEqual({ status: 200, error: undefined });
    expect(await signsIn("Str0ngPass123!")).toBe(false);
    expect(await signsIn(NEW)).toBe(true);
    expect(await getUserFromSessionToken(session.token)).toBeNull();
    // They hear about it, in case it wasn't them.
    expect(t.outbox.at(-1)).toMatchObject({ to: t.client.email, subject: "Your LawOffice.tech password was changed" });
    expect(await use(token, "An0therPass!")).toMatchObject({ status: 400, error: expect.stringContaining("already used") });
  });

  it("gives the same answer when nobody has that email, or the account is off", async () => {
    t.mail();
    const known = await ask(t.client.email);
    const unknown = await ask("nobody@example.com");
    await (await getDb()).run("UPDATE users SET is_active = 0 WHERE id = ?", t.attorney.id);
    const off = await ask(t.attorney.email);
    for (const other of [unknown, off]) {
      expect([other.status, other.body]).toEqual([known.status, known.body]);
      expect(other.token).toBeUndefined();
    }
    expect(t.outbox).toHaveLength(1);
  });

  it("says so when email isn't set up, instead of promising a link", async () => {
    expect((await ask(t.client.email)).body).toEqual({ delivery: "off" });
    expect(later).toHaveLength(0);
    expect((await ask("not an email")).status).toBe(400);
  });

  it("never sends a link to an address the request made up", async () => {
    t.mail();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    // Stands for a forged Host header on a live site.
    expect((await ask(t.client.email)).body).toEqual({ delivery: "off" });
    expect(t.outbox).toHaveLength(0);
    expect(resetOrigin(new Request("http://localhost:3000/api"))).toBe("http://localhost:3000");
  });

  it("refuses a link that is old, made up, or older than a change to the account", async () => {
    t.mail();
    const { token } = await ask(t.client.email);
    const db = await getDb();
    expect((await use("made-up")).status).toBe(400);
    expect((await use(undefined)).status).toBe(400);
    expect((await use(token, "short")).error).toContain("at least 8");
    await db.run("UPDATE password_resets SET expires_at = ?", new Date(Date.now() - 1000).toISOString());
    expect((await use(token)).status).toBe(400);

    const second = (await ask(t.client.email)).token;
    await updateUserProfileAndSettings(t.client.id, { email: "moved@example.com", currentPassword: "Str0ngPass123!" });
    expect((await use(second)).status).toBe(400);

    const third = (await ask("moved@example.com")).token;
    await updateUserProfileAndSettings(t.client.id, { currentPassword: "Str0ngPass123!", newPassword: "Ch4ngedInside!" });
    expect((await use(third)).status).toBe(400);
  });

  it("lets only one of two uses at the same moment through", async () => {
    t.mail();
    const { token } = await ask(t.client.email);
    const both = await Promise.all([use(token), use(token, "An0therPass!")]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it("can't flood an inbox, and keeps the token out of the database and logs", async () => {
    t.mail();
    const tokens = [];
    for (let i = 0; i < 5; i++) tokens.push((await ask(t.client.email)).token);
    expect(t.outbox).toHaveLength(3);
    const db = await getDb();
    const kept = JSON.stringify([
      await db.all("SELECT * FROM password_resets"),
      await db.all("SELECT * FROM outbound_mail"),
      await listSecurityLogs(null),
    ]);
    for (const token of tokens.filter(Boolean)) expect(kept).not.toContain(token);
  });
});
