import type { AIProviderName, ActiveProviderId } from "./types";

// AI provider settings come only from server environment variables (.env).
// There is intentionally no way to change them at runtime from the web app.
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";
const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";

export function getEffectiveKeys() {
  return {
    gemini: process.env.GEMINI_API_KEY?.trim() || "",
    openai: process.env.OPENAI_API_KEY?.trim() || "",
    anthropic: process.env.ANTHROPIC_API_KEY?.trim() || "",
    models: {
      gemini: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      openai: process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
      anthropic: process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
    },
    preferredProvider: (process.env.AI_PROVIDER?.trim() || "auto") as AIProviderName,
  };
}

const ANTHROPIC_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const OPENAI_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const GEMINI_LEVELS = ["minimal", "low", "medium", "high"] as const;

export type AnthropicEffort = (typeof ANTHROPIC_EFFORTS)[number];
export type OpenAiReasoningEffort = (typeof OPENAI_EFFORTS)[number];
export type GeminiThinkingLevel = (typeof GEMINI_LEVELS)[number];

function readChoice<T extends string>(
  name: string,
  allowed: readonly T[]
): T | undefined {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return undefined;
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  console.warn(
    `[runtime-config] Ignoring ${name}="${raw}". Allowed: ${allowed.join(", ")}`
  );
  return undefined;
}

/**
 * Thinking depth per provider, from .env. Unset means "send nothing" and the
 * model uses its own default.
 */
export function getThinkingSettings() {
  return {
    anthropicEffort: readChoice<AnthropicEffort>("ANTHROPIC_EFFORT", ANTHROPIC_EFFORTS),
    openaiReasoningEffort: readChoice<OpenAiReasoningEffort>(
      "OPENAI_REASONING_EFFORT",
      OPENAI_EFFORTS
    ),
    geminiThinkingLevel: readChoice<GeminiThinkingLevel>(
      "GEMINI_THINKING_LEVEL",
      GEMINI_LEVELS
    ),
  };
}

export function resolveEffectiveProvider(): ActiveProviderId {
  const keys = getEffectiveKeys();
  const pref = keys.preferredProvider;

  if (pref === "deterministic") return "deterministic";
  if (pref === "gemini" && keys.gemini) return "gemini";
  if (pref === "openai" && keys.openai) return "openai";
  if (pref === "anthropic" && keys.anthropic) return "anthropic";

  if (keys.gemini) return "gemini";
  if (keys.openai) return "openai";
  if (keys.anthropic) return "anthropic";
  return "deterministic";
}
