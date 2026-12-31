import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeRetryDelayMs,
  getAiRequestSettings,
  getRetryAfterMs,
  isRetryableAiError,
  runAiRequest,
} from "@/lib/pipeline/ai-throttle";

const ENV_KEYS = [
  "AI_MAX_CONCURRENT_REQUESTS",
  "AI_MIN_REQUEST_INTERVAL_MS",
  "AI_MAX_RETRIES",
  "AI_RETRY_BASE_DELAY_MS",
  "AI_RETRY_MAX_DELAY_MS",
];

function apiError(status: number, headers?: Record<string, string>) {
  return Object.assign(new Error(`HTTP ${status}`), {
    status,
    headers: headers ? new Headers(headers) : undefined,
  });
}

beforeEach(() => {
  delete (globalThis as { __jaAiThrottle?: unknown }).__jaAiThrottle;
  for (const k of ENV_KEYS) delete process.env[k];
});

afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
});

describe("ai-throttle settings", () => {
  it("defaults to bounded concurrency (5) with short retry delays", () => {
    expect(getAiRequestSettings()).toMatchObject({
      maxConcurrent: 5,
      minIntervalMs: 0,
      maxRetries: 4,
      retryBaseDelayMs: 1500,
      retryMaxDelayMs: 15000,
    });
  });

  it("reads values with trailing .env comments and ignores invalid ones", () => {
    process.env.AI_MAX_CONCURRENT_REQUESTS = "3    # note";
    process.env.AI_MIN_REQUEST_INTERVAL_MS = "abc";
    const s = getAiRequestSettings();
    expect(s.maxConcurrent).toBe(3);
    expect(s.minIntervalMs).toBe(0);
  });
});

describe("error classification", () => {
  it("retries busy, overloaded and server 5xx errors but not bad requests", () => {
    for (const status of [408, 429, 500, 502, 503, 504, 520, 529]) {
      expect(isRetryableAiError(apiError(status))).toBe(true);
    }
    for (const status of [400, 401, 403, 404]) {
      expect(isRetryableAiError(apiError(status))).toBe(false);
    }
    expect(isRetryableAiError(new Error("The model is experiencing high demand"))).toBe(true);
    expect(isRetryableAiError(new Error("Invalid JSON schema"))).toBe(false);
  });

  it("honors the server's retry-after header", () => {
    expect(getRetryAfterMs(apiError(429, { "retry-after": "30" }))).toBe(30000);
    const settings = { ...getAiRequestSettings(), retryBaseDelayMs: 1000 };
    const delay = computeRetryDelayMs(0, apiError(429, { "retry-after": "30" }), settings, () => 0);
    expect(delay).toBe(30000);
  });

  it("backs off exponentially up to the cap", () => {
    const settings = {
      ...getAiRequestSettings(),
      retryBaseDelayMs: 1000,
      retryMaxDelayMs: 5000,
    };
    const one = () => 1; // no jitter reduction
    expect(computeRetryDelayMs(0, apiError(503), settings, one)).toBe(1000);
    expect(computeRetryDelayMs(1, apiError(503), settings, one)).toBe(2000);
    expect(computeRetryDelayMs(5, apiError(503), settings, one)).toBe(5000);
  });
});

describe("runAiRequest", () => {
  it("retries transient failures and then succeeds", async () => {
    process.env.AI_MIN_REQUEST_INTERVAL_MS = "0";
    process.env.AI_RETRY_BASE_DELAY_MS = "1";
    let calls = 0;
    const result = await runAiRequest(async () => {
      calls++;
      if (calls < 3) throw apiError(529);
      return "ok";
    });
    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  it("does not retry non-retryable errors", async () => {
    process.env.AI_MIN_REQUEST_INTERVAL_MS = "0";
    let calls = 0;
    await expect(
      runAiRequest(async () => {
        calls++;
        throw apiError(400);
      })
    ).rejects.toThrow("HTTP 400");
    expect(calls).toBe(1);
  });

  it("stops after AI_MAX_RETRIES", async () => {
    process.env.AI_MIN_REQUEST_INTERVAL_MS = "0";
    process.env.AI_RETRY_BASE_DELAY_MS = "1";
    process.env.AI_MAX_RETRIES = "2";
    let calls = 0;
    await expect(
      runAiRequest(async () => {
        calls++;
        throw apiError(503);
      })
    ).rejects.toThrow("HTTP 503");
    expect(calls).toBe(3);
  });

  it("runs only one request at a time and spaces their starts", async () => {
    process.env.AI_MAX_CONCURRENT_REQUESTS = "1";
    process.env.AI_MIN_REQUEST_INTERVAL_MS = "50";
    let inFlight = 0;
    let maxInFlight = 0;
    const starts: number[] = [];
    const task = () =>
      runAiRequest(async () => {
        starts.push(Date.now());
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 10));
        inFlight--;
        return true;
      });
    await Promise.all([task(), task(), task()]);
    expect(maxInFlight).toBe(1);
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(45);
    }
  });

  it("caps parallel batches at AI_MAX_CONCURRENT_REQUESTS and lets healthy tasks run while one retries", async () => {
    process.env.AI_MAX_CONCURRENT_REQUESTS = "3";
    process.env.AI_MIN_REQUEST_INTERVAL_MS = "0";
    process.env.AI_RETRY_BASE_DELAY_MS = "400";
    process.env.AI_RETRY_MAX_DELAY_MS = "400";
    process.env.AI_MAX_RETRIES = "1";

    let inFlight = 0;
    let maxInFlight = 0;
    let failingAttempts = 0;
    let fastFinishedAt = 0;
    let retriedFinishedAt = 0;

    const runFast = () =>
      runAiRequest(async () => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight--;
        fastFinishedAt = Date.now();
        return "fast";
      });

    const runFlaky = runAiRequest(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      failingAttempts++;
      if (failingAttempts === 1) {
        inFlight--;
        throw apiError(503);
      }
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      retriedFinishedAt = Date.now();
      return "recovered";
    }, "flaky doc");

    const results = await Promise.all([
      runFlaky,
      runFast(),
      runFast(),
      runFast(),
      runFast(),
    ]);

    expect(results[0]).toBe("recovered");
    expect(failingAttempts).toBe(2);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(fastFinishedAt).toBeLessThanOrEqual(retriedFinishedAt);
  });
});
