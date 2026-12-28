import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/ui/Markdown";
import type { MatterWorkspace, UserRole } from "@/lib/domain/types";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import { asksForCaseLaw, withoutCaseDetails } from "@/lib/legal/courtlistener";
import { generateMatterChatReply } from "@/lib/pipeline/chat-bot";
import { callAiForJson } from "@/lib/pipeline/extractor";

/** What Claude streams back for one answer. */
function claudeStream(text: string, stopReason = "end_turn"): Response {
  const events: Array<Record<string, unknown>> = [
    {
      type: "message_start",
      message: {
        id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-6", content: [],
        stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 9 } },
    { type: "message_stop" },
  ];
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}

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
  it("is used first whenever it has a key", () => {
    vi.stubEnv("GEMINI_API_KEY", "other");
    expect(resolveEffectiveProvider()).toBe("anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(resolveEffectiveProvider()).toBe("gemini");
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
