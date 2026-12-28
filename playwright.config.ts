import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  globalSetup: "./tests/e2e/mock-ai-setup.ts",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
    // Already answered, so the notice isn't in the way. cookies.spec.ts starts without it.
    storageState: {
      cookies: [
        {
          name: "ja_cookie_choice", value: "needed", domain: "127.0.0.1", path: "/",
          expires: -1, httpOnly: false, secure: false, sameSite: "Lax",
        },
      ],
      origins: [],
    },
  },
  webServer: {
    command: "npx next start -p 3100 -H 127.0.0.1",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      DATA_DIR: "./data-e2e",
      JA_DB_PATH: "./data-e2e/e2e.db",
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "e2e-test-key",
      OPENAI_BASE_URL: "http://127.0.0.1:3101/v1",
      // The mock AI server never rate-limits, so skip production pacing.
      AI_MIN_REQUEST_INTERVAL_MS: "0",
      AI_RETRY_BASE_DELAY_MS: "100",
      // Small per-file limit so the e2e suite can check oversized uploads cheaply.
      UPLOAD_MAX_FILE_MB: "1",
    },
  },
});
