import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askGemini } from "@/lib/ai/gemini";
import { getAiConfig, resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import { callAiForJson } from "@/lib/pipeline/extractor";

const sent: Array<{ url: string; headers: Headers; body: any }> = [];
let answers: Response[] = [];
const reply = (finishReason: string, ...parts: object[]) =>
  Response.json({ candidates: [{ finishReason, content: { parts } }] });

beforeEach(() => {
  for (const name of ["ANTHROPIC_MODEL", "GEMINI_MODEL", "GEMINI_THINKING_LEVEL"]) vi.stubEnv(name, "");
  vi.stubEnv("AI_PROVIDER", "gemini");
  vi.stubEnv("GEMINI_API_KEY", "google-test-key");
  vi.stubEnv("ANTHROPIC_API_KEY", "claude-test-key");
  vi.stubEnv("AI_MAX_RETRIES", "0");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  sent.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    return answers.shift()!;
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Gemini, for testing", () => {
  it("answers only when it is chosen by name", async () => {
    expect(resolveEffectiveProvider()).toBe("gemini");
    for (const other of ["", "auto", "anthropic"]) {
      vi.stubEnv("AI_PROVIDER", other);
      expect(resolveEffectiveProvider()).toBe("anthropic");
    }
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(resolveEffectiveProvider()).toBe("deterministic");
  });

  it("is refused in a built app, before anything is sent", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(getAiConfig()).toMatchObject({ ready: false, problem: "testing_only" });
    expect(resolveEffectiveProvider()).toBe("deterministic");
    await expect(callAiForJson("gemini", "Question")).rejects.toMatchObject({ kind: "config" });
    expect(sent).toHaveLength(0);
  });

  it("says what is missing, and doesn't use Claude instead", () => {
    vi.stubEnv("GEMINI_MODEL", "claude-opus-5-6");
    expect(getAiConfig()).toMatchObject({ ready: false, problem: "invalid_model" });
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(getAiConfig()).toMatchObject({ ready: false, problem: "missing_key" });
    expect(resolveEffectiveProvider()).toBe("deterministic");
  });

  it("sends the chosen model and thinking level, keeps the key out of the address and leaves out the model's thoughts", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-3.6-flash");
    vi.stubEnv("GEMINI_THINKING_LEVEL", "low");
    answers = [reply("STOP", { text: "thinking {", thought: true }, { text: '{"ok":' }, { text: "true}" })];
    expect(await callAiForJson("gemini", "Question")).toEqual({ ok: true });
    expect(sent[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent");
    expect(sent[0].headers.get("x-goog-api-key")).toBe("google-test-key");
    expect(sent[0].body).toMatchObject({
      contents: [{ role: "user", parts: [{ text: "Question" }] }],
      generationConfig: { responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "LOW" } },
    });
  });

  it("sends a file with the question", async () => {
    answers = [reply("STOP", { text: "{}" })];
    const file = { mimeType: "application/pdf", data: "JVBERi0=" };
    await askGemini({ apiKey: "k", model: "gemini-3.8-flash", prompt: "Read this", file, timeoutMs: 1000 });
    expect(sent[0].body.contents[0].parts).toEqual([{ inlineData: file }, { text: "Read this" }]);
    expect(sent[0].body.generationConfig).not.toHaveProperty("thinkingConfig");
  });

  it("treats a blocked or unfinished answer as a failure, never as a result", async () => {
    for (const [answer, kind] of [
      [reply("MAX_TOKENS", { text: '{"facts":[]}' }), "cut_off"],
      [reply("SAFETY", { text: "{}" }), "declined"],
      [Response.json({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } }), "declined"],
    ] as const) {
      answers = [answer];
      await expect(callAiForJson("gemini", "Question")).rejects.toMatchObject({ kind });
    }
  });

  it("names the fault, tries again only when that can help, and logs no case text", async () => {
    vi.stubEnv("AI_MAX_RETRIES", "1");
    vi.stubEnv("AI_RETRY_BASE_DELAY_MS", "1");
    const refuse = (status: number, message: string) => Response.json({ error: { message } }, { status });
    for (const [status, message, kind, tries] of [
      [400, "API key not valid. Please pass a valid API key.", "config", 1],
      [403, "SECRET-CASE-TEXT", "config", 1],
      [404, "model not found", "config", 1],
      [400, "SECRET-CASE-TEXT is malformed", "rejected", 1],
      [429, "quota", "rate_limit", 2],
      [503, "overloaded", "unavailable", 2],
    ] as const) {
      sent.length = 0;
      answers = [refuse(status, message), refuse(status, message)];
      await expect(callAiForJson("gemini", "SECRET-CASE-TEXT")).rejects.toMatchObject({ kind });
      expect(sent).toHaveLength(tries);
      expect(sent.every((s) => s.url.includes("googleapis.com"))).toBe(true);
    }
    const logged = JSON.stringify([vi.mocked(console.error).mock.calls, vi.mocked(console.warn).mock.calls]);
    expect(logged).not.toContain("SECRET-CASE-TEXT");
    expect(logged).not.toContain("google-test-key");
  });
});
