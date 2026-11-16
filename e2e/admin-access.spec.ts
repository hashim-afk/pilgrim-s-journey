import type { Page, Route } from "@playwright/test";
import { expect, test } from "./test";
import { ADMIN_EMAIL, FakeBackend, useFakeBackend } from "./fake-backend";

// The admin check (database function is_admin): a genuine "no" is told apart from a check that could not be made.
// Only an explicit yes opens the office panel; a failed check keeps the person signed in, shows nothing of the
// panel, and offers Try again. Fake backend only.
const FIRST = { timeout: 30_000 };

/** Answers is_admin with `fail` for each call while `failing()` is true; otherwise the fake backend answers. */
async function controlIsAdmin(page: Page, fail: "network" | "server", failing: () => boolean) {
  const calls = { n: 0 };
  await page.route("**/rest/v1/rpc/is_admin", (route: Route) => {
    calls.n++;
    if (!failing()) return route.fallback();
    return fail === "network" ? route.abort("internetdisconnected") : route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Service unavailable" }) });
  });
  return calls;
}

/** Records any request that would sign the person out. */
function watchSignOut(page: Page) {
  const out: string[] = [];
  page.on("request", (r) => { if (/\/auth\/v1\/logout/.test(r.url())) out.push(r.url()); });
  return out;
}

const errHeading = (page: Page) => page.getByRole("heading", { name: "Couldn't check admin access" });

test("genuine denial: 'No admin access', asked once, and never the 'couldn't check' screen", async ({ page }) => {
  const be = new FakeBackend({ notAdmin: true });
  await useFakeBackend(page, be);
  const calls = await controlIsAdmin(page, "network", () => false);
  await page.goto("/admin#invoices");
  await expect(page.getByRole("heading", { name: "No admin access" })).toBeVisible(FIRST);
  await expect(errHeading(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  expect(calls.n).toBe(1); // a refusal is not retried
});

test("temporary network failure: asked again by itself and the panel opens; no error screen, no sign-out", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  const signOut = watchSignOut(page);
  let left = 1;
  const calls = await controlIsAdmin(page, "network", () => left-- > 0);
  await page.goto("/admin#invoices");
  await expect(page.locator("#admin-main h1")).toHaveText("Invoices", FIRST);
  await expect(errHeading(page)).toHaveCount(0);
  expect(calls.n).toBe(2);
  expect(signOut).toHaveLength(0);
});

for (const kind of ["network", "server"] as const) {
  test(`persistent ${kind} failure: 'Couldn't check admin access', nothing of the panel, still signed in; Try again then opens it`, async ({ page }) => {
    await useFakeBackend(page, new FakeBackend());
    const signOut = watchSignOut(page);
    let failing = true;
    const calls = await controlIsAdmin(page, kind, () => failing);
    await page.goto("/admin#invoices");
    await expect(errHeading(page)).toBeVisible(FIRST);
    expect(calls.n).toBe(3); // asked three times before saying so
    // Access stays unverified: no menu, no records, not the "not an admin" screen.
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await expect(page.getByText("Hamza Ali")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "No admin access" })).toHaveCount(0);
    await expect(page.getByText(ADMIN_EMAIL)).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("usually a connection problem");
    // Still signed in: the session is kept and nothing asked to sign out.
    expect(signOut).toHaveLength(0);
    expect(await page.evaluate(() => localStorage.getItem("kh-admin-auth"))).not.toBeNull();
    // Try again has the focus, and works once the check can be made.
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeFocused();
    failing = false;
    await retry.click();
    await expect(page.locator("#admin-main h1")).toHaveText("Invoices", FIRST);
    await expect(page.getByText("Hamza Ali").first()).toBeVisible();
  });
}

test("Try again while it still fails: back to 'Couldn't check' (never the panel); Sign out there is the person's choice", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  const calls = await controlIsAdmin(page, "network", () => true);
  await page.goto("/admin");
  await expect(errHeading(page)).toBeVisible(FIRST);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Checking access…")).toBeVisible();
  await expect(errHeading(page)).toBeVisible();
  expect(calls.n).toBe(6);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("Try again that then gets a genuine 'no' shows 'No admin access'", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend({ notAdmin: true }));
  let failing = true;
  await controlIsAdmin(page, "server", () => failing);
  await page.goto("/admin");
  await expect(errHeading(page)).toBeVisible(FIRST);
  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "No admin access" })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("Urdu: the 'couldn't check' screen is in Urdu, right to left, with the email kept left to right", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend(), "ur");
  await controlIsAdmin(page, "network", () => true);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "ایڈمن رسائی کی تصدیق نہیں ہو سکی" })).toBeVisible(FIRST);
  await expect(page.getByRole("button", { name: "دوبارہ کوشش کریں" })).toBeVisible();
  await expect(page.locator('[data-admin-ui][dir="rtl"]')).toBeVisible();
  await expect(page.locator('bdi[dir="ltr"]').filter({ hasText: ADMIN_EMAIL })).toBeVisible();
});

for (const width of [320, 768, 1440]) {
  for (const lang of ["en", "ur"] as const) {
    test(`${width}px ${lang}: the 'couldn't check' screen fits without sideways scrolling and both buttons show`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await useFakeBackend(page, new FakeBackend(), lang);
      await controlIsAdmin(page, "network", () => true);
      await page.goto("/admin");
      const retry = page.getByRole("button", { name: lang === "en" ? "Try again" : "دوبارہ کوشش کریں" });
      await expect(retry).toBeVisible(FIRST);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const box = await retry.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await expect(page.getByRole("button", { name: lang === "en" ? "Sign out" : "سائن آؤٹ" })).toBeVisible();
    });
  }
}
