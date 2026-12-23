import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { AdminI18nContext, adminDicts } from "@/lib/admin-i18n";
import { InvoicesTab, MoneyOverview, dueStateOf, money, type Accounts, type AccountsCtx, type Invoice } from "./admin-accounts";
import { AgencyTab } from "./admin-agencies";
import { buildProfit } from "./admin-reports";

vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({}) }));

const ym = new Date().toLocaleDateString("en-CA").slice(0, 7);
const data: Accounts = {
  invoices: [
    { id: "a", number: "KH-2026-0001", enquiry_id: null, customer_name: "Ali Khan", customer_phone: "0300-1111111", issue_date: `${ym}-02`, due_date: null, items: [{ description: "21-day Umrah", qty: 2, unit_price: 350000 }], discount: 0, total: 700000, notes: "", cancelled: false, created_at: "", customer_email: "", group_name: "", last_reminded_at: null },
    { id: "b", number: "KH-2026-0002", enquiry_id: null, customer_name: "Sara Ahmed", customer_phone: "", issue_date: `${ym}-03`, due_date: null, items: [{ description: "15-day Umrah", qty: 1, unit_price: 250000 }], discount: 0, total: 250000, notes: "", cancelled: false, created_at: "", customer_email: "", group_name: "", last_reminded_at: null },
    { id: "c", number: "KH-2026-0003", enquiry_id: null, customer_name: "Cancelled Person", customer_phone: "", issue_date: `${ym}-04`, due_date: null, items: [{ description: "x", qty: 1, unit_price: 999999 }], discount: 0, total: 999999, notes: "", cancelled: true, created_at: "", customer_email: "", group_name: "", last_reminded_at: null },
  ],
  payments: [
    { id: "p1", receipt_number: "KH-RC-2026-0001", created_at: "2026-01-01T00:00:00Z", invoice_id: "a", paid_on: `${ym}-05`, amount: 300000, method: "bank", reference: "" },
    { id: "p2", receipt_number: "KH-RC-2026-0002", created_at: "2026-01-01T00:00:00Z", invoice_id: "b", paid_on: `${ym}-05`, amount: 250000, method: "cash", reference: "" },
  ],
  agency: [
    { ticket_id: null, id: "g1", voucher_number: "KH-PV-2026-0001", agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", paid_from: "", created_at: "", emailed_at: null, emailed_to: null, agency: "Al Noor Visas", agency_id: "ag1", legacy: false, explicit_allocation: false, invoice_id: "a", paid_on: `${ym}-06`, amount: 100000, method: "bank", reference: "", description: "2 visas" },
    { ticket_id: null, id: "g2", voucher_number: "KH-PV-2026-0002", agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", paid_from: "", created_at: "", emailed_at: null, emailed_to: null, agency: "Al Noor Visas", agency_id: "ag1", legacy: false, explicit_allocation: false, invoice_id: null, paid_on: `${ym}-07`, amount: 50000, method: "bank", reference: "", description: "" },
  ],
  attachments: [],
  agencies: [
    { id: "ag1", name: "Al Noor Visas", kind: "package", contact: "Imran", phone: "", email: "accounts@alnoor.pk", address: "", notes: "", created_at: "" },
    { id: "ag2", name: "Sky Tickets", kind: "ticketing", contact: "", phone: "", email: "", address: "", notes: "", created_at: "" },
  ],
  bills: [
    // Package for Ali Khan's booking: 200k owed to Al Noor; 100k paid against it, 50k paid as an advance -> 50k left
    { id: "bl1", agency_id: "ag1", source: "package", ticket_id: null, quote_id: "q1", invoice_id: "a", bill_date: `${ym}-02`, description: "Hotels + visa Ali Khan", amount: 200000, created_at: "" },
    // A ticket sale owed to Sky Tickets (not part of a booking)
    { id: "bl2", agency_id: "ag2", source: "ticket", ticket_id: "t1", quote_id: null, invoice_id: null, bill_date: `${ym}-03`, description: "2 ticket(s) · Bilal", amount: 360000, created_at: "" },
  ],
  allocations: [{ id: "al1", payment_id: "g1", bill_id: "bl1", amount: 100000 }],
  tickets: [{ id: "t1", customer_name: "Bilal", agency_id: "ag2", invoice_id: null, purchase_date: `${ym}-03`, total_sell: 400000, total_buy: 360000, customer_phone: "", travel_date: null, flight_from: "", flight_to: "" }],
  ticketPayments: [],
};
const ctx: AccountsCtx = { payment: { bankName: "Meezan Bank", accountTitle: "Karwan-e-Hasnat", accountNumber: "0101", iban: "", jazzCash: "", easypaisa: "" }, groups: ["Ramadan group"] };

// The invoices list opens on "To collect" and keeps history sections folded (UX audit, Nov 2026); these helpers
// show everything, as a member of staff would with one tap.
const showAll = () => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${adminDicts.en.acFilterAll}`) }));
const unfold = (title: string) => { const b = screen.getByRole("button", { name: title }); if (b.getAttribute("aria-expanded") !== "true") fireEvent.click(b); };
const wrap = (ui: ReactNode) => render(<AdminI18nContext.Provider value={{ lang: "en", t: adminDicts.en, setLang: () => {} }}>{ui}</AdminI18nContext.Provider>);

describe("admin accounts", () => {
  it("shows money totals that ignore cancelled invoices", () => {
    wrap(<MoneyOverview data={data} onOpen={() => {}} ctx={ctx} reload={async () => {}} />);
    const card = (label: string) => screen.getByText(label).closest("button")!;
    expect(within(card("Sales this month")).getByText(money(950000))).toBeTruthy();
    expect(within(card("Received this month")).getByText(money(550000))).toBeTruthy();
    expect(within(card("Still owed by customers")).getByText(money(400000))).toBeTruthy();
    expect(within(card("We owe agencies")).getByText(money(410000))).toBeTruthy(); // 50k Al Noor + 360k Sky
    expect(within(card("Rough profit this year")).getByText(money(790000))).toBeTruthy(); // (950k + 400k tickets) - (200k + 360k)
  });

  it("lists invoices with status and opens one", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={null} clearPrefill={() => {}} ctx={ctx} />);
    showAll();
    expect(screen.getByText("Partly paid", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Paid", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Cancelled", { selector: "span" })).toBeTruthy();
    fireEvent.click(screen.getByText("Ali Khan"));
    expect(screen.getByText("Payments received")).toBeTruthy();
    expect(screen.getByText("Agency costs for this booking")).toBeTruthy();
    unfold(adminDicts.en.acAgOnInvoice);
    expect(screen.getByText("Part paid")).toBeTruthy();
    expect(screen.getByText("Left after agency costs").parentElement!.textContent).toContain(money(500000));
  });

  it("filters invoices that still owe money", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={null} clearPrefill={() => {}} ctx={ctx} />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(adminDicts.en.acChipCollect) }));
    expect(screen.queryByText("Sara Ahmed")).toBeNull();
    expect(screen.getByText("Ali Khan")).toBeTruthy();
  });

  it("opens a new invoice prefilled from an enquiry", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={{ enquiry_id: "e1", customer_name: "Bilal", customer_phone: "0311-2222222", description: "Extended Umrah", qty: 3 }} clearPrefill={() => {}} ctx={ctx} />);
    expect((screen.getByDisplayValue("Bilal") as HTMLInputElement).value).toBe("Bilal");
    expect(screen.getByDisplayValue("Extended Umrah")).toBeTruthy();
    expect(screen.getByDisplayValue("3")).toBeTruthy();
  });

  it("lists agencies with what we owe and opens one", () => {
    wrap(<AgencyTab data={data} reload={async () => {}} />);
    expect(screen.getByText(adminDicts.en.agWeOwe).parentElement!.textContent).toContain(money(410000));
    const sky = screen.getByText("Sky Tickets").closest("button")!;
    expect(sky.textContent).toContain(money(360000));
    fireEvent.click(screen.getByText("Al Noor Visas"));
    expect(screen.getByText("Hotels + visa Ali Khan")).toBeTruthy();
    unfold(adminDicts.en.agPayments);
    expect(screen.getByText("KH-PV-2026-0001")).toBeTruthy();
    expect(screen.getByText(adminDicts.en.agAdvanceNote)).toBeTruthy(); // the 50k payment isn't tied to a bill
  });

  it("never ticks a bill by itself: a typed amount is an advance until the admin chooses what it pays", () => {
    wrap(<AgencyTab data={data} reload={async () => {}} />);
    fireEvent.click(screen.getByText("Sky Tickets"));
    fireEvent.click(screen.getByText(adminDicts.en.agRecordPay));
    const amount = screen.getAllByLabelText(adminDicts.en.acPayAmount).at(-1)!;
    fireEvent.change(amount, { target: { value: "100000" } });
    const box = screen.getByLabelText("2 ticket(s) · Bilal") as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByTestId("pay-summary").textContent).toBe("Paying amounts due: PKR 0 · Advance (not tied to any amount due): PKR 100,000");
    // Choosing the bill gives it what is left on it; a different amount typed afterwards goes to that one bill.
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fireEvent.change(amount, { target: { value: "40000" } });
    expect((screen.getByLabelText("Amount for 2 ticket(s) · Bilal") as HTMLInputElement).value).toBe("40000");
    expect(screen.getByTestId("pay-summary").textContent).toBe("Paying amounts due: PKR 40,000 · Advance (not tied to any amount due): PKR 0");
  });

  it("searches all payments by customer and sorts them", () => {
    wrap(<AgencyTab data={data} reload={async () => {}} />);
    fireEvent.click(screen.getByText(adminDicts.en.agViewPayments));
    fireEvent.change(screen.getByPlaceholderText(adminDicts.en.acAgSearchPh), { target: { value: "ali khan" } });
    expect(screen.getByText("KH-PV-2026-0001")).toBeTruthy();
    expect(screen.queryByText("KH-PV-2026-0002")).toBeNull();
    fireEvent.click(screen.getByText(adminDicts.en.acAgClear));
    fireEvent.change(screen.getByLabelText(adminDicts.en.acAgSort), { target: { value: "amountAsc" } });
    expect(screen.getAllByText(/KH-PV-2026-000/).map((n) => n.textContent)).toEqual(["KH-PV-2026-0002", "KH-PV-2026-0001"]);
  });

  it("shows paid invoices as paid in full and groups invoices by month", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={null} clearPrefill={() => {}} ctx={ctx} />);
    showAll();
    expect(screen.getAllByText(adminDicts.en.acPaidInFull)).toHaveLength(1); // Sara Ahmed
    expect(screen.getByText(new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }))).toBeTruthy();
  });

  it("opens an invoice on a summary, with the form behind Edit details", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={null} clearPrefill={() => {}} ctx={ctx} />);
    fireEvent.click(screen.getByText("Ali Khan"));
    expect(screen.queryByDisplayValue("Ali Khan")).toBeNull(); // not editing yet
    fireEvent.click(screen.getAllByText(adminDicts.en.acEditDetails)[0]!);
    expect(screen.getByDisplayValue("Ali Khan")).toBeTruthy();
  });

  it("works out overdue and due-soon invoices", () => {
    const base = data.invoices[0] as Invoice;
    expect(dueStateOf({ ...base, due_date: "2026-01-01" }, 0, "2026-02-01")).toBe("overdue");
    expect(dueStateOf({ ...base, due_date: "2026-02-05" }, 0, "2026-02-01")).toBe("soon");
    expect(dueStateOf({ ...base, due_date: "2026-03-01" }, 0, "2026-02-01")).toBe("open");
    expect(dueStateOf({ ...base, due_date: "2026-01-01" }, 700000, "2026-02-01")).toBeNull();
  });

  it("calculates profit per group and booking, plus ticket sales", () => {
    const withGroups: Accounts = { ...data, invoices: data.invoices.map((i) => (i.id === "a" ? { ...i, group_name: "Ramadan group" } : i)) };
    const r = buildProfit(withGroups, "");
    expect(r.totals.sales).toBe(1350000); // 950k invoices + 400k tickets
    expect(r.totals.costs).toBe(560000); // 200k package + 360k tickets (payments are not costs twice)
    expect(r.tickets).toEqual({ count: 1, sales: 400000, costs: 360000 });
    expect(r.totals.profit).toBe(790000);
    const ramadan = r.groups.find((g) => g.label === "Ramadan group")!;
    expect(ramadan.sales - ramadan.costs).toBe(500000);
  });

  it("shows receipt numbers and proof status on payments", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={null} clearPrefill={() => {}} ctx={ctx} />);
    fireEvent.click(screen.getByText("Ali Khan"));
    unfold(adminDicts.en.acPayments);
    expect(screen.getByText("KH-RC-2026-0001")).toBeTruthy();
    expect(screen.getAllByText(adminDicts.en.acNoProof).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: adminDicts.en.acShareReceipt })).toBeTruthy();
  });
});
