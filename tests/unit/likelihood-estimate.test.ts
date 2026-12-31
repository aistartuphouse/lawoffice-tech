import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserAccount } from "@/lib/domain/types";
import { startCase, type TestCase } from "../helpers/server-case";
import { makeWorkspace, quoted } from "../helpers/workspace";

let me: UserAccount | null = null;
let answer: unknown;
const prompts: string[] = [];
vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => me,
}));
vi.mock("@/lib/ai/gateway", () => ({
  askLegalAi: async (_provider: string, prompt: string) => {
    prompts.push(prompt);
    if (answer instanceof Error) throw answer;
    return answer;
  },
}));

import { POST as estimate } from "@/app/api/matters/[id]/likelihood/estimate/route";
import { checkedLean, estimateVersion, likelihoodPercent, savedEstimate } from "@/lib/assistant/likelihood-estimate";
import { getDb } from "@/lib/domain/db";

describe("the arithmetic", () => {
  it("needs evidence on two points, and never claims to be sure", () => {
    expect(likelihoodPercent([2, null, null], "plaintiff")).toBeUndefined();
    expect(likelihoodPercent([2, 2, 2], "plaintiff")).toBe(90);
    expect(likelihoodPercent([-2, -2], "plaintiff")).toBe(10);
  });

  it("lets one weak point hold back a claim, and one strong point carry a defense", () => {
    expect(likelihoodPercent([2, 2, -2], "undetermined")).toBe(65);
    expect(likelihoodPercent([2, 2, -2], "plaintiff")).toBe(35);
    expect(likelihoodPercent([-2, -2, 2], "defendant")).toBe(65);
    // A point nobody has shown counts against whoever has to prove it.
    expect(likelihoodPercent([1, 1, null], "plaintiff")!).toBeLessThan(likelihoodPercent([1, 1, null], "defendant")!);
  });
});

describe("what the AI says about a point", () => {
  const facts = new Set(["a", "b"]);
  const lean = (n: unknown, helpsClient: unknown, hurtsClient: unknown, disputed = new Set<string>()) =>
    checkedLean({ lean: n, helpsClient, hurtsClient }, facts, disputed);

  it("counts only as far as real findings carry it", () => {
    expect(lean(2, ["a"], [])).toBe(2);
    expect(lean(2, ["made-up"], [])).toBeNull();
    expect(lean(2, [], ["b"])).toBe(0);
    expect(lean(2, ["a"], ["b"])).toBe(1);
    expect(lean(-2, [], ["b"], new Set(["b"]))).toBe(-1);
    expect(lean("lots", "a", null)).toBeNull();
    expect(lean(99, ["a"], [])).toBe(2);
  });
});

describe("what the estimate rests on", () => {
  it("doesn't change when the same passage is filed again, or when a finding is rejected twice over", () => {
    const text = "Redwood says the delivery was late and rejects the work.";
    const ws = makeWorkspace({ "one.pdf": text, "two.pdf": text });
    const first = quoted(ws, "one.pdf", "the delivery was late", { id: "f1" });
    ws.facts = [first];
    const before = estimateVersion(ws);
    ws.facts = [first, quoted(ws, "two.pdf", "the delivery was late", { id: "f2" })];
    expect(estimateVersion(ws)).toBe(before);
    ws.facts = [first, quoted(ws, "two.pdf", "rejects the work", { id: "f3", verificationStatus: "attorney_rejected" })];
    expect(estimateVersion(ws)).toBe(before);
    ws.facts = [first, quoted(ws, "two.pdf", "rejects the work", { id: "f3" })];
    expect(estimateVersion(ws)).not.toBe(before);
  });
});

describe("asking for it", () => {
  let t: TestCase;
  beforeEach(async () => {
    t = await startCase();
    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    prompts.length = 0;
    answer = {
      points: [
        { point: "formation", applies: true, lean: 2, helpsClient: ["f1"], hurtsClient: [] },
        { point: "damages", applies: true, lean: -1, helpsClient: [], hurtsClient: ["f2"] },
      ],
    };
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await t.stop();
  });
  const ask = async (user: UserAccount | null) => {
    me = user;
    const res = await estimate(t.send("POST"), t.params());
    return { status: res.status, body: await res.json() };
  };

  it("gives everyone on the case the same number, worked out once, with no attorney involved", async () => {
    // At the same moment, as when two people open the case together.
    const both = await Promise.all([ask(t.client), ask(t.client)]);
    for (const one of [...both, await ask(t.attorney)]) {
      expect(one).toMatchObject({ status: 200, body: { state: "ready", percent: 60 } });
      // The reasons are for Steve to explain, not for the page.
      expect(Object.keys(one.body)).toEqual(["state", "percent"]);
    }
    expect(prompts).toHaveLength(1);
    expect((await savedEstimate("m1"))?.points.map((p) => p.lean)).toEqual([2, -1]);
  });

  it("is only for people on the case", async () => {
    expect((await ask(null)).status).toBe(401);
    for (const user of [t.outsider, t.otherClient]) expect((await ask(user)).status).toBe(403);
    expect(prompts).toHaveLength(0);
  });

  it("is worked out again when the evidence changes", async () => {
    await ask(t.client);
    await (await getDb()).run("UPDATE facts SET verification_status = 'attorney_rejected' WHERE id = 'f2'");
    expect((await ask(t.client)).body).toEqual({ state: "insufficient" });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).not.toContain('id="f2"');
  });

  it("never makes up a number when the AI is off, fails or answers with nonsense", async () => {
    for (const bad of [new Error("busy"), {}, null]) {
      answer = bad;
      const failed = await ask(t.client);
      expect(failed.status).toBe(503);
      expect(failed.body.percent).toBeUndefined();
    }
    answer = { points: [{ point: "made-up", lean: 2, helpsClient: ["f1"] }] };
    expect((await ask(t.client)).body).toEqual({ state: "insufficient" });
    vi.stubEnv("AI_PROVIDER", "deterministic");
    expect((await ask(t.client)).status).toBe(503);
  });
});
