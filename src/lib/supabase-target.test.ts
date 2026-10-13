import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PRODUCTION_SUPABASE_PUBLISHABLE_KEY,
  PRODUCTION_SUPABASE_URL,
  UNCONFIGURED_SUPABASE_URL,
  resolveSupabaseTarget,
} from "./supabase-target";

const PRODUCTION_REF = "fnkuzeheqyewmvuutoaw";
const STAGING = {
  url: "https://zlanrsxriiufdhegxbwy.supabase.co",
  key: "sb_publishable_staging_example",
};

describe("which Supabase project the app uses", () => {
  it("Vercel production build without settings: the production project, exactly as before", () => {
    expect(resolveSupabaseTarget({ deployEnv: "production" })).toEqual({
      url: PRODUCTION_SUPABASE_URL,
      key: PRODUCTION_SUPABASE_PUBLISHABLE_KEY,
      source: "production-default",
    });
  });

  it.each([
    ["a Vercel Preview", "preview"],
    ["a Vercel development build", "development"],
    ["a local run or another host (no VERCEL_ENV)", ""],
    ["an unknown value", "staging"],
  ])("%s without settings: never the production project, and it says why", (_label, deployEnv) => {
    const target = resolveSupabaseTarget({ deployEnv });
    expect(target.source).toBe("blocked");
    expect(target.url).toBe(UNCONFIGURED_SUPABASE_URL);
    expect(new URL(target.url).hostname.endsWith(".invalid")).toBe(true);
    expect(target.url).not.toContain(PRODUCTION_REF);
    expect(target.key).not.toBe(PRODUCTION_SUPABASE_PUBLISHABLE_KEY);
    expect(target.problem).toMatch(/VITE_SUPABASE_URL/);
  });

  it("settings that are only spaces count as missing", () => {
    expect(resolveSupabaseTarget({ url: "  ", key: " ", deployEnv: "preview" }).source).toBe(
      "blocked",
    );
  });

  it("explicit settings are used in any environment (staging Preview, production with settings, local)", () => {
    for (const deployEnv of ["preview", "production", "development", ""]) {
      expect(resolveSupabaseTarget({ ...STAGING, deployEnv })).toEqual({
        ...STAGING,
        source: "configured",
      });
    }
  });

  it("only one of the two settings: refused, never mixed with the production URL or key", () => {
    for (const env of [{ url: STAGING.url }, { key: STAGING.key }]) {
      for (const deployEnv of ["production", "preview", ""]) {
        const target = resolveSupabaseTarget({ ...env, deployEnv });
        expect(target.source).toBe("blocked");
        expect(target.url).not.toContain(PRODUCTION_REF);
        expect(target.key).not.toBe(PRODUCTION_SUPABASE_PUBLISHABLE_KEY);
      }
    }
  });
});

describe("the app's Supabase module", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  async function load(env: { url?: string; key?: string; deployEnv?: string }) {
    vi.resetModules();
    vi.stubEnv("VITE_SUPABASE_URL", env.url ?? "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", env.key ?? "");
    if (env.deployEnv !== undefined) vi.stubGlobal("__DEPLOY_ENV__", env.deployEnv);
    vi.spyOn(console, "error").mockImplementation(() => {});
    return import("./supabase");
  }

  it("regression: missing settings outside production no longer fall back to the production project", async () => {
    const m = await load({});
    expect(m.SUPABASE_TARGET.source).toBe("blocked");
    expect(m.SUPABASE_URL).not.toContain(PRODUCTION_REF);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("not connected to any database"),
    );
  });

  it("a Preview build without settings is blocked too", async () => {
    const m = await load({ deployEnv: "preview" });
    expect(m.SUPABASE_URL).toBe(UNCONFIGURED_SUPABASE_URL);
  });

  it("the production build without settings still uses the production project", async () => {
    const m = await load({ deployEnv: "production" });
    expect(m.SUPABASE_URL).toBe(PRODUCTION_SUPABASE_URL);
    expect(m.SUPABASE_PUBLISHABLE_KEY).toBe(PRODUCTION_SUPABASE_PUBLISHABLE_KEY);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("a Preview with staging settings uses staging", async () => {
    const m = await load({ ...STAGING, deployEnv: "preview" });
    expect(m.SUPABASE_URL).toBe(STAGING.url);
    expect(m.SUPABASE_TARGET.source).toBe("configured");
  });
});
