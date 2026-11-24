import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";
import { unfold } from "./ux-helpers";

// Printed documents (Stage 7): each opens, carries the right numbers, fits an A4 page width, and prints with
// the screen-only buttons hidden. Test records only. Set SHOTS_DIR to save an A4-width picture of each.
const A4 = { width: 794, height: 1123 }; // A4 at 96 dpi
const FIRST = { timeout: 30_000 };

async function check(doc: Page, name: string, texts: (string | RegExp)[]) {
  await doc.setViewportSize(A4);
  await doc.waitForLoadState("domcontentloaded");
  for (const t of texts) await expect(doc.locator("body")).toContainText(t);
  expect(await doc.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} fits A4 width`).toBeLessThanOrEqual(0);
  await doc.emulateMedia({ media: "print" });
  // Nothing interactive is printed.
  const visibleButtons = await doc.locator("button:visible").count();
  expect(visibleButtons, `${name}: no buttons on paper`).toBe(0);
  if (process.env.SHOTS_DIR) await doc.screenshot({ path: `${process.env.SHOTS_DIR}/print-${name}.png`, fullPage: true });
}

test("invoice and receipt print on one A4 width with the right figures", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click(FIRST);
  await page.getByRole("button", { name: "More" }).click();
  const [inv] = await Promise.all([page.waitForEvent("popup"), page.getByRole("menuitem", { name: /Print/ }).first().click()]);
  await check(inv, "invoice", ["KH-2026-0015", "Hamza Ali", "707,500", "300,000", "407,500",
    // 17 Nov: the departure group, "How to pay" from Website → Payment details, and the signature line.
    "Departure group", "Rabi ul Awal group", "How to pay", "Bank: Meezan Bank", "Account no.: 0101", "Safdar Abbasi, Chief Executive"]);
  // The printed page points at the app's own logo, and that address serves the picture. (The headless test browser
  // never finishes loading a document.write() pop-up, so the picture itself is checked on staging and on paper.)
  const src = await inv.evaluate(() => (document.querySelector(".brand img") as HTMLImageElement | null)?.src ?? "");
  expect(new URL(src).origin).toBe(new URL(page.url()).origin);
  const logo = await page.request.get(src);
  expect(logo.status()).toBe(200);
  expect(logo.headers()["content-type"]).toMatch(/^image\//);
  await unfold(page, "Payments received");
  await page.getByRole("button", { name: "Receipt", exact: true }).first().click();
  const [rc] = await Promise.all([page.waitForEvent("popup"), page.getByRole("menuitem", { name: /Print/ }).first().click()]);
  await check(rc, "receipt", ["KH-RC-2026-0025", "Hamza Ali", "300,000"]);
});

test("agency statement prints with its balance on one A4 width", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#agency");
  await page.getByText("Al-Noor Hotels & Visa").first().click(FIRST);
  await unfold(page, /Statement of account/);
  const [st] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "Print / save PDF" }).click()]);
  await check(st, "statement", ["Al-Noor Hotels & Visa", "520,000"]);
});

test("a cancelled invoice prints its remaining balance as not payable, without How to pay", async ({ page }) => {
  const be = new FakeBackend();
  be.db.invoices!.find((i) => i.id === "i1")!.cancelled = true;
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByRole("button", { name: /^Cancelled/ }).click(FIRST); // the list opens on "To collect"
  await page.getByText("Hamza Ali").first().click(FIRST);
  await page.getByRole("button", { name: "More" }).click();
  const [inv] = await Promise.all([page.waitForEvent("popup"), page.getByRole("menuitem", { name: /Print/ }).first().click()]);
  await check(inv, "invoice-cancelled", ["CANCELLED", "Remaining balance – not payable (invoice cancelled)", "407,500"]);
  await expect(inv.locator("body")).not.toContainText("Balance due");
  await expect(inv.locator("body")).not.toContainText("How to pay");
});
