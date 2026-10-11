import { expect, test } from "@playwright/test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// Agencies, tickets and quotes in the real admin, against the fake backend (never the live database).

test("pay an agency: oldest amount ticked, voucher number given, voucher printed and emailed", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#agency");
  await page.getByText("Al-Noor Hotels & Visa").first().click();
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await page
    .getByLabel(/Amount/)
    .first()
    .fill("200000");
  await page
    .getByRole("button", { name: /^(Save payment|Record payment|Pay)/ })
    .last()
    .click();
  await expect(page.getByText(/Payment recorded: KH-PV-/)).toBeVisible();
  const pay = be.db.agency_payments!.at(-1)!;
  expect(Number(pay.amount)).toBe(200000);
  expect(be.db.agency_payment_allocations!.at(-1)).toMatchObject({
    payment_id: pay.id,
    bill_id: "b1",
    amount: 200000,
  });

  const [voucher] = await Promise.all([
    page.waitForEvent("popup"),
    page
      .getByRole("button", { name: /Voucher/ })
      .first()
      .click(),
  ]);
  await expect(voucher.locator("body")).toContainText(String(pay.voucher_number));
  // "Email the voucher to the agency" is ticked by default when the agency has an email: sent on save, and tracked.
  await expect.poll(() => be.db.agency_payments!.at(-1)!.emailed_at).toBeTruthy();
  expect(be.db.agency_payments!.at(-1)!.emailed_to).toBe("accounts@alnoor-example.pk");
  await expect(page.getByRole("button", { name: "Email again" }).first()).toBeVisible();
});

test("add a return ticket with connecting airports, then edit it", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#tickets");
  await page.getByRole("button", { name: "Add ticket" }).first().click();
  await page.getByRole("textbox", { name: "Customer name" }).fill("Junaid Akhtar");
  await page.getByRole("radio", { name: "Return" }).click();
  await page.getByRole("textbox", { name: "Phone / WhatsApp" }).fill("0300-7654321");
  await page.getByRole("textbox", { name: "Flight from" }).first().pressSequentially("ISB");
  await page.getByRole("textbox", { name: "Flight to" }).first().pressSequentially("JED");
  await page.getByRole("button", { name: "Add connecting airport" }).first().click();
  await page.getByRole("textbox", { name: "Connecting airport 1" }).pressSequentially("DXB");
  await page.getByRole("button", { name: "Same airports as outbound, reversed" }).click();
  await page.getByLabel("Travelling date").fill("2026-12-14");
  await page.getByLabel("Return date").fill("2027-01-04");
  await page.getByLabel(/Selling price per ticket/).fill("175000");
  await page.getByLabel(/Purchasing price per ticket/).fill("162000");
  await page.getByRole("combobox", { name: "Agency" }).selectOption({ label: "Fly Jinnah Desk" });
  await page.getByRole("button", { name: "Save ticket" }).click();
  await expect(page.getByText("Ticket saved.")).toBeVisible();
  const tk = be.db.tickets!.at(-1)!;
  expect(tk).toMatchObject({
    customer_name: "Junaid Akhtar",
    trip_type: "return",
    flight_from: "ISB",
    flight_to: "JED",
    stops: ["DXB"],
    total_sell: 175000,
    total_buy: 162000,
  });
  expect(tk).toMatchObject({ return_from: "JED", return_to: "ISB", return_stops: ["DXB"] });
  expect(
    be.db.agency_bills!.some((b) => b.ticket_id === tk.id && Number(b.amount) === 162000),
  ).toBe(true);
  await expect(page.getByText(/ISB/).first()).toBeVisible();

  // Edit: change the selling price; the saved ticket is updated, not duplicated.
  await page.getByText("Junaid Akhtar").first().click();
  await page.getByRole("button", { name: /Edit/ }).first().click();
  await page.getByLabel(/Selling price per ticket/).fill("180000");
  await page.getByRole("button", { name: "Save ticket" }).click();
  await expect.poll(() => be.db.tickets!.find((x) => x.id === tk.id)!.total_sell).toBe(180000);
  expect(be.db.tickets).toHaveLength(1);
});

test("approve a quote (invoice + amount owed), then undo it in one step", async ({ page }) => {
  const be = new FakeBackend();
  be.db.package_quotes!.push({
    id: "q1",
    quote_number: "KH-Q-2026-0009",
    title: "20 nights Umrah",
    customer_name: "Farah Qureshi",
    customer_phone: "0333-5127764",
    travellers: 2,
    inputs: {},
    per_person_pkr: 497250,
    total_pkr: 994500,
    notes: "",
    created_at: "2026-10-09T10:00:00Z",
    status: "draft",
    ticket_mode: "none",
  });
  await useFakeBackend(page, be);
  await page.goto("/admin#builder");
  await expect(page.getByText("KH-Q-2026-0009").first()).toBeVisible();
  // Approving is exercised through the database function the screen calls; then the screen's Undo is tested.
  const res = await page.evaluate(async () => {
    const r = await fetch("https://fnkuzeheqyewmvuutoaw.supabase.co/rest/v1/rpc/approve_quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        p_quote_id: "q1",
        p_agency_id: "ag1",
        p_riyal: 75,
        p_hotel_amount: 600000,
        p_hotel_desc: "Hotels + visa",
        p_ticket_mode: "none",
        p_ticket_amount: 0,
        p_ticket_id: null,
        p_invoice: {
          customer_name: "Farah Qureshi",
          items: [{ description: "20 nights Umrah", qty: 2, unit_price: 497250 }],
        },
      }),
    });
    return r.json();
  });
  expect(res.invoice_number).toMatch(/^KH-/);
  expect(be.db.agency_bills!.filter((b) => b.quote_id === "q1")).toHaveLength(1);
  await page.reload();
  await page.getByRole("button", { name: "Open" }).first().click();
  await page.getByRole("button", { name: "Undo approval" }).first().click();
  await page.getByRole("button", { name: "Undo approval" }).last().click();
  await expect(page.getByText("Approval undone.")).toBeVisible();
  expect(be.db.package_quotes!.find((q) => q.id === "q1")!.status).toBe("draft");
  expect(be.db.agency_bills!.filter((b) => b.quote_id === "q1")).toHaveLength(0);
  expect(be.log.filter((l) => l.includes("/rpc/undo_quote_approval"))).toHaveLength(1);
  expect(be.log.some((l) => l.startsWith("DELETE /rest/v1/agency_bills"))).toBe(false);
});
