import { expect, test } from "./test";
import type { Page } from "@playwright/test";
import { FakeBackend, useFakeBackend } from "./fake-backend";
import { unfold } from "./ux-helpers";

// Invoices and customer payments in the real admin, against the fake backend (never the live database).

test("create an invoice, then edit it", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByRole("button", { name: "New invoice" }).first().click();
  await page.getByLabel("Customer name").fill("Ayesha Noor");
  await page.getByPlaceholder("e.g. 21-day Umrah package, per person").first().fill("15-day Umrah");
  await page.getByLabel("Price (PKR)").first().fill("250000");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.getByText("Invoice saved.")).toBeVisible();
  const inv = be.db.invoices!.find((i) => i.customer_name === "Ayesha Noor")!;
  expect(inv.total).toBe(250000);
  expect(String(inv.number)).toMatch(/^KH-\d{4}-\d{4}$/);

  await page.getByRole("button", { name: /Edit details/ }).click();
  await page.getByLabel("Discount (PKR)").fill("10000");
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect.poll(() => be.db.invoices!.find((i) => i.id === inv.id)!.total).toBe(240000);
});

test("record a part payment; an overpayment is stopped by the field; balances update", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click();
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await expect(page.getByText("Up to PKR 407,500")).toBeVisible();

  await page.locator("#pay-amount").fill("500000");
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText("The most you can record is PKR 407,500")).toBeVisible();
  await expect(page.locator("#pay-amount")).toHaveAttribute("aria-invalid", "true");
  expect(be.log.some((l) => l.includes("record_invoice_payment"))).toBe(false);

  await page.locator("#pay-amount").fill("100,000");
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  expect(be.paid("i1")).toBe(400000);
  const p = be.db.invoice_payments!.at(-1)!;
  expect(p.request_id).toBeTruthy();
  await expect(page.getByText(/PKR 307,500/).first()).toBeVisible();
});

test("a double click records one payment, and a retry after a lost answer doesn't duplicate it", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  let dropFirst = true;
  // The first save reaches the database but the answer is lost on the way back (e.g. the phone lost signal).
  await page.route("**/rest/v1/rpc/record_invoice_payment", async (route) => {
    if (dropFirst) {
      dropFirst = false;
      await be.handle({ request: () => route.request(), fulfill: async () => undefined } as never); // saved...
      return route.abort("failed"); // ...but the app never hears back
    }
    return be.handle(route);
  });
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click();
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await page.locator("#pay-amount").fill("50000");
  await page.getByRole("button", { name: "Record payment" }).last().dblclick();
  // The app can't know whether it was saved, so it must not claim "not saved".
  await expect(page.getByText(/We couldn't confirm whether this payment was saved/)).toBeVisible();
  await expect(page.getByText(/Payment not saved/)).toHaveCount(0);
  expect(be.db.invoice_payments!.length).toBe(2); // the lost-answer save did happen
  // ...and the payments list (reloaded after the lost answer) already shows it.
  await unfold(page, "Payments received");
  await expect(page.getByText(/PKR 50,000/).first()).toBeVisible();
  await page.getByRole("button", { name: "Record payment" }).last().click(); // the admin tries again
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  expect(be.db.invoice_payments!.length).toBe(2); // ...and it was not saved a second time
  expect(be.paid("i1")).toBe(350000);
});

/** Drop the answer of the first record_invoice_payment call (the payment is saved, the app never hears back). */
async function loseFirstAnswer(page: Page, be: FakeBackend) {
  let dropFirst = true;
  await page.route("**/rest/v1/rpc/record_invoice_payment", async (route) => {
    if (dropFirst) {
      dropFirst = false;
      await be.handle({ request: () => route.request(), fulfill: async () => undefined } as never);
      return route.abort("failed");
    }
    return be.handle(route);
  });
}

test("after a lost answer, a second instalment of the same amount on another date is still recorded", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await loseFirstAnswer(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click();
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await page.locator("#pay-date").fill("2026-10-01");
  await page.locator("#pay-amount").fill("50000");
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText(/We couldn't confirm whether this payment was saved/)).toBeVisible();
  expect(be.db.invoice_payments!.length).toBe(2); // instalment 1 was saved

  // The admin sees it in the list, closes the form, and later records the next instalment: same amount, new date.
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await page.locator("#pay-date").fill("2026-10-08");
  await page.locator("#pay-amount").fill("50000");
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();

  const mine = be.db.invoice_payments!.filter((p) => p.id !== "p1");
  expect(mine.map((p) => [p.paid_on, p.amount])).toEqual([
    ["2026-10-01", 50000],
    ["2026-10-08", 50000],
  ]);
  expect(new Set(mine.map((p) => p.request_id)).size).toBe(2);
  expect(be.paid("i1")).toBe(400000);
});

test("after a lost answer, changing the method in the same form is not mistaken for a retry", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await loseFirstAnswer(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click();
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await page.locator("#pay-amount").fill("50000");
  await page.locator("#pay-form select").selectOption("cash");
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText(/We couldn't confirm whether this payment was saved/)).toBeVisible();

  // Same form, same amount, but a different method: the database refuses to treat it as the earlier payment...
  await page.locator("#pay-form select").selectOption("bank");
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText(/An earlier attempt from this form was already saved/)).toBeVisible();
  expect(be.db.invoice_payments!.length).toBe(2);
  // ...and if it really is a different payment, pressing again records it.
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  const mine = be.db.invoice_payments!.filter((p) => p.id !== "p1");
  expect(mine.map((p) => [p.method, p.amount])).toEqual([
    ["cash", 50000],
    ["bank", 50000],
  ]);
  expect(be.paid("i1")).toBe(400000);
});

test("before the database update, payments still save the old way", async ({ page }) => {
  const be = new FakeBackend({ oldDatabase: true });
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click();
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await page.locator("#pay-amount").fill("1000");
  await page.getByRole("button", { name: "Record payment" }).last().click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  expect(be.paid("i1")).toBe(301000);
});

test("print the invoice and a receipt", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click();
  await page.getByRole("button", { name: "More" }).click();
  const [inv] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("menuitem", { name: /Print/ }).first().click(),
  ]);
  await expect(inv.locator("body")).toContainText("KH-2026-0015");
  await expect(inv.locator("body")).toContainText("Hamza Ali");
  await unfold(page, "Payments received");
  await page.getByRole("button", { name: "Receipt", exact: true }).first().click();
  const [rc] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("menuitem", { name: /Print/ }).first().click(),
  ]);
  await expect(rc.locator("body")).toContainText("KH-RC-2026-0025");
});

test("a list that fails to load says so and recovers with Try again", async ({ page }) => {
  const be = new FakeBackend({ fail: new Set(["invoice_payments"]) });
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await expect(page.getByText("Couldn't load this page.")).toBeVisible();
  await expect(page.getByText("No invoices yet.")).toHaveCount(0);
  be.opts.fail = new Set();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Hamza Ali").first()).toBeVisible();
});

test("search with no results says so and can be cleared", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByRole("searchbox").fill("zzz");
  await expect(page.getByText("No invoices match your search or filter.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("Hamza Ali").first()).toBeVisible();
});
