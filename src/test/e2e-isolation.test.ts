import { describe, expect, it } from "vitest";
import {
  FAKE_SUPABASE_KEY,
  FAKE_SUPABASE_URL,
  PRODUCTION_ORIGIN,
  assertFakeSupabaseEnv,
} from "../../e2e/fake-env";

// Audit 2026-10-12: the browser-test server must refuse to start unless it is pointed at the fake backend.
describe("browser-test safety stop", () => {
  const ok = {
    VITE_SUPABASE_URL: FAKE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: FAKE_SUPABASE_KEY,
  };

  it("accepts the fake settings", () => {
    expect(assertFakeSupabaseEnv(ok)).toBe(FAKE_SUPABASE_URL);
  });

  it("stops when the fake settings are missing (the app would otherwise use the live project)", () => {
    expect(() => assertFakeSupabaseEnv({})).toThrow(/safety stop.*not set/i);
    expect(() => assertFakeSupabaseEnv({ VITE_SUPABASE_URL: FAKE_SUPABASE_URL })).toThrow(
      /not set/,
    );
  });

  it("stops for the live project or any real host", () => {
    expect(() => assertFakeSupabaseEnv({ ...ok, VITE_SUPABASE_URL: PRODUCTION_ORIGIN })).toThrow(
      /fake host/,
    );
    expect(() =>
      assertFakeSupabaseEnv({ ...ok, VITE_SUPABASE_URL: "https://staging-project.supabase.co" }),
    ).toThrow(/fake host/);
    expect(() => assertFakeSupabaseEnv({ ...ok, VITE_SUPABASE_URL: "not a url" })).toThrow(
      /not a URL/,
    );
  });

  it("stops for a real key", () => {
    expect(() =>
      assertFakeSupabaseEnv({ ...ok, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_real" }),
    ).toThrow(/fake test key/);
  });
});
