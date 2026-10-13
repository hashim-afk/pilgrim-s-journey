import { afterEach, describe, expect, it, vi } from "vitest";

// Safety fix 2026-10-13: the build must pass Vercel's environment into the app as __DEPLOY_ENV__, because only the
// production build may fall back to the production Supabase project (src/lib/supabase-target.ts).
async function defineFor(vercelEnv: string | undefined) {
  vi.resetModules();
  if (vercelEnv === undefined) vi.stubEnv("VERCEL_ENV", undefined as unknown as string);
  else vi.stubEnv("VERCEL_ENV", vercelEnv);
  const factory = (await import("../../vite.config")).default as unknown as (env: {
    command: "build" | "serve";
    mode: string;
  }) => Promise<{ define?: Record<string, string> }>;
  const config = await factory({ command: "build", mode: "production" });
  return config.define?.["__DEPLOY_ENV__"];
}

describe("vite.config passes VERCEL_ENV to the app", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["production", '"production"'],
    ["preview", '"preview"'],
    ["development", '"development"'],
  ])("VERCEL_ENV=%s → __DEPLOY_ENV__ %s", async (env, expected) => {
    expect(await defineFor(env)).toBe(expected);
  });

  it("outside Vercel (no VERCEL_ENV) → empty, so the app never falls back to production", async () => {
    expect(await defineFor(undefined)).toBe('""');
  });
});
