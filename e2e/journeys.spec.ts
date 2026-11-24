import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// Whole journeys through the redesigned admin, against the fake backend only (test records, never real ones).
// Set SHOTS_DIR to also save a screenshot at each checked step (used for the development log).
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
};
const FIRST = { timeout: 30_000 };

async function addTicket(page: Page) {
  await page.getByRole("button", { name: "Add ticket" }).first().click();
  await page.getByRole("textbox", { name: "Customer name" }).fill("Test Traveller (journey)");
  await page.getByRole("textbox", { name: "Phone / WhatsApp" }).fill("0300-0000001");
  await page.getByRole("textbox", { name: "Flight from" }).first().pressSequentially("LHE");
  await page.getByRole("textbox", { name: "Flight to" }).first().pressSequentially("MED");
  await page.getByLabel("Travelling date").fill("2027-02-10");
  await page.getByLabel(/Selling price per ticket/).fill("150000");
  await page.getByLabel(/Purchasing price per ticket/).fill("140000");
  await page.getByRole("combobox", { name: "Agency" }).selectOption({ label: "Fly Jinnah Desk" });
  await page.getByRole("button", { name: "Save ticket" }).click();
  await expect(page.getByText("Ticket saved.")).toBeVisible();
}

test("ticket: add one, open it, and every detail section and figure is there", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#tickets");
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets", FIRST);
  await addTicket(page);
  await page.getByText("Test Traveller (journey)").first().click();
  for (const h of ["Ticket details", "Selling details", "Purchasing details", "Customer payments"])
    await expect(page.getByRole("heading", { name: h }).first()).toBeVisible();
  // The figures come from the saved record: 150,000 sold, 140,000 bought, 10,000 gross profit.
  await expect(page.getByText(/150,000/).first()).toBeVisible();
  await expect(page.getByText(/140,000/).first()).toBeVisible();
  await expect(page.getByText(/10,000/).first()).toBeVisible();
  const tk = be.db.tickets!.at(-1)!;
  expect([tk.total_sell, tk.total_buy]).toEqual([150000, 140000]);
  await shot(page, "j-ticket-detail");
});

test("approve a quote in the screen: agency owed and invoice created; Profit then shows the booking", async ({ page }) => {
  const be = new FakeBackend();
  be.db.package_quotes!.push({
    id: "qj", quote_number: "KH-Q-2026-0042", title: "15 nights Umrah (test)", customer_name: "Test Family (journey)",
    customer_phone: "0300-0000002", travellers: 2, inputs: {}, per_person_pkr: 400000, total_pkr: 800000, notes: "",
    created_at: "2026-11-01T10:00:00Z", status: "draft", ticket_mode: "none",
  });
  const invoicesBefore = be.db.invoices!.length;
  await useFakeBackend(page, be);
  await page.goto("/admin#builder");
  await expect(page.getByText("KH-Q-2026-0042").first()).toBeVisible(FIRST);
  await page.getByRole("button", { name: "Open" }).first().click();
  await page.getByRole("button", { name: "Customer approved" }).first().click();
  const panel = page.locator("#approve-panel");
  await expect(panel.getByRole("heading", { name: "Customer approved this package" })).toBeVisible();
  await panel.getByRole("combobox").first().selectOption({ label: "Al-Noor Hotels & Visa" });
  await shot(page, "j-approve-form");
  await panel.getByRole("button", { name: "Approve and record" }).click();
  await expect(page.getByText(/Approved\. Invoice KH-.* created/)).toBeVisible();

  // Exactly one new invoice, for the quote's customer and price; the quote is approved.
  expect(be.db.invoices!.length).toBe(invoicesBefore + 1);
  const inv = be.db.invoices!.at(-1)!;
  expect(inv.customer_name).toBe("Test Family (journey)");
  expect(be.db.package_quotes!.find((q) => q.id === "qj")!.status).toBe("approved");
  await shot(page, "j-approved");

  await page.getByRole("button", { name: "Profit" }).first().click();
  await expect(page.locator("#admin-main h1")).toBeVisible();
  await expect(page.getByText("Test Family (journey)").first().or(page.getByText(/800,000/).first())).toBeVisible();
  await shot(page, "j-profit");
});

test("estimator: with a rate missing the visitor is asked to request a quote; with rates the range shows", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#estimator");
  await expect(page.getByRole("heading", { name: "What a visitor would see" })).toBeVisible(FIRST);
  await expect(page.getByText(/visitor is asked to request a quote/)).toBeVisible();
  await page.getByRole("combobox", { name: "Package" }).selectOption({ label: "Standard Umrah (15 days)" });
  await page.getByRole("spinbutton", { name: "Standard Umrah (15 days)" }).fill("300000");
  await expect(page.getByText("Estimate shown on the website")).toBeVisible();
  // 300,000 with the default ±8% range, in the website's lakh grouping: 2,76,000 – 3,24,000.
  await expect(page.getByText("PKR 2,76,000 – PKR 3,24,000")).toBeVisible();
  await shot(page, "j-estimator");
});

test("ticket payments: a customer part payment and an agency payment update every balance; overpaying is refused", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#tickets");
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets", FIRST);
  await addTicket(page);
  await page.getByText("Test Traveller (journey)").first().click();
  const tk = be.db.tickets!.at(-1)!;

  await page.getByRole("button", { name: "Record customer payment" }).click();
  await page.getByLabel("Amount (PKR)").fill("200000");
  await page.getByRole("button", { name: "Record payment", exact: true }).click();
  await expect(page.getByText(/cannot exceed the remaining customer balance/)).toBeVisible();
  expect((be.db.ticket_payments ?? []).filter((p) => p.ticket_id === tk.id)).toHaveLength(0);

  await page.getByLabel("Amount (PKR)").fill("50000");
  await page.getByRole("button", { name: "Record payment", exact: true }).click();
  await expect(page.getByText("Payment saved.")).toBeVisible();
  await expect.poll(() => (be.db.ticket_payments ?? []).filter((p) => p.ticket_id === tk.id).length).toBe(1);
  await expect(page.getByText("PKR 100,000").first()).toBeVisible(); // customer remaining 150,000 − 50,000

  // Agency payments for a ticket go through the database function save_ticket_agency_payment (the fake backend
  // only acknowledges it), so the check here is exactly what the screen asks the database to record.
  const sent: Array<Record<string, unknown>> = [];
  page.on("request", (r) => { if (r.url().includes("/rpc/save_ticket_agency_payment")) sent.push(r.postDataJSON()); });
  await page.getByRole("button", { name: "Record agency payment" }).click();
  await page.getByLabel("Amount (PKR)").fill("150000");
  await page.getByRole("button", { name: "Record payment", exact: true }).click();
  await expect(page.getByText(/cannot exceed the remaining agency balance/)).toBeVisible();
  expect(sent).toHaveLength(0);
  await page.getByLabel("Amount (PKR)").fill("140000");
  await page.getByRole("button", { name: "Record payment", exact: true }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ p_ticket_id: tk.id, p_payment_id: null, p_amount: 140000 });
  await shot(page, "j-ticket-paid");
});

for (const width of [390, 1024, 1280, 1568]) {
  test(`${width}px: the invoice payment form keeps every field inside its box, even with an error showing`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await useFakeBackend(page, new FakeBackend());
    await page.goto("/admin#invoices");
    await page.getByText("Hamza Ali").first().click(FIRST);
    await page.getByRole("button", { name: "Record payment" }).last().click();
    await page.locator("#pay-amount").fill("999999999");
    await page.locator("#pay-form").getByRole("button", { name: /Record payment/ }).click();
    await expect(page.locator("#pay-amount-err")).toBeVisible();
    // Found on staging at 1568 px: the amount's error ran over the date field. Each field now has its own column.
    expect(await page.locator("#pay-form").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const [d, a] = await Promise.all([page.locator("#pay-date").boundingBox(), page.locator("#pay-amount-err").boundingBox()]);
    const overlaps = d!.x < a!.x + a!.width && a!.x < d!.x + d!.width && d!.y < a!.y + a!.height && a!.y < d!.y + d!.height;
    expect(overlaps).toBe(false);
  });
}

test("new invoice: missing name and missing line are shown at their fields (D3), focus goes there, and nothing is sent", async ({ page }) => {
  const be = new FakeBackend();
  const before = be.db.invoices!.length;
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByRole("button", { name: "New invoice" }).click(FIRST);
  await page.getByRole("button", { name: "Save invoice" }).click();
  const name = page.getByRole("textbox", { name: "Customer name" });
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toBeFocused();
  await expect(page.locator("#inv-name-err")).toHaveText("Please enter the customer name.");
  await expect(page.locator("#inv-items-err")).toHaveText("Please add at least one line with a description.");
  await name.fill("Test Customer (journey)");
  await expect(page.locator("#inv-name-err")).toHaveCount(0);
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect(page.locator("#inv-item-0")).toBeFocused();
  expect(be.db.invoices!.length).toBe(before);
  await page.locator("#inv-item-0").fill("Test line");
  await expect(page.locator("#inv-items-err")).toHaveCount(0);
  await page.getByRole("button", { name: "Save invoice" }).click();
  await expect.poll(() => be.db.invoices!.length).toBe(before + 1);
});

test("deleting a ticket asks in the one dialog, lists what goes with it, and Keep it changes nothing", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#tickets");
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets", FIRST);
  await addTicket(page);
  await page.getByText("Test Traveller (journey)").first().click();
  const before = be.db.tickets!.length;
  await page.getByRole("button", { name: "More" }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dlg = page.getByRole("alertdialog");
  await expect(dlg).toContainText("Delete the ticket for Test Traveller (journey)?");
  await expect(dlg).toContainText("0 customer payments");
  await expect(dlg.getByRole("button", { name: "Keep it" })).toBeFocused();
  await dlg.getByRole("button", { name: "Keep it" }).click();
  await expect(dlg).toBeHidden();
  expect(be.db.tickets!.length).toBe(before);
  await page.getByRole("button", { name: "More" }).first().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, delete ticket and payments" }).click();
  await expect.poll(() => be.db.tickets!.length).toBe(before - 1);
});
