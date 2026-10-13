/**
 * Runs before each guard test server starts (see playwright.config.ts). Exits with an error – so the server never
 * starts – unless its Supabase configuration is incomplete and can only point at the fake host.
 */
import { assertGuardEnv } from "./fake-env";

try {
  console.log(`[e2e] guard test server: ${assertGuardEnv(process.env)} Supabase configuration`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
