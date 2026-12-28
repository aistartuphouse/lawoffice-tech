import Anthropic from "@anthropic-ai/sdk";
import type { AnthropicEffort } from "@/lib/domain/runtime-config";

/** Models that can hand a declined request to another Claude model by themselves. */
const HAS_FALLBACK = /^claude-(?:opus-5(?:-[56])?|sonnet-5-[56]|fable-5(?:-[12])?)$/;
/** Room for thinking and the answer. Only what is used is billed. */
const MAX_TOKENS = 64_000;
/** Past this, trying again would outlast the request that is waiting for it. */
const LONG_MS = 120_000;

/**
 * One request to Claude, returned as text. Streamed, so a long answer never
 * hits a connection limit. An answer that was cut off or declined is an error:
 * half a case analysis must never be saved as a whole one.
 */
export async function askClaude(params: {
  apiKey: string;
  model: string;
  effort?: AnthropicEffort;
  content: string | Anthropic.Beta.BetaContentBlockParam[];
  timeoutMs: number;
}): Promise<string> {
  const { apiKey, model, effort, content, timeoutMs } = params;
  // Retries are handled once, in runAiRequest.
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: timeoutMs });
  const limit = AbortSignal.timeout(timeoutMs);

  let res: Anthropic.Beta.BetaMessage;
  try {
    res = await client.beta.messages
      .stream(
        {
          model,
          max_tokens: MAX_TOKENS,
          system: "You output ONLY valid JSON matching the requested schema.",
          messages: [{ role: "user", content }],
          ...(effort && { output_config: { effort } }),
          ...(HAS_FALLBACK.test(model) && {
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default" as const,
          }),
        },
        { signal: limit }
      )
      .finalMessage();
  } catch (err) {
    if (!limit.aborted) throw err;
    throw new Error(timeoutMs > LONG_MS ? "Claude took too long to answer." : "The request to Claude timed out.");
  }

  if (res.stop_reason === "refusal") throw new Error("Claude declined this request.");
  if (res.stop_reason === "max_tokens" || res.stop_reason === "model_context_window_exceeded") {
    throw new Error("Claude's answer was cut off before it was finished.");
  }
  return res.content.map((block) => (block.type === "text" ? block.text : "")).join("") || "{}";
}
