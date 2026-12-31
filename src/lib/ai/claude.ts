import Anthropic from "@anthropic-ai/sdk";
import type { AnthropicEffort } from "@/lib/domain/runtime-config";
import { AiError, type AiErrorKind } from "./errors";

/** Models that can hand a declined request to another Claude model by themselves. */
const HAS_FALLBACK = /^claude-(?:opus-5(?:-[56])?|sonnet-5-[56]|fable-5(?:-[12])?)$/;
/** Room for thinking and the answer. Only what is used is billed. */
const MAX_TOKENS = 64_000;
/** Past this, trying again would outlast the request that is waiting for it. */
const LONG_MS = 120_000;

/** Turns an SDK error into one of ours, without the request or its content. */
export function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiError("timeout", "The request to Claude timed out.", true);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new AiError("unavailable", "Claude could not be reached.", true);
  }
  if (err instanceof Anthropic.APIError) {
    const status = err.status as number | undefined;
    const headers = err.headers as Headers | undefined;
    const make = (kind: AiErrorKind, message: string, retryable: boolean) =>
      new AiError(kind, `${message} (${status ?? "stream"})`, retryable, status, headers);
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      return make("config", "Anthropic rejected the API key. Check ANTHROPIC_API_KEY.", false);
    }
    if (err instanceof Anthropic.NotFoundError) {
      return make("config", "This API key can't use the configured model. Check ANTHROPIC_MODEL.", false);
    }
    if (err instanceof Anthropic.RateLimitError) {
      return make("rate_limit", "Claude's rate limit was reached.", true);
    }
    if (status === 408) return make("timeout", "The request to Claude timed out.", true);
    if (status === undefined || status >= 500) {
      return make("unavailable", "Claude is temporarily unavailable.", true);
    }
    // The API gives this case no error type of its own.
    if (status === 402 || /credit balance/i.test(err.message)) {
      return make("credit", "The Anthropic account has no usable credit.", false);
    }
    return make("rejected", "Claude did not accept the request.", false);
  }
  if (err instanceof Error && err.name === "AbortError") {
    return new AiError("timeout", "The request to Claude timed out.", true);
  }
  return new AiError("unavailable", "The request to Claude failed.", false);
}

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
    if (!limit.aborted) throw toAiError(err);
    throw timeoutMs > LONG_MS
      ? new AiError("timeout", "Claude took too long to answer.", false)
      : new AiError("timeout", "The request to Claude timed out.", true);
  }

  const stop = res.stop_reason as string | null;
  if (stop === "refusal") throw new AiError("declined", "Claude declined this request.", false);
  if (stop === "max_tokens" || stop === "model_context_window_exceeded") {
    throw new AiError("cut_off", "Claude's answer was cut off before it was finished.", false);
  }
  if (stop === "schema_enforcement_failed") {
    throw new AiError("bad_output", "Claude's answer didn't match the requested format.", true);
  }
  return res.content.map((block) => (block.type === "text" ? block.text : "")).join("") || "{}";
}
