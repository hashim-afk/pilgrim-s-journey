import { defineConfig, devices } from "@playwright/test";
import { GUARD_SERVERS, assertFakeSupabaseEnv, assertGuardEnv } from "./e2e/fake-env";

/**
 * Safety-fix browser tests (2026-10-13): the app must connect to nothing – never to the live Supabase project – when a
 * non-production build has an incomplete Supabase configuration (src/lib/supabase-target.ts).
 * Run with: bun run test:e2e (after the main suite), or: bunx playwright test -c playwright.guard.config.ts
 *
 * Kept apart from playwright.config.ts so its extra dev servers don't slow the main suite down.
 * - Every server is checked before it starts: the control with assertFakeSupabaseEnv, the others with
 *   assertGuardEnv (incomplete, and only empty or fake values; VERCEL_ENV empty).
 * - In the browser, requests to any real *.supabase.co host are blocked and fail the test (e2e/test.ts).
 */
assertFakeSupabaseEnv(GUARD_SERVERS.configured.env);
assertGuardEnv(GUARD_SERVERS.unconfigured.env);
assertGuardEnv(GUARD_SERVERS.urlOnly.env);

const server = (s: (typeof GUARD_SERVERS)[keyof typeof GUARD_SERVERS], check: string) => ({
  command: `bun ${check} && bunx vite dev --port ${s.port} --host 127.0.0.1 --strictPort`,
  url: `http://127.0.0.1:${s.port}/admin`,
  reuseExistingServer: false,
  timeout: 120_000,
  env: s.env,
});

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["**/supabase-guard.spec.ts"],
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env["CI"] ? 2 : 3,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${GUARD_SERVERS.configured.port}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: [
    server(GUARD_SERVERS.configured, "e2e/assert-fake-env.ts"),
    server(GUARD_SERVERS.unconfigured, "e2e/assert-guard-env.ts"),
    server(GUARD_SERVERS.urlOnly, "e2e/assert-guard-env.ts"),
  ],
});
