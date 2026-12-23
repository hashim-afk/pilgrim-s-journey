import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// Stage 8: the redesigned admin end to end, against the fake backend only (test records, never real ones).
const SECTIONS = ["overview", "enquiries", "builder", "dues", "invoices", "tickets", "agency", "reports",
  "departures", "packages", "estimator", "payment", "gallery", "hotels"] as const;
const FIRST = { timeout: 30_000 };
// Controls a screen reader can't name: buttons and links without text or a label, fields without a label.
const unnamed = (page: Page) => page.evaluate(() => {
  const name = (el: Element) => {
    const h = el as HTMLElement;
    const by = h.getAttribute("aria-labelledby");
    if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
    if (h.getAttribute("aria-label")) return h.getAttribute("aria-label")!.trim();
    if ((h as HTMLInputElement).labels?.length) return [...(h as HTMLInputElement).labels!].map((l) => l.textContent ?? "").join(" ").trim();
    if (h.title) return h.title;
    if ((h as HTMLInputElement).placeholder) return (h as HTMLInputElement).placeholder;
    return (h.innerText || h.querySelector("img[alt]")?.getAttribute("alt") || "").trim();
  };
  const bad: string[] = [];
  document.querySelectorAll("#admin-main :is(button, a[href], input:not([type=hidden]), select, textarea)").forEach((el) => {
    const r = (el as HTMLElement).getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (!name(el)) bad.push((el as HTMLElement).outerHTML.slice(0, 140));
  });
  return bad;
});
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [width, lang] of [[320, "en"], [390, "ur"], [820, "en"], [1440, "en"], [1440, "ur"]] as const) {
  test(`${width}px ${lang}: every section opens by its address with one main heading and no sideways scrolling`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await useFakeBackend(page, new FakeBackend(), lang);
    await page.goto("/admin#overview");
    await expect(page.locator("#admin-main h1").first()).toBeVisible(FIRST);
    for (const id of SECTIONS) {
      await page.evaluate((h) => { location.hash = h; }, id);
      const h1 = page.locator("#admin-main h1");
      await expect(h1.first(), id).toBeVisible({ timeout: 15_000 });
      await expect(h1, `${id}: one h1`).toHaveCount(1);
      if (lang === "ur") await expect(page.locator('[data-admin-ui][dir="rtl"]')).toHaveCount(1);
      expect(await overflow(page), `${id} at ${width}px`).toBeLessThanOrEqual(0);
      if (width === 1440) expect(await unnamed(page), `${id}: controls without a name`).toEqual([]);
    }
  });
}

test("menu: the current section is marked, Website opens its first tab, and each tab keeps its address", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#invoices");
  const menu = page.getByRole("navigation", { name: "Menu" }).first();
  await expect(menu.getByRole("button", { name: /^Invoices/ })).toHaveAttribute("aria-current", "page", FIRST);
  await menu.getByRole("button", { name: "Website" }).click();
  await expect(page).toHaveURL(/#departures$/);
  await expect(menu.getByRole("button", { name: "Website" })).toHaveAttribute("aria-current", "page");
  const tabs = page.getByRole("navigation", { name: "Website sections" });
  await tabs.getByRole("button", { name: "Gallery" }).click();
  await expect(page).toHaveURL(/#gallery$/);
  await expect(tabs.getByRole("button", { name: "Gallery" })).toHaveAttribute("aria-current", "page");
  await menu.getByRole("button", { name: "Today" }).click();
  await expect(page).toHaveURL(/#overview$/);
  await expect(tabs).toHaveCount(0);
});

test("phone: the bottom bar moves between the daily sections and More opens the full menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#overview");
  const bar = page.locator(".kh-bottombar");
  await expect(bar).toBeVisible(FIRST);
  await bar.getByRole("button", { name: /^Invoices/ }).click();
  await expect(page).toHaveURL(/#invoices$/);
  await expect(page.locator(".kh-topbar")).toContainText("Invoices");
  await bar.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Hotels" }).click();
  await expect(page).toHaveURL(/#hotels$/);
  await expect(page.getByRole("heading", { name: "Hotels Management" })).toBeVisible();
});

test("keyboard: skip link first, then the menu; Enter opens a section and focus can reach its content", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#overview");
  await expect(page.locator("#admin-main h1")).toBeVisible(FIRST);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Today" }).first()).toBeFocused();
  await page.keyboard.press("Tab"); // Enquiries
  await page.keyboard.press("Tab"); // Package builder
  await page.keyboard.press("Tab"); // Payments due
  await page.keyboard.press("Tab"); // Invoices
  await expect(page.getByRole("button", { name: /^Invoices/ }).first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#invoices$/);
  await expect(page.locator("#admin-main h1")).toHaveText("Invoices");
});

test("cancelling an invoice keeps its payments and amounts exactly, adds no fee or deduction, and Restore brings it back", async ({ page }) => {
  const be = new FakeBackend();
  const before = JSON.stringify({ pay: be.db.invoice_payments, bills: be.db.agency_bills, agp: be.db.agency_payments });
  const inv0 = be.db.invoices!.find((i) => i.customer_name === "Hamza Ali")!;
  const total0 = JSON.stringify(inv0.items);
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click({ timeout: 30_000 });
  await page.getByRole("button", { name: "More" }).first().click();
  await page.getByRole("menuitem", { name: "Cancel invoice" }).click();
  // Cancelling now asks first (UX audit); the change itself is the same single update.
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByText("This invoice is cancelled and is not counted in sales.")).toBeVisible();
  const inv = be.db.invoices!.find((i) => i.id === inv0.id)!;
  expect(inv.cancelled).toBe(true);
  // Financial history untouched: same payments, same bills, same agency payments, same invoice lines.
  expect(JSON.stringify({ pay: be.db.invoice_payments, bills: be.db.agency_bills, agp: be.db.agency_payments })).toBe(before);
  expect(JSON.stringify(inv.items)).toBe(total0);
  await page.getByRole("button", { name: "More" }).first().click();
  await page.getByRole("menuitem", { name: "Restore invoice" }).click();
  await expect.poll(() => be.db.invoices!.find((i) => i.id === inv0.id)!.cancelled).toBe(false);
  await expect(page.getByText("This invoice is cancelled and is not counted in sales.")).toHaveCount(0);
});
