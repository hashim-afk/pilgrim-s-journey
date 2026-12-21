import type { Page } from "@playwright/test";
import { adminDicts } from "../src/lib/admin-i18n";
import { expect, test } from "./test";
// Imported under another name: a Playwright helper, not a React hook (the hooks lint rule goes by the name).
import { FakeBackend, useFakeBackend as signInWithFakeBackend } from "./fake-backend";

// Admin sections downloaded on demand (performance, 2026-10-22): the Hotels section's code is only downloaded when
// the section is opened; if that download fails, the section explains how to recover and the rest keeps working.
// Fake backend only; against the dev server, where every module is its own request.

const en = adminDicts.en;
const ur = adminDicts.ur;
const HOTELS_MODULE = /\/src\/components\/admin-hotels\.tsx(\?|$)/;
const isHotelsModule = (url: string) => {
  const u = new URL(url);
  return HOTELS_MODULE.test(u.pathname + u.search);
};
function recordHotelsDownloads(page: Page) {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (isHotelsModule(r.url())) seen.push(r.url());
  });
  return seen;
}
/** A section in the admin menu; its button may end with a count badge ("Enquiries 1"). */
const nav = (page: Page, label: string) =>
  page
    .getByRole("button", {
      name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\(.+\\))?$`),
    })
    .first();
// Redesign (D1): the website's six parts are tabs under one "Website" menu item, so a person opens Website, then the tab.
const webTab = async (page: Page, website: string, label: string) => {
  await nav(page, website).click();
  // A tab with unsaved changes says so in its name ("Payment details (unsaved changes)").
  await nav(page, label).click();
};

test("the admin opens without downloading the Hotels section, which downloads and shows when opened", async ({
  page,
}) => {
  const seen = recordHotelsDownloads(page);
  await signInWithFakeBackend(page, new FakeBackend());
  await page.goto("/admin#overview");
  // Today: the date is the heading (Dec 2026 redesign) and the greeting opens the line under it.
  await expect(page.locator("#admin-main .kh-head .kh-sub")).toContainText(en.greeting);
  await page.waitForLoadState("networkidle");
  expect(seen).toEqual([]);

  await webTab(page, en.navWebsiteOne, en.tabHotels);
  await expect(page.getByRole("heading", { name: en.htTitle })).toBeVisible();
  await expect(page.getByText("KISWA TOWER").first()).toBeVisible();
  expect(seen.length).toBeGreaterThan(0);
});

test("opening the Hotels section directly by its address works", async ({ page }) => {
  await signInWithFakeBackend(page, new FakeBackend());
  await page.goto("/admin#hotels");
  await expect(page.getByRole("heading", { name: en.htTitle })).toBeVisible();
  await expect(page.getByText("KISWA TOWER").first()).toBeVisible();
});

test("switching between sections and languages still works with Hotels loaded on demand", async ({
  page,
}) => {
  await signInWithFakeBackend(page, new FakeBackend());
  await page.goto("/admin#hotels");
  await expect(page.getByRole("heading", { name: en.htTitle })).toBeVisible();
  await nav(page, en.navTickets).click();
  await expect(page.locator("#admin-main h1")).toHaveText(en.tkTitle);
  await webTab(page, en.navWebsiteOne, en.tabHotels);
  await expect(page.getByRole("heading", { name: en.htTitle })).toBeVisible();
  await expect(page.getByText("KISWA TOWER").first()).toBeVisible();

  await page.getByRole("button", { name: "اردو" }).first().click();
  await expect(page.getByRole("heading", { name: ur.htTitle })).toBeVisible();
  await expect(page.locator('[dir="rtl"]').first()).toBeVisible();
  await nav(page, ur.navToday).click();
  await expect(page.locator("#admin-main .kh-head .kh-sub")).toContainText(ur.greeting);
  await webTab(page, ur.navWebsiteOne, ur.tabHotels);
  await expect(page.getByRole("heading", { name: ur.htTitle })).toBeVisible();
});

test("if the Hotels section can't be downloaded: a clear message, the rest keeps working, and reloading recovers", async ({
  page,
  context,
}) => {
  let block = true;
  await context.route(HOTELS_MODULE, (r) =>
    block ? r.abort("internetdisconnected") : r.fallback(),
  );
  await signInWithFakeBackend(page, new FakeBackend());
  await page.goto("/admin#overview");
  // Today: the date is the heading (Dec 2026 redesign) and the greeting opens the line under it.
  await expect(page.locator("#admin-main .kh-head .kh-sub")).toContainText(en.greeting);

  await webTab(page, en.navWebsiteOne, en.tabHotels);
  const alert = page.getByRole("alert").filter({ hasText: en.sectionLoadFailTitle });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(en.sectionLoadFailHelp);
  const reload = alert.getByRole("button", { name: en.reloadPage });
  await expect(reload).toBeVisible();

  // The menu and the other sections still work.
  await nav(page, en.tabInvoices).click();
  await expect(page.getByText("Hamza Ali").first()).toBeVisible();
  await webTab(page, en.navWebsiteOne, en.tabHotels);
  await expect(alert).toBeVisible();

  // Once the connection is back, "Reload page" brings the section up.
  block = false;
  await alert.getByRole("button", { name: en.reloadPage }).click();
  await expect(page.getByRole("heading", { name: en.htTitle })).toBeVisible();
  await expect(page.getByText("KISWA TOWER").first()).toBeVisible();
});

test("the recovery message is in Urdu too", async ({ page, context }) => {
  await context.route(HOTELS_MODULE, (r) => r.abort("internetdisconnected"));
  await signInWithFakeBackend(page, new FakeBackend(), "ur");
  await page.goto("/admin#hotels");
  const alert = page.getByRole("alert").filter({ hasText: ur.sectionLoadFailTitle });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(ur.sectionLoadFailHelp);
  await expect(alert.getByRole("button", { name: ur.reloadPage })).toBeVisible();
});

test("with unsaved changes in another section, 'Reload page' asks first and nothing is lost if you stay", async ({
  page,
  context,
}) => {
  await context.route(HOTELS_MODULE, (r) => r.abort("internetdisconnected"));
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.type());
    void d.dismiss(); // "Stay on this page"
  });
  await signInWithFakeBackend(page, new FakeBackend());
  await page.goto("/admin#payment");
  await page.getByLabel("IBAN").fill("PK99DRAFT");
  await webTab(page, en.navWebsiteOne, en.tabHotels);
  const alert = page.getByRole("alert").filter({ hasText: en.sectionLoadFailTitle });
  await alert.getByRole("button", { name: en.reloadPage }).click();
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await webTab(page, en.navWebsiteOne, en.tabPayment);
  await expect(page.getByLabel("IBAN")).toHaveValue("PK99DRAFT");
});

test("signed out: the admin shows the sign-in form and downloads no Hotels code", async ({
  page,
}) => {
  const seen = recordHotelsDownloads(page);
  await page.goto("/admin#hotels");
  await expect(page.getByRole("heading", { name: en.signIn })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(seen).toEqual([]);
  await expect(page.getByRole("heading", { name: en.htTitle })).toHaveCount(0);
});
