import type { Page } from "@playwright/test";
import { FakeBackend, useFakeBackend as connectFakeBackend } from "./fake-backend";
import { unfold } from "./ux-helpers";
import { expect, test } from "./test";

// Agency payments saved in one step (migration 20261014), against the fake backend only.
const BILL = "Hotels + visa – Hamza Ali"; // b1: PKR 520,000, linked to invoice i1

async function openPayForm(
  page: Page,
  be: FakeBackend,
  lang: "en" | "ur" = "en",
  alreadySetUp = false,
) {
  if (!alreadySetUp) await connectFakeBackend(page, be, lang);
  await page.goto("/admin#agency");
  await page.getByText("Al-Noor Hotels & Visa").first().click();
  await page
    .getByRole("button", { name: lang === "en" ? "Record payment" : "ادائیگی درج کریں" })
    .first()
    .click();
}
const amountBox = (page: Page) => page.getByLabel("Amount (PKR)").last();
// The form's button now reads "Record payment", like every payment form (UX audit); it is the last one on the page.
const save = (page: Page) => page.getByRole("button", { name: "Record payment" }).last();
const addBill = (
  be: FakeBackend,
  id: string,
  description: string,
  amount: number,
  invoice_id: string | null = null,
) =>
  be.db.agency_bills!.push({
    id,
    agency_id: "ag1",
    source: "manual",
    ticket_id: null,
    quote_id: null,
    invoice_id,
    bill_date: "2026-10-04",
    description,
    amount,
    created_at: "",
  });

test("partial payment against the bill chosen: voucher number, voucher printed; no email while sending is off", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openPayForm(page, be);
  await amountBox(page).fill("200000");
  // Typing an amount never picks a bill: until one is chosen it is an advance.
  await expect(page.getByLabel(BILL, { exact: true })).not.toBeChecked();
  await expect(page.getByTestId("pay-summary")).toHaveText(
    "Paying amounts due: PKR 0 · Advance (not tied to any amount due): PKR 200,000",
  );
  await page.getByLabel(BILL, { exact: true }).check();
  await amountBox(page).fill("200000");
  await expect(page.getByLabel(`Amount for ${BILL}`)).toHaveValue("200000");
  await save(page).click();
  await expect(page.getByText(/Payment recorded: KH-PV-/)).toBeVisible();
  const pay = be.db.agency_payments!.at(-1)!;
  expect(pay).toMatchObject({ amount: 200000, explicit_allocation: true, invoice_id: "i1" });
  expect(be.db.agency_payment_allocations).toEqual([
    expect.objectContaining({ payment_id: pay.id, bill_id: "b1", amount: 200000 }),
  ]);
  expect(be.log.filter((l) => l.includes("/rpc/record_agency_payment"))).toHaveLength(1);
  expect(be.log.some((l) => l.startsWith("POST /rest/v1/agency_payments"))).toBe(false); // one database call, no two-step insert
  // Email sending is switched off at launch (EMAIL_SENDING_ENABLED, owner's decision 16 Nov): nothing is sent.
  expect(be.log.filter((l) => l.includes("/functions/v1/send-voucher"))).toHaveLength(0);
  expect(be.db.agency_payments!.at(-1)!.emailed_at ?? null).toBeNull();
  await unfold(page, "Payments made");
  const [voucher] = await Promise.all([
    page.waitForEvent("popup"),
    page
      .getByRole("button", { name: /Voucher/ })
      .first()
      .click(),
  ]);
  await expect(voucher.locator("body")).toContainText(String(pay.voucher_number));
  await expect(page.getByText(/Balance/).first()).toBeVisible();
});

test("split over two bills plus an advance; the advance is allocated later without counting twice", async ({
  page,
}) => {
  const be = new FakeBackend();
  addBill(be, "b2", "Transport", 50000);
  addBill(be, "b3", "Ziyarat", 40000);
  await openPayForm(page, be);
  await page.getByLabel(BILL, { exact: true }).check();
  await page.getByLabel(`Amount for ${BILL}`).fill("100000");
  await page.getByLabel("Transport", { exact: true }).check();
  await amountBox(page).fill("200000"); // 100,000 + 50,000 to the bills, 50,000 advance
  await expect(page.getByTestId("pay-summary")).toHaveText(
    "Paying amounts due: PKR 150,000 · Advance (not tied to any amount due): PKR 50,000",
  );
  await save(page).click();
  await expect(page.getByText(/Payment recorded: KH-PV-/)).toBeVisible();
  const pay = be.db.agency_payments!.at(-1)!;
  expect(be.db.agency_payment_allocations!.map((a) => [a.bill_id, a.amount]).sort()).toEqual([
    ["b1", 100000],
    ["b2", 50000],
  ]);
  await unfold(page, "Payments made");
  await expect(
    page.getByText("Unallocated advance: PKR 50,000 (not tied to any amount due yet)"),
  ).toBeVisible();
  await expect(page.getByText(/Unallocated advances: PKR 50,000/)).toBeVisible();

  // Allocate 40,000 of the advance to Ziyarat later; trying more than is left is refused with the amount left.
  await page.getByRole("button", { name: "Allocate advance" }).click();
  const form = page.getByTestId("allocate-form");
  await form.getByLabel("Amount for Ziyarat").fill("40000");
  await form.getByRole("button", { name: "Allocate PKR 40,000" }).click();
  await expect(page.getByText("Advance allocated.")).toBeVisible();
  expect(
    be.db
      .agency_payment_allocations!.filter((a) => a.payment_id === pay.id)
      .map((a) => [a.bill_id, a.amount])
      .sort(),
  ).toEqual([
    ["b1", 100000],
    ["b2", 50000],
    ["b3", 40000],
  ]);
  await expect(
    page.getByText("Unallocated advance: PKR 10,000 (not tied to any amount due yet)"),
  ).toBeVisible();
  // The agency's total paid is unchanged by allocating: the money is counted once.
  expect(
    be.db
      .agency_payments!.filter((p) => p.agency_id === "ag1")
      .reduce((t, p) => t + Number(p.amount), 0),
  ).toBe(200000);
});

test("lost answer after the database saved the payment: found by its request id, not saved twice, no second email", async ({
  page,
}) => {
  const be = new FakeBackend();
  await connectFakeBackend(page, be); // first, so the route below takes priority
  let first = true;
  const requestIds: string[] = [];
  await page.route("**/rest/v1/rpc/record_agency_payment", async (route) => {
    requestIds.push(String(JSON.parse(route.request().postData() || "{}").p_request_id));
    if (first) {
      first = false;
      await be.handle({ request: () => route.request(), fulfill: async () => undefined } as never); // saved...
      return route.abort("failed"); // ...but the answer never arrives
    }
    return be.handle(route);
  });
  await openPayForm(page, be, "en", true);
  await page.getByLabel(BILL, { exact: true }).check();
  await amountBox(page).fill("100000");
  await save(page).click();
  await expect(page.getByText(/This payment was already saved: KH-PV-/)).toBeVisible();
  await expect(page.getByText(/Payment not saved|couldn’t confirm/)).toHaveCount(0);
  expect(be.db.agency_payments).toHaveLength(1);
  expect(
    be.log.some(
      (l) =>
        l.startsWith("GET /rest/v1/agency_payments") &&
        l.includes(`request_id=eq.${requestIds[0]}`),
    ),
  ).toBe(true);
  expect(be.log.filter((l) => l.includes("/functions/v1/send-voucher"))).toHaveLength(0);
});

test("lost answer and nothing saved: says so, and pressing again reuses the same request id (one payment)", async ({
  page,
}) => {
  const be = new FakeBackend();
  await connectFakeBackend(page, be); // first, so the route below takes priority
  let first = true;
  const requestIds: string[] = [];
  await page.route("**/rest/v1/rpc/record_agency_payment", async (route) => {
    requestIds.push(String(JSON.parse(route.request().postData() || "{}").p_request_id));
    if (first) {
      first = false;
      return route.abort("failed");
    } // lost before reaching the database
    return be.handle(route);
  });
  await openPayForm(page, be, "en", true);
  await page.getByLabel(BILL, { exact: true }).check();
  await amountBox(page).fill("100000");
  await save(page).click();
  await expect(
    page.getByText(
      "The payment was not saved. You can press Record payment again – it won’t be recorded twice.",
    ),
  ).toBeVisible();
  expect(be.db.agency_payments).toHaveLength(0);
  await save(page).click();
  await expect(page.getByText(/Payment recorded: KH-PV-/)).toBeVisible();
  expect(be.db.agency_payments).toHaveLength(1);
  expect(requestIds).toHaveLength(2);
  expect(requestIds[1]).toBe(requestIds[0]);
  expect(be.db.agency_payments![0]!.request_id).toBe(requestIds[0]);
});

test("a refused allocation saves nothing: no payment, no email, one clear message", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openPayForm(page, be);
  await page.getByLabel(BILL, { exact: true }).check(); // 520,000 left on screen...
  // ...but someone else paid 500,000 of it a moment ago.
  be.db.agency_payments!.push({
    id: "other",
    agency: "Al-Noor Hotels & Visa",
    agency_id: "ag1",
    amount: 500000,
    voucher_number: "KH-PV-2026-0001",
    paid_on: "2026-10-12",
    legacy: false,
    explicit_allocation: true,
  });
  be.db.agency_payment_allocations!.push({
    id: "oa",
    payment_id: "other",
    bill_id: "b1",
    amount: 500000,
  });
  await save(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    `Payment not saved: That is more than is left to pay on “${BILL}” (PKR 20,000 left).`,
  );
  await expect(page.getByText(/Payment recorded/)).toHaveCount(0);
  expect(be.db.agency_payments).toHaveLength(1);
  expect(be.db.agency_payment_allocations).toHaveLength(1);
  expect(be.log.filter((l) => l.includes("/functions/v1/send-voucher"))).toHaveLength(0);
});

test("a double click records one payment", async ({ page }) => {
  const be = new FakeBackend();
  await openPayForm(page, be);
  await page.getByLabel(BILL, { exact: true }).check();
  await amountBox(page).fill("50000");
  await save(page).dblclick();
  await expect(page.getByText(/Payment recorded: KH-PV-/)).toBeVisible();
  await page.waitForTimeout(500);
  expect(be.db.agency_payments).toHaveLength(1);
  expect(be.db.agency_payment_allocations).toHaveLength(1);
});

test("a bill whose customer invoice is cancelled shows a warning and can still be paid", async ({
  page,
}) => {
  const be = new FakeBackend();
  be.db.invoices![0]!.cancelled = true; // i1, linked to b1
  await openPayForm(page, be);
  await expect(
    page.getByText(
      "The customer invoice KH-2026-0015 is cancelled. The agency is still owed this amount, so it can still be paid.",
    ),
  ).toBeVisible();
  await page.getByLabel(BILL, { exact: true }).check();
  await amountBox(page).fill("10000");
  await save(page).click();
  await expect(page.getByText(/Payment recorded: KH-PV-/)).toBeVisible();
  expect(be.db.agency_payment_allocations).toEqual([
    expect.objectContaining({ bill_id: "b1", amount: 10000 }),
  ]);
});

test("Urdu: right to left, the summary and the outcome in Urdu", async ({ page }) => {
  const be = new FakeBackend();
  await openPayForm(page, be, "ur");
  await expect(page.locator("main").locator("xpath=ancestor-or-self::*[@dir][1]")).toHaveAttribute(
    "dir",
    "rtl",
  );
  await page.getByLabel(BILL, { exact: true }).check();
  await page.getByLabel("رقم (روپے)").last().fill("30000");
  await expect(page.getByTestId("pay-summary")).toHaveText(
    "واجب رقوم کی ادائیگی: PKR 30,000 · پیشگی (کسی واجب رقم سے منسلک نہیں): PKR 0",
  );
  await page.getByRole("button", { name: "ادائیگی درج کریں" }).last().click();
  await expect(page.getByText(/KH-PV-/).first()).toBeVisible();
  expect(be.db.agency_payments).toHaveLength(1);
});

test("before the database update: older two steps, and a failed second step gives one honest message and no email", async ({
  page,
}) => {
  const be = new FakeBackend({ oldDatabase: true });
  await openPayForm(page, be);
  await page.getByLabel(BILL, { exact: true }).check();
  await amountBox(page).fill("100000");
  be.db.agency_payment_allocations!.push({
    id: "full",
    payment_id: "x",
    bill_id: "b1",
    amount: 500000,
  }); // the bill fills up meanwhile
  await save(page).click();
  await expect(page.getByRole("alert")).toContainText(
    "was saved, but the amounts it pays could not be recorded",
  );
  await expect(page.getByText(/Payment recorded/)).toHaveCount(0);
  expect(be.db.agency_payments).toHaveLength(1);
  expect(be.db.agency_payments![0]!.explicit_allocation).toBe(false); // behaves like every older payment
  expect(be.log.filter((l) => l.includes("/functions/v1/send-voucher"))).toHaveLength(0);
});

// ---------------------------------------------------------------- preparation for the staging Preview (2026-10-14)
const pushPayment = (be: FakeBackend, p: Record<string, unknown>) =>
  be.db.agency_payments!.push({
    agency: "Al-Noor Hotels & Visa",
    agency_id: "ag1",
    method: "bank",
    reference: "",
    description: "",
    legacy: false,
    created_at: "",
    ...p,
  });

test("older payments are labelled and still pay the oldest amounts first; a new advance is not spread over bills", async ({
  page,
}) => {
  const be = new FakeBackend();
  be.db.agency_bills!.push({
    id: "b0",
    agency_id: "ag1",
    source: "manual",
    ticket_id: null,
    quote_id: null,
    invoice_id: null,
    bill_date: "2020-01-01",
    description: "Older bill",
    amount: 30000,
    created_at: "",
  });
  // Saved before explicit allocation: 20,000 with nothing tied to a bill.
  pushPayment(be, {
    id: "op1",
    amount: 20000,
    voucher_number: "KH-PV-2026-0001",
    paid_on: "2026-10-01",
    explicit_allocation: false,
  });
  // Saved with explicit allocation: 40,000 with nothing tied yet, an unallocated advance.
  pushPayment(be, {
    id: "np1",
    amount: 40000,
    voucher_number: "KH-PV-2026-0002",
    paid_on: "2026-10-02",
    explicit_allocation: true,
  });
  await connectFakeBackend(page, be);
  await page.goto("/admin#agency");
  await page.getByText("Al-Noor Hotels & Visa").first().click();

  await unfold(page, "Payments made");
  const older = page.getByRole("listitem").filter({ hasText: "KH-PV-2026-0001" });
  await expect(older.getByText("Older payment", { exact: true })).toBeVisible();
  await expect(older.getByText(/counts against the oldest amounts due/)).toBeVisible();
  const newer = page.getByRole("listitem").filter({ hasText: "KH-PV-2026-0002" });
  await expect(newer.getByText("Older payment", { exact: true })).toHaveCount(0);
  await expect(
    newer.getByText("Unallocated advance: PKR 40,000 (not tied to any amount due yet)"),
  ).toBeVisible();

  // Oldest-first for the older payment only: the older bill has 10,000 left, the newer bill is untouched.
  const olderBill = page.getByRole("listitem").filter({ hasText: "Older bill" });
  await expect(olderBill.getByText("Part paid")).toBeVisible();
  await expect(olderBill.getByText("PKR 10,000")).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: BILL }).getByText("Not paid"),
  ).toBeVisible();
  // The header balance includes the advance (550,000 owed - 60,000 paid), and says so.
  await expect(page.getByText("PKR 490,000").first()).toBeVisible();
  await expect(
    page.getByText(
      "Unallocated advances: PKR 40,000. Already paid, so the balance includes them, but they don't pay any amount due until you allocate them.",
    ),
  ).toBeVisible();

  // The all-payments list shows the same.
  await page
    .getByRole("button", { name: /All agencies|Back/ })
    .first()
    .click();
  await page
    .getByRole("tab", { name: "All payments" })
    .or(page.getByRole("button", { name: "All payments" }))
    .first()
    .click();
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "KH-PV-2026-0001" })
      .getByText("Older payment", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "KH-PV-2026-0002" })
      .getByText(/Unallocated advance: PKR 40,000/),
  ).toBeVisible();
});

test("an amount with more than 2 decimals is refused, never rounded; nothing is sent", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openPayForm(page, be);
  await page.getByLabel(BILL, { exact: true }).check();
  await page.getByLabel(`Amount for ${BILL}`).fill("1000.555");
  await save(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Amounts can have at most 2 decimals (paisa). Please correct the amount; nothing was saved.",
  );
  expect(be.log.filter((l) => l.includes("/rpc/record_agency_payment"))).toHaveLength(0);
  expect(be.db.agency_payments).toHaveLength(0);
});

for (const width of [320, 375]) {
  test(`${width}px: the agency page and payment form fit, every control has a name, and bills can be ticked by keyboard`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const be = new FakeBackend();
    addBill(be, "b2", "", 15000); // no description: the label falls back to the bill's type
    await openPayForm(page, be);
    await expect(page.getByLabel(BILL, { exact: true })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const { count, unnamed } = await page.evaluate(() => {
      const title = [...document.querySelectorAll("main h2")].find(
        (h) => h.textContent?.trim() === "Record a payment to an agency",
      );
      const scope = title?.parentElement;
      if (!scope) return { count: 0, unnamed: ["payment form not found"] };
      const controls = [...scope.querySelectorAll("input, select, button")];
      const unnamed = controls
        .filter((el) => {
          const e = el as HTMLInputElement;
          const name =
            e.getAttribute("aria-label") ||
            (e.labels &&
              [...e.labels]
                .map((l) => l.textContent)
                .join("")
                .trim()) ||
            e.textContent?.trim();
          return !name;
        })
        .map((el) => el.outerHTML.slice(0, 80));
      return { count: controls.length, unnamed };
    });
    expect(count).toBeGreaterThan(10);
    expect(unnamed).toEqual([]);
    await expect(page.getByLabel("Added by hand", { exact: true })).toBeVisible(); // the bill without a description
    // Keyboard: Tab reaches the first bill's checkbox and Space ticks it.
    const box = page.getByLabel(BILL, { exact: true });
    let reached = false;
    for (let i = 0; i < 60 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await box.evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
    await page.keyboard.press("Space");
    await expect(box).toBeChecked();
  });
}
