import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// Each public page has an English and an Urdu address (src/lib/site-paths.ts), so Google can list both.

test("the server sends each language complete, with its own title and links to the other", async ({
  request,
}) => {
  const en = await (await request.get("/packages")).text();
  const ur = await (await request.get("/ur/packages")).text();
  expect(en).toMatch(/<html[^>]* lang="en" dir="ltr"/);
  expect(ur).toMatch(/<html[^>]* lang="ur" dir="rtl"/);
  expect(ur).toMatch(/<title>[^<]*عمرہ پیکجز/);
  expect(ur).toContain('rel="canonical" href="https://karwan-e-hasnat.vercel.app/ur/packages"');
  for (const html of [en, ur]) {
    expect(html).toMatch(/hrefLang="ur" href="[^"]*\/ur\/packages"/);
    expect(html).toMatch(/hrefLang="x-default" href="[^"]*app\/packages"/);
  }
  expect(ur).toContain('href="/ur/contact"');
  // Closed FAQ answers are in the page for search engines.
  expect(await (await request.get("/")).text()).toContain("Our groups fly from Islamabad or Lahore.");
});

test("addresses that are not Urdu pages are not found, and the admin has no Urdu address", async ({
  request,
}) => {
  expect((await request.get("/ur/nothing-here")).status()).toBe(404);
  expect((await request.get("/ur/admin")).status()).toBe(404);
});

test("switching language keeps the place, following links keeps the language, and the choice is remembered", async ({
  page,
}) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/packages#departures");
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "اردو", exact: true }).first().click();
  await expect(page).toHaveURL(/\/ur\/packages#departures$/);
  await page.waitForLoadState("networkidle");
  await page.getByRole("navigation").getByRole("link", { name: "رابطہ کریں" }).click();
  await expect(page).toHaveURL(/\/ur\/contact$/);
  await expect(page).toHaveTitle(/رابطہ/);
  await page.goto("/about");
  await expect(page).toHaveURL(/\/ur\/about$/);
  await page.getByRole("link", { name: "English", exact: true }).first().click();
  await expect(page).toHaveURL(/[0-9]\/about$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("closed FAQ answers are hidden, and open when pressed", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const answer = page.getByText("Our groups fly from Islamabad or Lahore.");
  await expect(answer).toBeHidden();
  await page.getByRole("button", { name: "Which airports do your groups fly from?" }).click();
  await expect(answer).toBeVisible();
});
