/**
 * Runs before the Playwright dev server starts (see playwright.config.ts `webServer.command`).
 * Exits with an error – so no server and no test runs – unless the fake Supabase configuration is in place.
 */
import { assertFakeSupabaseEnv } from "./fake-env";

try {
  const url = assertFakeSupabaseEnv(process.env);
  console.log(`[e2e] Supabase is faked at ${url}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
