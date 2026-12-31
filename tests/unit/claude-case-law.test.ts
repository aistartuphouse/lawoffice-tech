import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/ui/Markdown";
import type { MatterWorkspace, UserRole } from "@/lib/domain/types";
import { getAiConfig, resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import { asksForCaseLaw, withoutCaseDetails } from "@/lib/legal/courtlistener";
import { generateMatterChatReply } from "@/lib/pipeline/chat-bot";
import { callAiForJson } from "@/lib/pipeline/extractor";
import { claudeEvents } from "../helpers/claude-mock";

const claudeStream = (text: string, stopReason?: string) =>
  new Response(claudeEvents(text, stopReason), { headers: { "content-type": "text/event-stream" } });

const opinion = {
  caseName: "Foo v. Bar &amp; Co.",
  citation: ["65 P.3d 182"],
  court_citation_string: "Haw. App.",
  dateFiled: "2003-01-10",
  absolute_url: "/opinion/6613686/foo-v-bar/",
  opinions: [{ snippet: "Notice and a chance to <mark>cure</mark> were required." }],
};

const workspace = {
  matter: {
    id: "m1", title: "Cascadia Cloud v. Redwood Retail", clientName: "Cascadia Cloud", opposingParty: "Redwood Retail",
    opposingAliases: [], jurisdiction: "California", disputeType: "Contract Dispute", clientSummary: "",
  },
  documents: [], pagesByDocument: {}, facts: [], elements: [], contradictions: [], questions: [], deadlines: [],
} as unknown as MatterWorkspace;

const ENV = ["AI_PROVIDER", "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "ANTHROPIC_EFFORT", "GEMINI_API_KEY", "OPENAI_API_KEY", "COURTLISTENER_API_TOKEN", "AI_MAX_RETRIES"];
const claude: Array<Record<string, any>> = [];
const searches: URL[] = [];
let answers: Response[] = [];
let database: () => Response;

beforeEach(() => {
  for (const name of ENV) vi.stubEnv(name, "");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.stubEnv("COURTLISTENER_API_TOKEN", "test-token");
  vi.stubEnv("AI_MAX_RETRIES", "0");
  vi.spyOn(console, "error").mockImplementation(() => {});
  claude.length = searches.length = 0;
  database = () => Response.json({ results: [opinion] });
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "www.courtlistener.com") {
      searches.push(url);
      return database();
    }
    claude.push(JSON.parse(String(init?.body)));
    return answers.shift()!;
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ask = (userMessage: string, userRole: UserRole = "attorney") =>
  generateMatterChatReply({ workspace, history: [], userMessage, userRole, userId: "u1" });

describe("Claude", () => {
  it("is the default: another key or an unknown setting never sends a case elsewhere", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(resolveEffectiveProvider()).toBe("anthropic");
    vi.stubEnv("GEMINI_API_KEY", "other");
    vi.stubEnv("OPENAI_API_KEY", "other");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(resolveEffectiveProvider()).toBe("deterministic");
    expect(getAiConfig()).toMatchObject({ ready: false, problem: "missing_key" });
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubEnv("AI_PROVIDER", "openai");
    expect(getAiConfig()).toMatchObject({ ready: false, problem: "unsupported_provider" });
    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_MODEL", "gemini-3");
    expect(getAiConfig()).toMatchObject({ ready: false, problem: "invalid_model" });
  });

  it("names a configuration fault without retrying, and keeps case text out of the log", async () => {
    vi.stubEnv("AI_MAX_RETRIES", "3");
    vi.stubEnv("AI_RETRY_BASE_DELAY_MS", "1");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const refuse = (status: number, message: string) =>
      Response.json({ type: "error", error: { type: "x", message } }, { status });
    for (const [status, message, kind] of [
      [401, "invalid x-api-key", "config"],
      [404, "model not found", "config"],
      [400, "Your credit balance is too low", "credit"],
      [400, "prompt SECRET-CASE-TEXT is too long", "rejected"],
    ] as const) {
      claude.length = 0;
      answers = [refuse(status, message)];
      await expect(callAiForJson("anthropic", "SECRET-CASE-TEXT")).rejects.toMatchObject({ kind });
      expect(claude).toHaveLength(1);
    }
    answers = [claudeStream("SECRET-CASE-TEXT is not JSON")];
    await expect(callAiForJson("anthropic", "Question")).rejects.toMatchObject({ kind: "bad_output" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-CASE-TEXT");
  });

  it("streams an answer from the current model with the chosen effort", async () => {
    vi.stubEnv("ANTHROPIC_EFFORT", "high");
    answers = [claudeStream('{"ok":true}')];
    expect(await callAiForJson("anthropic", "Question")).toEqual({ ok: true });
    expect(claude[0]).toMatchObject({
      model: "claude-opus-5-6", stream: true, max_tokens: 64000, output_config: { effort: "high" }, fallbacks: "default",
    });
  });

  it("never passes off a cut-off or declined answer as a whole one", async () => {
    answers = [claudeStream('{"facts":[]}', "max_tokens"), claudeStream("{}", "refusal")];
    await expect(callAiForJson("anthropic", "Question")).rejects.toThrow(/cut off/);
    await expect(callAiForJson("anthropic", "Question")).rejects.toThrow(/declined/);
  });
});

describe("Case law search", () => {
  it("knows a question about the law from one about the case", () => {
    expect(asksForCaseLaw("Find case law on notice and cure")).toBe(true);
    expect(asksForCaseLaw("What have courts held about late notice?")).toBe(true);
    expect(asksForCaseLaw("What is due next on this case?")).toBe(false);
  });

  it("keeps names, amounts and addresses out of a search", () => {
    expect(
      withoutCaseDetails("Redwood Retail failure to pay $38,000.00 notice, cure 2026 a@b.co California", ["Redwood Retail Group Inc."])
    ).toBe("failure to pay notice cure california");
  });

  it("gives Claude the opinions, links them, and removes a citation it made up", async () => {
    answers = [
      claudeStream('{"query":"Cascadia notice and cure before termination California"}'),
      claudeStream('{"reply":"Foo v. Bar & Co., 65 P.3d 182, required notice. See also 999 F.3d 111."}'),
    ];
    const reply = await ask("Find case law on notice and cure");
    expect(searches[0].searchParams.get("q")).toBe("notice and cure before termination california");
    expect(claude[1].messages[0].content).toContain("a chance to cure were required");
    expect(reply.content).toContain("65 P.3d 182, required notice");
    expect(reply.content).not.toContain("999 F.3d 111");
    expect(reply.content).toContain(
      "[Foo v. Bar & Co., 65 P.3d 182 (Haw. App. 2003)](https://www.courtlistener.com/opinion/6613686/foo-v-bar/)"
    );
  });

  it("answers without cases when the database is down, and never searches for a client", async () => {
    database = () => new Response("", { status: 429 });
    answers = [claudeStream('{"query":"waiver of late payment"}'), claudeStream('{"reply":"I could not reach it."}')];
    expect((await ask("Any precedent on waiver?")).content).toBe("I could not reach it.");
    expect(claude[1].messages[0].content).toContain("could not be reached");

    searches.length = 0;
    answers = [claudeStream('{"reply":"Ask your legal team."}')];
    await ask("Any precedent on waiver?", "client");
    expect(searches).toHaveLength(0);
  });

  it("links opinions only, and shows any other address as text", () => {
    const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));
    expect(html("- [Foo, 1 U.S. 1](https://www.courtlistener.com/opinion/1/foo/)")).toContain(
      '<a href="https://www.courtlistener.com/opinion/1/foo/" target="_blank" rel="noreferrer">Foo, 1 U.S. 1</a>'
    );
    expect(html("[x](https://example.com/opinion/1/)")).not.toContain("<a");
    expect(html("[x](javascript:alert(1))")).not.toContain("<a");
  });
});
