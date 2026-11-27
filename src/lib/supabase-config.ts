import { resolveSupabaseTarget } from "./supabase-target";
import { ADMIN_DEMO, DEMO_KEY, DEMO_URL, installDemo } from "../demo/admin-demo";

/** VERCEL_ENV at build time ("production" | "preview" | "development"), set by vite.config.ts; absent elsewhere. */
declare const __DEPLOY_ENV__: string | undefined;

/**
 * Public connection details for the Karwan-e-Hasnat Supabase project, WITHOUT the Supabase client library.
 *
 * Kept apart from ./supabase.ts (performance, 2026-10-21): the public pages only need the address and the
 * publishable key (website content and hotels are read with plain fetch). Importing them from ./supabase.ts also
 * pulled the whole @supabase/supabase-js client (sign-in, realtime, storage: ~225 KB minified) into the bundle every
 * public page loads. ./supabase.ts re-exports everything here, so existing imports keep working.
 *
 * The publishable key is safe to ship to browsers: every table is protected by row-level security, and only emails
 * listed in `admin_emails` can change content. Set VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY to use another
 * project (e.g. staging for a Preview). Without them only Vercel's production build uses the production project;
 * see ./supabase-target.ts.
 */
// DEMO BRANCH ONLY: outside Vercel's production build, point at the in-browser demo data (src/demo/admin-demo.ts).
installDemo();
export const SUPABASE_TARGET = resolveSupabaseTarget({
  url: ADMIN_DEMO ? DEMO_URL : import.meta.env["VITE_SUPABASE_URL"],
  key: ADMIN_DEMO ? DEMO_KEY : import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  deployEnv: typeof __DEPLOY_ENV__ === "undefined" ? "" : __DEPLOY_ENV__,
});
export const SUPABASE_URL: string = SUPABASE_TARGET.url;
export const SUPABASE_PUBLISHABLE_KEY: string = SUPABASE_TARGET.key;
if (SUPABASE_TARGET.source === "blocked") console.error(`[supabase] ${SUPABASE_TARGET.problem}`);

export const GALLERY_BUCKET = "gallery";
