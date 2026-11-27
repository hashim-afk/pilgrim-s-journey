import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-config";
import { ADMIN_DEMO, demoFetch } from "../demo/admin-demo";

/**
 * The Supabase client (used by /admin and the enquiry form). The connection details live in ./supabase-config.ts,
 * which doesn't load the client library, so public pages that only need them stay small; they are re-exported here
 * so existing imports keep working.
 */
export {
  GALLERY_BUCKET,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_TARGET,
  SUPABASE_URL,
} from "./supabase-config";

let browserClient: SupabaseClient | undefined;

/** Browser client with a persisted login session (used by /admin and the enquiry form). */
export function getSupabase(): SupabaseClient {
  if (typeof window === "undefined") {
    return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  browserClient ??= createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "kh-admin-auth" },
    // DEMO BRANCH ONLY: answered in the browser, never by a real database.
    ...(ADMIN_DEMO ? { global: { fetch: demoFetch } } : {}),
  });
  return browserClient;
}
