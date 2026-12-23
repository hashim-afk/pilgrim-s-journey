import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { passRobotCheck, FakeBackend, useFakeBackend } from "./fake-backend";

// Public enquiry form, Urdu, keyboard use and layouts at phone-to-desktop widths – all against the fake backend.

test("an enquiry from the contact page is saved and appears in the admin", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await context.route("https://wa.me/**", (r) => r.fulfill({ status: 200, body: "whatsapp" }));
  await page.goto("/contact");
  await page.waitForLoadState("networkidle"); // let the page finish starting up before typing
  await page.locator('input[name="name"]').fill("Bilal Ahmed");
  await page.locator('input[name="phone"]').fill("0300-1112223");
  await page.locator('select[name="package"]').selectOption({ index: 1 });
  await page.locator('input[name="travellers"]').fill("3");
  await page.locator('input[name="month"]').fill("2027-01");
  await passRobotCheck(page);
  const [wa] = await Promise.all([
    page.waitForEvent("popup"),
    page.locator('form button[type="submit"]').click(),
  ]);
  // The window opens empty, then goes to WhatsApp (so a blocked pop-up can be detected; see contact.tsx).
  await wa.waitForURL(/^https:\/\/wa\.me\//);
  expect(decodeURIComponent(wa.url())).toContain("Bilal Ahmed");
  await expect
    .poll(() => be.db.enquiries!.find((e) => e.name === "Bilal Ahmed"))
    .toMatchObject({
      phone: "0300-1112223",
      travellers: 3,
      preferred_month: "2027-01",
      language: "en",
    });
  await page.goto("/admin#enquiries");
  await expect(page.getByText("Bilal Ahmed").first()).toBeVisible();
});

test("the admin works in Urdu, right to left, including the new messages", async ({ page }) => {
  const be = new FakeBackend({ fail: new Set(["site_content"]) });
  await useFakeBackend(page, be, "ur");
  await page.goto("/admin#payment");
  await expect(page.locator('[dir="rtl"]').first()).toBeVisible();
  await expect(page.getByText("ویب سائٹ کا مواد نہیں کھل سکا۔")).toBeVisible();
  await expect(page.getByRole("button", { name: "دوبارہ کوشش کریں" })).toBeVisible();
  be.opts.fail = new Set();
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click();
  await expect(page.getByText(/انوائس/).first()).toBeVisible();
});

test("keyboard: skip link first, then the payment form can be used without a mouse", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await expect(page.getByText("Hamza Ali").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveText("Skip to content");
  await page
    .getByRole("button", { name: /Hamza Ali/ })
    .first()
    .focus();
  await page.keyboard.press("Enter");
  const open = page.getByRole("button", { name: "Record payment" }).first();
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#pay-amount")).toBeFocused();
  await page.keyboard.type("1000");
  const save = page.getByRole("button", { name: "Record payment" }).last();
  await save.focus();
  const ring = await save.evaluate((el) => {
    const s = getComputedStyle(el);
    return `${s.outlineStyle} ${s.boxShadow}`;
  });
  expect(ring).not.toBe("none none"); // a visible focus indicator
  await page.keyboard.press("Enter");
  await expect(page.getByText("Payment recorded.")).toBeVisible();
});

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

const ADMIN_PAGES = [
  "overview",
  "enquiries",
  "invoices",
  "builder",
  "tickets",
  "agency",
  "reports",
  "packages",
  "departures",
  "estimator",
  "payment",
  "gallery",
];
for (const width of [320, 375, 390, 768, 1024, 1440]) {
  test(`no sideways scrolling at ${width}px (admin in English and Urdu, public pages)`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const be = new FakeBackend();
    await page.setViewportSize({ width, height: 900 });
    await useFakeBackend(page, be);
    const problems: string[] = [];
    for (const h of ADMIN_PAGES) {
      await page.goto(`/admin#${h}`);
      await page.waitForLoadState("networkidle");
      const o = await overflow(page);
      if (o > 0) problems.push(`#${h}: ${o}px`);
    }
    await page.evaluate(() => localStorage.setItem("kh-admin-lang", "ur"));
    for (const h of ["invoices", "agency", "tickets"]) {
      await page.goto(`/admin#${h}`);
      await page.waitForLoadState("networkidle");
      const o = await overflow(page);
      if (o > 0) problems.push(`ur #${h}: ${o}px`);
    }
    for (const p of [
      "/",
      "/packages",
      "/contact",
      "/gallery",
      "/privacy",
      "/umrah-rawalpindi-islamabad",
      "/ur/umrah-rawalpindi-islamabad",
    ]) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      const o = await overflow(page);
      if (o > 0) problems.push(`${p}: ${o}px`);
    }
    expect(problems).toEqual([]);
  });
}
