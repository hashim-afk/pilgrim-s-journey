import { test as unguarded } from "@playwright/test";
import { FakeBackend, ORIGIN, useFakeBackend } from "./fake-backend";
import { FAKE_SUPABASE_URL, PRODUCTION_ORIGIN, PRODUCTION_REF } from "./fake-env";
import { blockRealSupabase, expect, test } from "./test";

// Audit 2026-10-12: the browser tests must never be able to reach the live Supabase project.

test("the test server runs on this machine with the fake Supabase settings (used for server-side loads too)", async ({
  request,
  baseURL,
}) => {
  expect(new URL(baseURL!).hostname).toBe("127.0.0.1");
  // Vite gives the same import.meta.env to the browser bundle and to the server-side render. The settings are read
  // in src/lib/supabase-config.ts (moved out of supabase.ts on 2026-10-21 so public pages don't load the client).
  const src = await (await request.get("/src/lib/supabase-config.ts")).text();
  expect(src).toContain(`"VITE_SUPABASE_URL": "${FAKE_SUPABASE_URL}"`);
  expect(src).not.toMatch(new RegExp(`"VITE_SUPABASE_URL":\\s*"[^"]*${PRODUCTION_REF}`));
});

test("the first page load is served without the live project (server-side content fetch can't connect)", async ({
  request,
}) => {
  const res = await request.get("/");
  expect(res.ok()).toBe(true);
  // The page falls back to its built-in content when the (fake) content request fails.
  expect(await res.text()).toContain("Karwan");
});

test("every Supabase request from the website and the admin goes to the fake host", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  const hosts = new Set<string>();
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.hostname !== "127.0.0.1") hosts.add(u.origin);
  });
  await page.goto("/");
  await page.goto("/admin#invoices");
  await expect(page.getByText("Hamza Ali").first()).toBeVisible();
  expect(be.log.length).toBeGreaterThan(0);
  expect([...hosts].filter((h) => h.endsWith(".supabase.co"))).toEqual([]);
  expect(hosts.has(ORIGIN)).toBe(true);
});

unguarded(
  "a request to the live project is blocked and recorded (fails safely)",
  async ({ page, context }) => {
    const attempted = await blockRealSupabase(context);
    await page.goto("/");
    const outcome = await page.evaluate(async (url) => {
      try {
        await fetch(`${url}/rest/v1/invoice_payments`, { method: "POST", body: "{}" });
        return "reached";
      } catch {
        return "blocked";
      }
    }, PRODUCTION_ORIGIN);
    expect(outcome).toBe("blocked");
    expect(attempted).toEqual([`POST ${PRODUCTION_ORIGIN}/rest/v1/invoice_payments`]);
  },
);
