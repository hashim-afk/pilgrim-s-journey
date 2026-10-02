import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Public connection details for the Karwan-e-Hasnat Supabase project.
 * The publishable key is safe to ship to browsers: every table is protected by
 * row-level security, and only emails listed in `admin_emails` can change content.
 * Override with VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY if the project changes.
 */
export const SUPABASE_URL: string =
  import.meta.env["VITE_SUPABASE_URL"] || "https://fnkuzeheqyewmvuutoaw.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY: string =
  import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || "sb_publishable__x55JoAZ505GZwU7kyt38w_H3nTpKbh";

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
