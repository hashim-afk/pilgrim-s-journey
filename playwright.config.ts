import { defineConfig, devices } from "@playwright/test";
import { FAKE_SUPABASE_KEY, FAKE_SUPABASE_URL, assertFakeSupabaseEnv } from "./e2e/fake-env";

/**
 * Browser tests for the real app, run against an in-memory fake of the Supabase project (e2e/fake-backend.ts).
 * Run with: bun run test:e2e
 * Needs a Chromium that matches @playwright/test (npx playwright install chromium, or PLAYWRIGHT_BROWSERS_PATH).
 *
 * Isolation (audit 2026-10-12): the tests record payments, approve quotes and delete pictures, so they only ever
 * run against a dev server that this config starts itself, on 127.0.0.1, with VITE_SUPABASE_URL pointing at a
 * host that doesn't exist. Never point them at a Vercel preview or the live site.
 * - The server is never reused: a server started by hand might be connected to the live project.
 * - `e2e/assert-fake-env.ts` runs first and refuses to start the server without the fake settings.
 * - In the browser, requests to any real *.supabase.co host are blocked and fail the test (e2e/test.ts).
 */
const PORT = Number(process.env["E2E_PORT"] ?? 5190);
const fakeEnv = {
  VITE_SUPABASE_URL: FAKE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: FAKE_SUPABASE_KEY,
};
assertFakeSupabaseEnv(fakeEnv);

export default defineConfig({
  testDir: "./e2e",
  // The "not connected" safety tests need servers without a complete configuration: playwright.guard.config.ts.
  testIgnore: ["**/supabase-guard.spec.ts"],
  // Runs after the dev server is up and before any test: compiles every page once (see e2e/warm-up.ts).
  globalSetup: "./e2e/warm-up.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env["CI"] ? 2 : 4,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: `bun e2e/assert-fake-env.ts && bunx vite dev --port ${PORT} --host 127.0.0.1 --strictPort`,
    url: `http://127.0.0.1:${PORT}/admin`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: fakeEnv,
  },
});
