import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";
import { unfold } from "./ux-helpers";

// Final completion (17 Nov plan, D2): the last five actions that confirmed in their own way now use the one
// confirmation dialog – Keep it first and focused, Esc keeps, nothing happens until the red button is pressed.
// What each action deletes, and how, is unchanged. Fake backend only.
const FIRST = { timeout: 30_000 };
const dialog = (page: Page) => page.getByRole("alertdialog");

/** Opens the dialog, checks it, keeps (Esc), then opens it again and confirms. */
async function keepThenConfirm(page: Page, open: () => Promise<void>, title: string | RegExp, confirm: string) {
  await open();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole("heading")).toHaveText(title);
  await expect(dialog(page).getByRole("button").first()).toBeFocused(); // the safe choice comes first
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await open();
  await dialog(page).getByRole("button", { name: confirm }).click();
  await expect(dialog(page)).toHaveCount(0);
}

test("delete invoice: one dialog; Esc keeps it; Yes, delete it removes it", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click(FIRST);
  const open = async () => { await page.getByRole("button", { name: "More" }).click(); await page.getByRole("menuitem", { name: "Delete" }).click(); };
  await open();
  await expect(dialog(page)).toContainText("This removes the invoice and all its payments and receipts.");
  await page.keyboard.press("Escape");
  expect(be.db.invoices!.some((i) => i.id === "i1")).toBe(true);
  await keepThenConfirm(page, open, "Delete invoice KH-2026-0015?", "Yes, delete it");
  await expect(page.getByText("Invoice deleted.")).toBeVisible(); // found on staging 16 Nov: it used to say "Enquiry deleted."
  await expect.poll(() => be.db.invoices!.some((i) => i.id === "i1")).toBe(false);
});

test("delete a customer payment: one dialog naming amount and receipt; Keep it changes nothing", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click(FIRST);
  await unfold(page, "Payments received");
  const open = async () => { await page.getByRole("button", { name: "Receipt", exact: true }).first().click(); await page.getByRole("menuitem", { name: "Delete payment" }).click(); };
  await open();
  await expect(dialog(page)).toContainText("Delete the payment of PKR 300,000 (receipt KH-RC-2026-0025)?");
  await dialog(page).getByRole("button", { name: "Keep it" }).click();
  expect(be.db.invoice_payments!.some((p) => p.id === "p1")).toBe(true);
  await keepThenConfirm(page, open, "Delete this payment?", "Delete payment");
  await expect.poll(() => be.db.invoice_payments!.some((p) => p.id === "p1")).toBe(false);
});

test("remove an attached file: one dialog naming the file; Keep it keeps it", async ({ page }) => {
  const be = new FakeBackend();
  be.db.attachments!.push({ id: "att1", invoice_id: null, invoice_payment_id: "p1", agency_payment_id: null, path: "invoices/p1/slip.jpg", file_name: "slip.jpg", content_type: "image/jpeg", size_bytes: 1000, created_at: "2026-11-05T10:00:00Z" });
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click(FIRST);
  await unfold(page, "Payments received"); // the file is attached to a payment
  const open = () => page.getByRole("button", { name: "Remove file: slip.jpg" }).click();
  await open();
  await expect(dialog(page)).toContainText("The file is deleted from storage. Nothing else changes.");
  await dialog(page).getByRole("button", { name: "Keep it" }).click();
  expect(be.db.attachments!).toHaveLength(1);
  await keepThenConfirm(page, open, "Remove “slip.jpg”?", "Remove file");
  await expect.poll(() => be.db.attachments!.length).toBe(0);
});

test("delete quote: one dialog; Esc keeps; Delete quote removes the draft", async ({ page }) => {
  const be = new FakeBackend();
  be.db.package_quotes!.push({
    id: "qd", quote_number: "KH-Q-2026-0066", title: "Draft (dialog test)", customer_name: "Test", customer_phone: "",
    travellers: 1, inputs: {}, per_person_pkr: 1, total_pkr: 1, notes: "", created_at: "2026-11-01T10:00:00Z", status: "draft", ticket_mode: "none",
  });
  await useFakeBackend(page, be);
  await page.goto("/admin#builder");
  await expect(page.getByText("KH-Q-2026-0066").first()).toBeVisible(FIRST);
  const open = async () => { await page.getByRole("button", { name: /More/ }).first().click(); await page.getByRole("menuitem", { name: "Delete" }).click(); };
  await keepThenConfirm(page, open, "Delete quote KH-Q-2026-0066?", "Delete quote");
  await expect.poll(() => be.db.package_quotes!.some((q) => q.id === "qd")).toBe(false);
});

test("cancelled invoice with money received: the amount stays visible (page and list), EN and UR; nothing else changes", async ({ page }) => {
  const be = new FakeBackend();
  const inv = be.db.invoices!.find((i) => i.id === "i1")!;
  inv.cancelled = true;
  const before = JSON.stringify([be.db.invoice_payments, be.db.agency_bills]);
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByRole("button", { name: /^Cancelled/ }).click(FIRST);
  await expect(page.getByText("PKR 300,000 received")).toBeVisible();
  await page.getByText("Hamza Ali").first().click();
  await expect(page.getByRole("note")).toHaveText("PKR 300,000 was received on this invoice before it was cancelled (1 receipt). It is not counted in sales. No refund has been recorded in this system.");
  await page.getByRole("button", { name: "اردو" }).click();
  await expect(page.getByRole("note")).toContainText("منسوخی سے پہلے وصول ہو چکے تھے");
  expect(JSON.stringify([be.db.invoice_payments, be.db.agency_bills])).toBe(before); // display only
});

test("cancelled invoice with nothing received shows no money note", async ({ page }) => {
  const be = new FakeBackend();
  be.db.invoices!.find((i) => i.id === "i1")!.cancelled = true;
  be.db.invoice_payments = [];
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByRole("button", { name: /^Cancelled/ }).click(FIRST); // the list opens on "To collect"
  await page.getByText("Hamza Ali").first().click(FIRST);
  await expect(page.getByText("This invoice is cancelled and is not counted in sales.").first()).toBeVisible();
  await expect(page.getByRole("note")).toHaveCount(0);
});

test("cancelled invoice, two payments: '2 receipts'; amount, received and status stay visible", async ({ page }) => {
  const be = new FakeBackend();
  be.db.invoices!.find((i) => i.id === "i1")!.cancelled = true;
  be.db.invoice_payments!.push({ ...be.db.invoice_payments![0]!, id: "p2", receipt_number: "KH-RC-2026-0026", amount: 100000, request_id: null });
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByRole("button", { name: /^Cancelled/ }).click(FIRST);
  await expect(page.getByText("PKR 400,000 received")).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/cancelled-list.png`, fullPage: true });
  await page.getByText("Hamza Ali").first().click();
  await expect(page.getByRole("note")).toContainText("(2 receipts)");
  const main = page.locator("#admin-main");
  await expect(main.getByText("Cancelled").first()).toBeVisible();          // status
  await expect(main.getByText("PKR 707,500").first()).toBeVisible();        // invoice amount
  await expect(main.getByText("PKR 400,000").first()).toBeVisible();        // received
  await unfold(page, "Payments received");
  await expect(main.getByText("KH-RC-2026-0025")).toBeVisible();            // both receipts listed
  await expect(main.getByText("KH-RC-2026-0026")).toBeVisible();
  // Display only (owner's decision 16 Nov): the figure stays, labelled as not payable.
  await expect(main.getByText("Remaining balance – not payable (invoice cancelled)")).toBeVisible();
  await expect(main.getByText("PKR 307,500")).toBeVisible();
  await expect(main.getByText("Balance due", { exact: true })).toHaveCount(0);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/cancelled-invoice.png`, fullPage: true });
  await page.getByRole("button", { name: "اردو" }).click();
  await expect(page.getByRole("note")).toContainText("2 رسیدیں");
  await expect(page.locator("#admin-main").getByText("باقی رقم – قابلِ ادائیگی نہیں (انوائس منسوخ)")).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/cancelled-invoice-ur.png`, fullPage: true });
});

test("email sending is off: emailing a receipt sends nothing and says so; the voucher email box is off", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click(FIRST);
  await unfold(page, "Payments received");
  await page.getByRole("button", { name: "Receipt", exact: true }).first().click();
  await page.getByRole("menuitem", { name: "Email receipt" }).click();
  await page.getByPlaceholder("Send to").first().fill("customer@example.com");
  await page.getByRole("button", { name: "Send", exact: true }).first().click();
  await expect(page.getByText(/Sending email from the admin is switched off for now/)).toBeVisible();
  expect(be.log.filter((l) => l.includes("/functions/v1/"))).toHaveLength(0);
  await page.goto("/admin#agency");
  await page.getByRole("button", { name: "Record payment" }).first().click();
  const box = page.getByRole("checkbox", { name: /Email the voucher/ });
  await expect(box).toBeDisabled();
  await expect(box).not.toBeChecked();
});
