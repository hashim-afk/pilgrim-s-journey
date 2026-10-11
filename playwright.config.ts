import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests for the real app, run against an in-memory fake of the Supabase project (e2e/fake-backend.ts).
 * They never reach the live database. Run with: bun run test:e2e
 * Needs a Chromium that matches @playwright/test (npx playwright install chromium, or PLAYWRIGHT_BROWSERS_PATH).
 */
const PORT = Number(process.env["E2E_PORT"] ?? 5190);

export default defineConfig({
  testDir: "./e2e",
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
    command: `bunx vite dev --port ${PORT} --host 127.0.0.1 --strictPort`,
    url: `http://127.0.0.1:${PORT}/admin`,
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
  },
});
