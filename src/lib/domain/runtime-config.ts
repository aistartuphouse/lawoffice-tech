import type { ActiveProviderId } from "./types";

// AI settings come only from server environment variables (.env).
// There is intentionally no way to change them at runtime from the web app.
const DEFAULT_MODEL = "claude-opus-5-6";
const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const GEMINI_LEVELS = ["minimal", "low", "medium", "high", "xhigh"] as const;

export type AnthropicEffort = (typeof EFFORTS)[number];
export type GeminiThinkingLevel = (typeof GEMINI_LEVELS)[number];

export type AiConfigProblem = "off" | "missing_key" | "unsupported_provider" | "invalid_model" | "testing_only";

export type AiConfig =
  | { ready: true; provider: "anthropic"; apiKey: string; model: string; effort?: AnthropicEffort }
  | { ready: true; provider: "gemini"; apiKey: string; model: string; thinking?: GeminiThinkingLevel }
  | { ready: false; problem: AiConfigProblem; message: string };

/**
 * Reads the AI settings. Claude is the provider. Gemini answers only when
 * AI_PROVIDER names it, and only under `npm run dev`: a real case must never
 * reach it by accident, and Google may read what is sent on its free tier. A
 * missing key turns AI off and says why. It never switches to the other one.
 */
export function getAiConfig(): AiConfig {
  const provider = (process.env.AI_PROVIDER?.trim() || "anthropic").toLowerCase();
  const no = (problem: AiConfigProblem, message: string): AiConfig => ({ ready: false, problem, message });

  if (provider === "deterministic") {
    return no("off", 'AI is turned off (AI_PROVIDER is "deterministic").');
  }
  if (provider === "gemini") return geminiConfig(no);
  if (provider !== "anthropic" && provider !== "auto") {
    return no(
      "unsupported_provider",
      `AI_PROVIDER is "${provider}", which is not supported. Set it to "anthropic", or "gemini" for testing.`
    );
  }
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return no("missing_key", "ANTHROPIC_API_KEY is not set.");

  const model = process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL;
  if (!/^claude-[a-z0-9-]+$/.test(model)) {
    return no("invalid_model", "ANTHROPIC_MODEL is not a Claude model ID.");
  }
  return { ready: true, provider: "anthropic", apiKey, model, effort: readChoice("ANTHROPIC_EFFORT", EFFORTS) };
}

function geminiConfig(no: (problem: AiConfigProblem, message: string) => AiConfig): AiConfig {
  if (process.env.NODE_ENV === "production") {
    return no("testing_only", 'AI_PROVIDER is "gemini", which works only while testing with npm run dev. Set it to "anthropic".');
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return no("missing_key", "GEMINI_API_KEY is not set.");
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  if (!/^gemini-[a-z0-9.-]+$/.test(model)) {
    return no("invalid_model", "GEMINI_MODEL is not a Gemini model ID.");
  }
  return { ready: true, provider: "gemini", apiKey, model, thinking: readChoice("GEMINI_THINKING_LEVEL", GEMINI_LEVELS) };
}

function readChoice<T extends string>(name: string, allowed: readonly T[]): T | undefined {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return undefined;
  const choice = allowed.find((a) => a === raw);
  if (!choice) console.warn(`[runtime-config] Ignoring ${name}. Allowed: ${allowed.join(", ")}`);
  return choice;
}

let lastProblem: AiConfigProblem | undefined;

export function resolveEffectiveProvider(): ActiveProviderId {
  const config = getAiConfig();
  if (config.ready) {
    lastProblem = undefined;
    return config.provider;
  }
  // Once per problem, so a busy server's log isn't filled with it.
  if (config.problem !== lastProblem && config.problem !== "off") {
    console.warn(`[runtime-config] AI is unavailable: ${config.message}`);
  }
  lastProblem = config.problem;
  return "deterministic";
}
