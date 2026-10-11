/**
 * The fake Supabase connection the browser tests run with (audit 2026-10-12, Playwright isolation).
 *
 * The dev server started by Playwright gets these values as VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY,
 * so the app – in the browser *and* in the server-side first page load – talks to a host that doesn't exist
 * (`.invalid` never resolves, RFC 6761). In the browser, e2e/fake-backend.ts answers that host; on the server the
 * request simply fails and the page falls back to its built-in content. Nothing can reach the live project.
 *
 * Kept free of Playwright imports so the guard can run before the dev server starts and in unit tests.
 */
export const PRODUCTION_REF = "fnkuzeheqyewmvuutoaw";
export const PRODUCTION_ORIGIN = `https://${PRODUCTION_REF}.supabase.co`;

export const FAKE_SUPABASE_URL = "https://e2e-fake-supabase.invalid";
export const FAKE_SUPABASE_KEY = "sb_publishable_e2e_fake_key_not_valid_anywhere";

/** Refuses to start the test server unless it is configured for the fake backend. Returns the URL when safe. */
export function assertFakeSupabaseEnv(env: Record<string, string | undefined>): string {
  const url = env["VITE_SUPABASE_URL"];
  const key = env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key)
    throw new Error(
      "E2E safety stop: VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are not set. Without them the app " +
        "falls back to the live Supabase project. Run the browser tests with `bun run test:e2e` (playwright.config.ts sets them).",
    );
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`E2E safety stop: VITE_SUPABASE_URL is not a URL (${url}).`);
  }
  if (url.includes(PRODUCTION_REF) || !host.endsWith(".invalid"))
    throw new Error(
      `E2E safety stop: VITE_SUPABASE_URL must be the fake host (*.invalid), not ${url}. ` +
        "Browser tests write data and must never run against a real Supabase project.",
    );
  if (key !== FAKE_SUPABASE_KEY)
    throw new Error("E2E safety stop: VITE_SUPABASE_PUBLISHABLE_KEY must be the fake test key.");
  return url;
}
