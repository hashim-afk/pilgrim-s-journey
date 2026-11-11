import { expect, test } from "./test";
import { ADMIN_EMAIL, FakeBackend, useFakeBackend } from "./fake-backend";

// Redesign Stage 2: the admin's entry screens (canvas "Sign in" and "No admin access"), against the fake backend.
// The first screen after a cold page load can take a while on the shared dev server, so the first check waits longer.
const FIRST = { timeout: 30_000 };

test("signed out: the sign-in form, a wrong password gives one clear message, and the fields are marked", async ({ page }) => {
  const be = new FakeBackend({ rejectPassword: true });
  await page.route("**/auth/v1/**", (r) => be.handle(r));
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible(FIRST);
  await expect(page.getByText("For Karwan-e-Hasnat staff only.")).toBeVisible();
  await page.getByLabel("Email").fill("someone@example.com");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("That email and password don't match. Check them and try again.");
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
});

test("empty fields are refused by the browser before anything is sent", async ({ page }) => {
  let sent = 0;
  await page.route("**/auth/v1/token**", (r) => { sent++; return r.abort(); });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible(FIRST);
  await page.getByRole("button", { name: "Sign in" }).click();
  expect(await page.getByLabel("Email").evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
  expect(sent).toBe(0);
});

test("the sign-in page switches to Urdu, right to left, and back", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible(FIRST);
  await expect(async () => {
    await page.getByRole("button", { name: "اردو" }).click();
    await expect(page.getByRole("heading", { name: "سائن اِن" })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(page.locator('[dir="rtl"]').first()).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("signed in but not an admin: says so with the email, nothing of the office panel shows, and Sign out works", async ({ page }) => {
  const be = new FakeBackend({ notAdmin: true });
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await expect(page.getByRole("heading", { name: "No admin access" })).toBeVisible(FIRST);
  await expect(page.getByText(ADMIN_EMAIL)).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByText("Hamza Ali")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

for (const width of [320, 768, 1440]) {
  test(`${width}px: the sign-in and no-access screens fit without sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible(FIRST);
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await over()).toBeLessThanOrEqual(0);
    await useFakeBackend(page, new FakeBackend({ notAdmin: true }));
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "No admin access" })).toBeVisible(FIRST);
    expect(await over()).toBeLessThanOrEqual(0);
  });
}
