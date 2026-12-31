/**
 * Process-wide concurrency cap and per-task retry policy for AI API requests.
 *
 * Goals:
 *  - Cap simultaneous in-flight requests to AI_MAX_CONCURRENT_REQUESTS (default 5)
 *    so large multi-file uploads process quickly in parallel without overwhelming
 *    the API or stalling behind a single slow task.
 *  - When a server or rate-limit error occurs, ONLY that failing task waits a short
 *    delay and retries up to AI_MAX_RETRIES times, logging retries to the console.
 *  - Non-retryable errors fail fast without wasting retry attempts.
 */

import { AiError } from "@/lib/ai/errors";

export interface AiRequestSettings {
  maxConcurrent: number;
  minIntervalMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  retryMaxDelayMs: number;
}

function readInt(name: string, fallback: number, min: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

export function getAiRequestSettings(): AiRequestSettings {
  return {
    maxConcurrent: readInt("AI_MAX_CONCURRENT_REQUESTS", 5, 1),
    minIntervalMs: readInt("AI_MIN_REQUEST_INTERVAL_MS", 0, 0),
    maxRetries: readInt("AI_MAX_RETRIES", 4, 0),
    retryBaseDelayMs: readInt("AI_RETRY_BASE_DELAY_MS", 1500, 0),
    retryMaxDelayMs: readInt("AI_RETRY_MAX_DELAY_MS", 15000, 0),
  };
}

interface ThrottleState {
  active: number;
  waiters: Array<() => void>;
  nextStartAt: number;
}

// Stored on globalThis so Next.js hot reloads don't create a second gate.
const globalForThrottle = globalThis as unknown as {
  __jaAiThrottle?: ThrottleState;
};

function getState(): ThrottleState {
  if (!globalForThrottle.__jaAiThrottle) {
    globalForThrottle.__jaAiThrottle = {
      active: 0,
      waiters: [],
      nextStartAt: 0,
    };
  }
  return globalForThrottle.__jaAiThrottle;
}

const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve();

async function acquireSlot(settings: AiRequestSettings): Promise<void> {
  const s = getState();
  while (s.active >= settings.maxConcurrent) {
    await new Promise<void>((resolve) => s.waiters.push(resolve));
  }
  s.active++;
  if (settings.minIntervalMs <= 0) return;

  // Optional start spacing when explicitly configured via AI_MIN_REQUEST_INTERVAL_MS.
  for (;;) {
    const now = Date.now();
    const startAt = Math.max(now, s.nextStartAt);
    if (startAt <= now) {
      s.nextStartAt = now + settings.minIntervalMs;
      return;
    }
    await sleep(startAt - now);
  }
}

function releaseSlot(): void {
  const s = getState();
  s.active = Math.max(0, s.active - 1);
  s.waiters.shift()?.();
}

function getStatus(err: unknown): number | undefined {
  if (err && typeof err === "object" && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

function getHeader(err: unknown, name: string): string | undefined {
  if (!err || typeof err !== "object" || !("headers" in err)) return undefined;
  const headers = (err as { headers?: unknown }).headers;
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? undefined;
  }
  const value = (headers as Record<string, unknown>)[name];
  return typeof value === "string" ? value : undefined;
}

/** Server-requested wait, from the `retry-after` header, in ms. */
export function getRetryAfterMs(err: unknown): number | undefined {
  const raw = getHeader(err, "retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(raw);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return undefined;
}

const RETRYABLE_STATUSES = new Set([408, 429]);

export function isRetryableAiError(err: unknown): boolean {
  if (err instanceof AiError) return err.retryable;
  const status = getStatus(err);
  if (status !== undefined) {
    return RETRYABLE_STATUSES.has(status) || (status >= 500 && status <= 599);
  }
  if (err && typeof err === "object" && "name" in err && err.name === "AbortError") {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err || "");
  return /\b(408|429|500|502|503|504|529)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|deadline exceeded|high demand|overloaded|rate.?limit|server error|internal error|timeout|timed out|ECONNRESET|ETIMEDOUT|ECONNREFUSED|fetch failed|socket hang up/i.test(
    msg
  );
}

/** Only our own wording is logged. A provider's error text can echo case material. */
function logText(err: unknown): string {
  if (err instanceof AiError) return `${err.kind}: ${err.message}`;
  return err instanceof Error ? err.name : "unknown error";
}

/** Exponential backoff with jitter, never shorter than the server's retry-after. */
export function computeRetryDelayMs(
  attempt: number,
  err: unknown,
  settings: AiRequestSettings,
  random: () => number = Math.random
): number {
  const exp = Math.min(
    settings.retryMaxDelayMs,
    settings.retryBaseDelayMs * 2 ** attempt
  );
  // Jitter between 50% and 100% of the exponential delay so parallel
  // callers don't retry in lockstep.
  const jittered = Math.round(exp * (0.5 + random() * 0.5));
  const retryAfter = getRetryAfterMs(err);
  return retryAfter !== undefined ? Math.max(jittered, retryAfter) : jittered;
}

/**
 * Run one AI request through the global gate, retrying transient failures.
 * `label` is used only for log lines.
 */
export async function runAiRequest<T>(
  fn: () => Promise<T>,
  label = "AI request"
): Promise<T> {
  const settings = getAiRequestSettings();
  for (let attempt = 0; ; attempt++) {
    await acquireSlot(settings);
    let delay: number;
    try {
      return await fn();
    } catch (err) {
      if (attempt >= settings.maxRetries || !isRetryableAiError(err)) {
        console.error(
          `[ai-throttle] ${label} failed after ${attempt} retry attempt(s):`,
          logText(err)
        );
        throw err;
      }
      delay = computeRetryDelayMs(attempt, err, settings);
      console.warn(
        `[ai-throttle] ${label} failed (${getStatus(err) ?? "server/network"}); retry ${
          attempt + 1
        }/${settings.maxRetries} in ${delay}ms`,
        logText(err)
      );
    } finally {
      // Release the concurrency slot before sleeping so other healthy tasks
      // continue making progress while only this task waits to retry.
      releaseSlot();
    }
    await sleep(delay);
  }
}
