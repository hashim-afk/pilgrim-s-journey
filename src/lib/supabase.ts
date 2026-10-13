import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { resolveSupabaseTarget } from "./supabase-target";

/** VERCEL_ENV at build time ("production" | "preview" | "development"), set by vite.config.ts; absent elsewhere. */
declare const __DEPLOY_ENV__: string | undefined;

/**
 * Public connection details for the Karwan-e-Hasnat Supabase project.
 * The publishable key is safe to ship to browsers: every table is protected by
 * row-level security, and only emails listed in `admin_emails` can change content.
 * Set VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY to use another project (e.g. staging for a Preview).
 * Without them only Vercel's production build uses the production project; see ./supabase-target.ts.
 */
export const SUPABASE_TARGET = resolveSupabaseTarget({
  url: import.meta.env["VITE_SUPABASE_URL"],
  key: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  deployEnv: typeof __DEPLOY_ENV__ === "undefined" ? "" : __DEPLOY_ENV__,
});
export const SUPABASE_URL: string = SUPABASE_TARGET.url;
export const SUPABASE_PUBLISHABLE_KEY: string = SUPABASE_TARGET.key;
if (SUPABASE_TARGET.source === "blocked") console.error(`[supabase] ${SUPABASE_TARGET.problem}`);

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
  });
  return browserClient;
}

export const GALLERY_BUCKET = "gallery";
