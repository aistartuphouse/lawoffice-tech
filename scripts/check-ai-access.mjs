/*
 * Checks that the key for the chosen AI_PROVIDER can use the configured model.
 * Reads model information only: no message is sent and nothing is billed.
 *   node --env-file=.env.local scripts/check-ai-access.mjs
 */
import Anthropic from "@anthropic-ai/sdk";

if (process.env.AI_PROVIDER?.trim().toLowerCase() === "gemini") await checkGemini();

async function checkGemini() {
  const key = process.env.GEMINI_API_KEY?.trim();
  const id = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
  if (!key) {
    console.error("GEMINI_API_KEY is not set.");
    process.exit(1);
  }
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(id)}`, {
    headers: { "x-goog-api-key": key },
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (res?.ok) {
    const info = await res.json();
    const answers = info.supportedGenerationMethods?.includes("generateContent");
    console.log(`OK: this key can use ${id}${answers === false ? ", but the model can't answer questions" : ""}.`);
    console.log("This does not show the quota left, or whether the key is on Google's free tier.");
    process.exit(0);
  }
  const reason = !res
    ? "Could not reach Google."
    : res.status === 404
      ? `The key cannot use "${id}". Check GEMINI_MODEL.`
      : [400, 401, 403].includes(res.status)
        ? "The key was rejected. Check GEMINI_API_KEY."
        : `Unexpected error (${res.status}).`;
  console.error(`FAILED: ${reason}`);
  process.exit(1);
}

const model = process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-6";
if (!process.env.ANTHROPIC_API_KEY?.trim()) {
  console.error("ANTHROPIC_API_KEY is not set.");
  process.exit(1);
}

try {
  const info = await new Anthropic({ maxRetries: 1, timeout: 20_000 }).models.retrieve(model);
  console.log(`OK: this key can use ${info.id} (${info.display_name}).`);
  console.log("This does not show whether the account has credit left.");
} catch (err) {
  const reason =
    err instanceof Anthropic.AuthenticationError
      ? "The key was rejected. Create a new one in the Claude Console."
      : err instanceof Anthropic.PermissionDeniedError
        ? "The key does not have permission to read models."
        : err instanceof Anthropic.NotFoundError
          ? `The key cannot use "${model}". Check ANTHROPIC_MODEL.`
          : err instanceof Anthropic.APIConnectionError
            ? "Could not reach api.anthropic.com."
            : `Unexpected error (${err?.status ?? err?.name}).`;
  console.error(`FAILED: ${reason}`);
  process.exit(1);
}
