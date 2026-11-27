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

/**
 * Safety-fix browser tests (2026-10-13): two extra dev servers started WITHOUT a complete Supabase configuration, to
 * check that the app then connects to nothing (src/lib/supabase-target.ts) instead of the live project.
 * Started by playwright.guard.config.ts, separately from the main suite.
 * - "configured": the normal fake settings, as a control (checked with assertFakeSupabaseEnv).
 * - "unconfigured": neither setting.
 * - "url-only": only VITE_SUPABASE_URL (the fake host), no key.
 * VERCEL_ENV is forced empty, so neither counts as a production build.
 */
export const E2E_BASE_PORT = Number(process.env["E2E_PORT"] ?? 5190);
export const GUARD_SERVERS = {
  /** Control: the normal, complete fake configuration. */
  configured: {
    port: E2E_BASE_PORT + 3,
    env: {
      VITE_SUPABASE_URL: FAKE_SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: FAKE_SUPABASE_KEY,
      VERCEL_ENV: "",
    },
  },
  unconfigured: {
    port: E2E_BASE_PORT + 1,
    env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_PUBLISHABLE_KEY: "", VERCEL_ENV: "" },
  },
  urlOnly: {
    port: E2E_BASE_PORT + 2,
    env: {
      VITE_SUPABASE_URL: FAKE_SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: "",
      VERCEL_ENV: "",
    },
  },
} as const;

/** Refuses to start a guard test server unless its configuration is incomplete and can only point at the fake host. */
export function assertGuardEnv(env: Record<string, string | undefined>): string {
  const url = env["VITE_SUPABASE_URL"] ?? "";
  const key = env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "";
  if ((env["VERCEL_ENV"] ?? "") !== "")
    throw new Error(
      "E2E safety stop: guard test servers must run with VERCEL_ENV empty (not a production build).",
    );
  if (url && key)
    throw new Error(
      "E2E safety stop: a guard test server must not have a complete Supabase configuration.",
    );
  if (url && (url.includes(PRODUCTION_REF) || !new URL(url).hostname.endsWith(".invalid")))
    throw new Error(
      `E2E safety stop: VITE_SUPABASE_URL may only be empty or the fake host, not ${url}.`,
    );
  if (key && key !== FAKE_SUPABASE_KEY)
    throw new Error(
      "E2E safety stop: VITE_SUPABASE_PUBLISHABLE_KEY may only be empty or the fake test key.",
    );
  return url ? "url-only" : key ? "key-only" : "unconfigured";
}
