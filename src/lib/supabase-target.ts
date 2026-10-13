/**
 * Which Supabase project the app talks to (safety fix 2026-10-13).
 *
 * Before: with no VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY the app silently used the production project, so a
 * Vercel Preview of a branch without its own settings, or a local `bun run dev`, read and wrote live data.
 *
 * Now:
 * - Both settings present → that project is used, in any environment (this is how staging Previews are configured).
 * - Only one of the two present → refused: a URL from one project with a key from another is a configuration mistake.
 * - Neither present → the production project is used ONLY when the build is Vercel's production build
 *   (VERCEL_ENV = "production", passed in at build time by vite.config.ts as __DEPLOY_ENV__). Production has no
 *   Supabase settings in Vercel today and keeps working exactly as before. Everywhere else (Vercel Previews, local
 *   runs, other hosts) the app is pointed at an address that can never resolve, so nothing reaches any database:
 *   the website shows its built-in content and the admin panel shows a configuration notice instead of signing in.
 */
export const PRODUCTION_SUPABASE_URL = "https://fnkuzeheqyewmvuutoaw.supabase.co";
export const PRODUCTION_SUPABASE_PUBLISHABLE_KEY = "sb_publishable__x55JoAZ505GZwU7kyt38w_H3nTpKbh";
/** `.invalid` never resolves (RFC 6761). */
export const UNCONFIGURED_SUPABASE_URL = "https://supabase-not-configured.invalid";
export const UNCONFIGURED_SUPABASE_KEY = "sb_publishable_not_configured";

export type SupabaseTarget = {
  url: string;
  key: string;
  /** configured: from the VITE_ settings; production-default: Vercel production build without settings; blocked: neither. */
  source: "configured" | "production-default" | "blocked";
  /** Plain-language reason, only when blocked. */
  problem?: string;
};

export function resolveSupabaseTarget(env: {
  url?: string;
  key?: string;
  deployEnv?: string;
}): SupabaseTarget {
  const url = env.url?.trim() ?? "";
  const key = env.key?.trim() ?? "";
  const deployEnv = env.deployEnv?.trim() ?? "";
  if (url && key) return { url, key, source: "configured" };
  if (url || key)
    return {
      url: UNCONFIGURED_SUPABASE_URL,
      key: UNCONFIGURED_SUPABASE_KEY,
      source: "blocked",
      problem: `Only ${url ? "VITE_SUPABASE_URL" : "VITE_SUPABASE_PUBLISHABLE_KEY"} is set; both are needed. Not connecting to any database.`,
    };
  if (deployEnv === "production")
    return {
      url: PRODUCTION_SUPABASE_URL,
      key: PRODUCTION_SUPABASE_PUBLISHABLE_KEY,
      source: "production-default",
    };
  return {
    url: UNCONFIGURED_SUPABASE_URL,
    key: UNCONFIGURED_SUPABASE_KEY,
    source: "blocked",
    problem:
      `No Supabase settings for this ${deployEnv ? `"${deployEnv}"` : "non-production"} build ` +
      "(VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY). The production database is only used by the production " +
      "build, so this copy is not connected to any database.",
  };
}
