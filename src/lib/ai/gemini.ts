import type { GeminiThinkingLevel } from "@/lib/domain/runtime-config";
import { AiError } from "./errors";

/*
 * Gemini, for comparing models on a developer's computer. getAiConfig refuses
 * it everywhere else. One plain request, so testing needs no extra package.
 */

const API = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_TOKENS = 65_536;

interface GeminiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
}

/** Google's own error text can repeat the request, so it is read here and never passed on. */
async function toAiError(res: Response): Promise<AiError> {
  const body = await res.text().catch(() => "");
  const { status, headers } = res;
  const make = (kind: AiError["kind"], message: string, retryable: boolean) =>
    new AiError(kind, `${message} (${status})`, retryable, status, headers);

  if (status === 401 || status === 403 || /API_KEY_INVALID|API key (?:not valid|expired)/i.test(body)) {
    return make("config", "Google rejected the API key. Check GEMINI_API_KEY.", false);
  }
  if (status === 404) return make("config", "This API key can't use the configured model. Check GEMINI_MODEL.", false);
  if (status === 402) return make("credit", "The Google account has no usable credit.", false);
  if (status === 429) return make("rate_limit", "Gemini's rate limit or daily quota was reached.", true);
  if (status === 408 || status === 504) return make("timeout", "The request to Gemini timed out.", true);
  if (status >= 500) return make("unavailable", "Gemini is temporarily unavailable.", true);
  return make("rejected", "Gemini did not accept the request.", false);
}

/** One request to Gemini, returned as text. A blocked or unfinished answer is an error, as with Claude. */
export async function askGemini(params: {
  apiKey: string;
  model: string;
  thinking?: GeminiThinkingLevel;
  prompt: string;
  file?: { mimeType: string; data: string };
  timeoutMs: number;
}): Promise<string> {
  const { apiKey, model, thinking, prompt, file, timeoutMs } = params;
  let body: GeminiResponse;
  try {
    const res = await fetch(`${API}/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: "You output ONLY valid JSON matching the requested schema." }] },
        contents: [{ role: "user", parts: [...(file ? [{ inlineData: file }] : []), { text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          maxOutputTokens: MAX_TOKENS,
          ...(thinking && { thinkingConfig: { thinkingLevel: thinking.toUpperCase() } }),
        },
      }),
    });
    if (!res.ok) throw await toAiError(res);
    body = (await res.json()) as GeminiResponse;
  } catch (err) {
    if (err instanceof AiError) throw err;
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      // Trying a long request again would outlast the page that is waiting for it.
      throw new AiError("timeout", "Gemini took too long to answer.", timeoutMs <= 120_000);
    }
    if (err instanceof SyntaxError) throw new AiError("bad_output", "Gemini's reply could not be read.", true);
    throw new AiError("unavailable", "Gemini could not be reached.", true);
  }

  const answer = body.candidates?.[0];
  if (body.promptFeedback?.blockReason || !answer) {
    throw new AiError("declined", "Gemini declined this request.", false);
  }
  const stop = answer.finishReason;
  if (stop === "MAX_TOKENS" || stop === "CONTINUATION") {
    throw new AiError("cut_off", "Gemini's answer was cut off before it was finished.", false);
  }
  if (stop !== "STOP") throw new AiError("declined", "Gemini stopped before it finished answering.", false);
  return (answer.content?.parts ?? []).map((p) => (p.thought ? "" : (p.text ?? ""))).join("") || "{}";
}
