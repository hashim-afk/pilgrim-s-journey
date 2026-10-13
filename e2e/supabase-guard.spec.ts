import { FAKE_SUPABASE_URL, GUARD_SERVERS, PRODUCTION_REF } from "./fake-env";
import { expect, test } from "./test";

// Safety fix 2026-10-13 (src/lib/supabase-target.ts): without a complete Supabase configuration, a build that is
// not Vercel's production build must connect to nothing – never fall back to the live project. Every test here
// also runs under e2e/test.ts, which blocks and fails on any request to a real *.supabase.co project.

const UNCONFIGURED = "https://supabase-not-configured.invalid";

type Loaded = { url: string; key: string; source: string; problem?: string };
async function appTarget(page: import("@playwright/test").Page): Promise<Loaded> {
  return page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ "/src/lib/supabase.ts");
    return { url: m.SUPABASE_URL, key: m.SUPABASE_PUBLISHABLE_KEY, ...m.SUPABASE_TARGET };
  });
}
function recordHosts(page: import("@playwright/test").Page) {
  const hosts = new Set<string>();
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith("http") && u.hostname !== "127.0.0.1") hosts.add(u.hostname);
  });
  return hosts;
}

const INCOMPLETE = { unconfigured: GUARD_SERVERS.unconfigured, urlOnly: GUARD_SERVERS.urlOnly };
for (const [name, server] of Object.entries(INCOMPLETE)) {
  test.describe(`${name} build (not production, incomplete Supabase settings)`, () => {
    test.use({ baseURL: `http://127.0.0.1:${server.port}` });

    test("the admin shows the not-connected notice and Sign in is disabled", async ({ page }) => {
      const hosts = recordHosts(page);
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.goto("/admin");
      // An alert (role="alert"), so screen readers announce it.
      const notice = page.getByRole("alert").filter({ hasText: "connected to a database" });
      // A freshly started dev server can take a while to prepare the page's scripts on the first visit.
      await expect(notice).toBeVisible({ timeout: 45_000 });
      await expect(page.getByRole("button", { name: "Sign in" })).toBeDisabled();

      // Pressing Enter in the form must not try to sign in either (implicit submission with a disabled button).
      await page.locator("#admin-email").fill("someone@example.com");
      await page.locator("#admin-password").fill("not-a-real-password");
      await page.locator("#admin-password").press("Enter");
      await expect(page.getByRole("button", { name: "Signing in…" })).toHaveCount(0);

      // Urdu
      await page.getByRole("button", { name: "اردو" }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: "ڈیٹا بیس سے منسلک نہیں" }),
      ).toBeVisible();

      expect([...hosts].filter((h) => h.endsWith(".supabase.co"))).toEqual([]);
      expect(errors.some((e) => e.includes("[supabase]"))).toBe(true);
    });

    test("the app is pointed at an address that never resolves, never at the live project", async ({
      page,
    }) => {
      await page.goto("/admin");
      const t = await appTarget(page);
      expect(t.source).toBe("blocked");
      expect(t.url).toBe(UNCONFIGURED);
      expect(t.url).not.toContain(PRODUCTION_REF);
      expect(t.problem).toMatch(
        name === "urlOnly" ? /Only VITE_SUPABASE_URL is set/ : /No Supabase settings/,
      );
    });

    test("the public website still opens with its built-in content and makes no Supabase requests", async ({
      page,
      request,
    }) => {
      const res = await request.get("/");
      expect(res.ok()).toBe(true);
      expect(await res.text()).toContain("Karwan");
      const hosts = recordHosts(page);
      await page.goto("/");
      await expect(page.getByRole("heading").first()).toBeVisible();
      expect([...hosts].filter((h) => h.endsWith(".supabase.co"))).toEqual([]);
    });
  });
}

test.describe("normal test build (complete fake settings)", () => {
  test("no notice, Sign in enabled, and the configured project is used", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    await expect(
      page.getByRole("alert").filter({ hasText: "connected to a database" }),
    ).toHaveCount(0);
    const t = await appTarget(page);
    expect(t).toMatchObject({ source: "configured", url: FAKE_SUPABASE_URL });
  });
});
