import { expect, test } from "./test";
import type { Page } from "@playwright/test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// UX audit (Nov 2026): records have their own address, Back/Forward/Refresh keep the place, risky actions ask first,
// and the list sits beside the open record on a wide screen. Fake backend only (never the live database).

const hash = (page: Page) => page.evaluate(() => decodeURIComponent(window.location.hash));
/** One ticket with a customer part payment, so the ticket page has every box filled. */
function seedTicket(be: FakeBackend) {
  be.db.tickets!.push({ id: "t1", customer_name: "Ayesha Noor", customer_phone: "0300-1112223", tickets: 2, purchase_date: "2026-11-05", flight_from: "ISB", flight_to: "JED", travel_date: "2026-12-11", trip_type: "oneway", stops: [], return_date: null, return_stops: [], return_from: "", return_to: "", sell_price: 180000, buy_price: 165000, total_sell: 360000, total_buy: 330000, agency_id: "ag2", agency: "Fly Jinnah Desk", notes: "", invoice_id: null, created_at: "" } as never);
  be.db.agency_bills!.push({ id: "bt-t1", agency_id: "ag2", source: "ticket", ticket_id: "t1", quote_id: null, invoice_id: null, bill_date: "2026-11-05", description: "2 ticket(s) · isb → jed", amount: 330000, created_at: "" } as never);
  be.db.ticket_payments!.push({ id: "tp1", ticket_id: "t1", paid_on: "2026-11-06", amount: 150000, method: "cash", note: "", created_at: "" } as never);
}

test.describe("record addresses", () => {
  test("an invoice has its own address: direct link, refresh, Back and Forward", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.goto("/admin#invoices/KH-2026-0015");
    await expect(page.getByRole("heading", { name: "Hamza Ali", level: 1 })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Hamza Ali", level: 1 })).toBeVisible();
    expect(await hash(page)).toBe("#invoices/KH-2026-0015");

    await page.getByRole("button", { name: "Back to invoices" }).click();
    await expect.poll(() => hash(page)).toBe("#invoices");
    await expect(page.getByRole("heading", { name: "Invoices", level: 1 })).toBeVisible();

    await page.goBack();
    await expect.poll(() => hash(page)).toBe("#invoices/KH-2026-0015");
    await expect(page.getByRole("heading", { name: "Hamza Ali", level: 1 })).toBeVisible();
    await page.goForward();
    await expect.poll(() => hash(page)).toBe("#invoices");
  });

  test("opening an invoice from the list changes the address; Back returns to the list", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto("/admin#invoices");
    await page.getByText("Hamza Ali").first().click();
    await expect.poll(() => hash(page)).toBe("#invoices/KH-2026-0015");
    await page.goBack();
    await expect.poll(() => hash(page)).toBe("#invoices");
    await expect(page.getByRole("button", { name: "New invoice" })).toBeVisible();
  });

  test("an unknown invoice address says so instead of showing an empty page", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.goto("/admin#invoices/KH-2099-0001");
    await expect(page.getByText("Invoice KH-2099-0001 can't be found")).toBeVisible();
  });

  test("a ticket opens from its address; its agency bill shows airport codes in capitals", async ({ page }) => {
    const be = new FakeBackend();
    seedTicket(be);
    await useFakeBackend(page, be);
    await page.goto("/admin#tickets/t1");
    await expect(page.getByRole("heading", { name: "Ayesha Noor", level: 1 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Ayesha Noor", level: 1 })).toBeVisible();
    await page.goto("/admin#agency/ag2");
    await expect(page.getByText("2 ticket(s) · ISB → JED")).toBeVisible();
    expect(be.db.agency_bills!.find((b) => b.id === "bt-t1")!.description).toBe("2 ticket(s) · isb → jed"); // stored text untouched
  });

  test("an agency and an enquiry open from their addresses and survive a refresh", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.goto("/admin#agency/ag1");
    await expect(page.getByRole("heading", { name: "Al-Noor Hotels & Visa", level: 1 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Al-Noor Hotels & Visa", level: 1 })).toBeVisible();

    await page.goto("/admin#enquiries/e1");
    await expect(page.getByRole("heading", { name: "Farah Qureshi" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Farah Qureshi" })).toBeVisible();
  });

  test("a new ticket form has an address, and Back with unsaved changes asks first", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.goto("/admin#tickets");
    await page.getByRole("button", { name: "Add ticket" }).first().click();
    await expect.poll(() => hash(page)).toBe("#tickets/new");
    await page.getByLabel("Customer name").fill("Unsaved Person");
    await page.goBack();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    expect(await hash(page)).toBe("#tickets/new");
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Customer name")).toHaveValue("Unsaved Person");
  });
});

test.describe("risky actions and messages", () => {
  test("cancelling an invoice asks first; Keep it changes nothing; Undo restores", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.goto("/admin#invoices/KH-2026-0015");
    await page.getByRole("button", { name: "More" }).first().click();
    await page.getByRole("menuitem", { name: "Cancel invoice" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("Cancel invoice KH-2026-0015?")).toBeVisible();
    await dialog.getByRole("button", { name: "Keep it" }).click();
    expect(be.db.invoices!.find((i) => i.id === "i1")!.cancelled).toBeFalsy();

    await page.getByRole("button", { name: "More" }).first().click();
    await page.getByRole("menuitem", { name: "Cancel invoice" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Yes, cancel it" }).click();
    await expect(page.getByText("Invoice KH-2026-0015 cancelled.")).toBeVisible();
    await expect.poll(() => be.db.invoices!.find((i) => i.id === "i1")!.cancelled).toBe(true);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => be.db.invoices!.find((i) => i.id === "i1")!.cancelled).toBe(false);
  });

  test("a pay-by date before the invoice date is a warning; the invoice still saves", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.goto("/admin#invoices/new");
    await page.getByLabel("Customer name").fill("Date Check");
    await page.getByPlaceholder("e.g. 21-day Umrah package, per person").first().fill("Umrah");
    await page.getByLabel("Invoice date").fill("2026-11-24");
    await page.getByLabel("Pay by (optional)").fill("2026-11-20");
    await expect(page.getByText("The pay-by date is before the invoice date.")).toBeVisible();
    await page.getByRole("button", { name: "Save invoice" }).click();
    await expect(page.getByText(/Invoice saved\. The pay-by date is before the invoice date/)).toBeVisible();
    const inv = be.db.invoices!.find((i) => i.customer_name === "Date Check")!;
    expect(inv.due_date).toBe("2026-11-20");
    // After saving, the address is the new invoice's number, and Back doesn't return to an empty form.
    await expect.poll(() => hash(page)).toBe(`#invoices/${inv.number}`);
  });

  test("the invoice list and the invoice show the same lateness", async ({ page }) => {
    const be = new FakeBackend();
    be.db.invoices!.find((i) => i.id === "i1")!.due_date = "2026-01-01";
    await useFakeBackend(page, be);
    await page.goto("/admin#invoices");
    const row = page.getByRole("button", { name: /Hamza Ali/ }).first();
    await expect(row.getByText("Overdue")).toBeVisible();
    await row.click();
    await expect(page.getByRole("main").getByText("Overdue").first()).toBeVisible();
    await expect(page.getByRole("main").getByText("Partly paid").first()).toBeVisible();
  });

  test("enquiry status and note changes say they were saved; Delete is in More and asks first", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.goto("/admin#enquiries/e1");
    // At laptop width the enquiries list (with its own status filters) sits beside the open enquiry; act on the enquiry.
    await page.getByRole("button", { name: "Contacted", pressed: false }).and(page.locator(":not(aside *)")).click();
    await expect(page.getByText("Marked as Contacted.")).toBeVisible();
    await page.getByLabel("Private note (only visible here)").fill("Called back");
    await page.getByRole("button", { name: "Save note" }).click();
    await expect(page.getByText("Note saved.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Delete$/ })).toHaveCount(0);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Keep it" }).click();
    expect(be.db.enquiries!.some((e) => e.id === "e1")).toBe(true);
  });
});

test.describe("layout", () => {
  test("on a wide screen the list stays beside the open invoice", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin#invoices/KH-2026-0015");
    await expect(page.getByRole("heading", { name: "Hamza Ali", level: 1 })).toBeVisible();
    const list = page.getByRole("complementary", { name: "Invoices" });
    await expect(list).toBeVisible();
    await expect(list.getByRole("button", { name: /Hamza Ali/ })).toHaveAttribute("aria-current", "true");
  });

  for (const width of [320, 375, 390, 768]) {
    test(`no sideways page scrolling at ${width} px (invoices, invoice, tickets, ticket, agencies)`, async ({ page }) => {
      const be = new FakeBackend();
      seedTicket(be);
      await useFakeBackend(page, be);
      await page.setViewportSize({ width, height: 800 });
      for (const h of ["#invoices", "#invoices/KH-2026-0015", "#tickets", "#tickets/t1", "#agency", "#agency/ag1", "#enquiries/e1"]) {
        await page.goto(`/admin${h}`);
        await expect(page.getByRole("main")).toBeVisible();
        await page.waitForTimeout(150);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(over, h).toBeLessThanOrEqual(1);
      }
      // The invoice with its payment form open (at 320 px it used to scroll sideways before this project too).
      await page.goto("/admin#invoices/KH-2026-0015");
      await page.getByRole("main").getByRole("button", { name: "Record payment" }).first().click();
      await expect(page.locator("#pay-amount")).toBeVisible();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, "payment form").toBeLessThanOrEqual(1);
    });
  }

  test("phone: the invoice keeps Record payment within reach", async ({ page }) => {
    const be = new FakeBackend();
    await useFakeBackend(page, be);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/admin#invoices/KH-2026-0015");
    await page.mouse.wheel(0, 2000);
    await expect(page.getByRole("button", { name: "Record payment" }).last()).toBeInViewport();
  });
});
