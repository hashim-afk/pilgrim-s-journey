import { describe, expect, it } from "vitest";
import type { Accounts, Invoice } from "@/components/admin-accounts";
import { lastMonths, monthlySeries, payables, receivables, shortPKR, sumSeries, yearlySeries } from "./dashboard";
import { niceAxis } from "@/components/admin-dashboard";

const inv = (id: string, total: number, due: string | null, issue = "2026-10-01", extra: Partial<Invoice> = {}): Invoice => ({
  id, number: `KH-${id}`, enquiry_id: null, customer_name: id, customer_phone: "", issue_date: issue, due_date: due, items: [], discount: 0, total,
  notes: "", cancelled: false, created_at: "", customer_email: "", group_name: "", last_reminded_at: null, ...extra,
});
const today = "2026-10-07";
const data: Accounts = {
  invoices: [
    inv("late", 1000000, "2026-10-02"),
    inv("week", 500000, "2026-10-10"),
    inv("later", 300000, "2026-11-20"),
    inv("paid", 200000, "2026-09-01", "2026-09-01"),
    inv("cancel", 900000, "2026-09-01", "2026-09-01", { cancelled: true }),
  ],
  payments: [
    { id: "p1", invoice_id: "late", receipt_number: "", paid_on: today, amount: 600000, method: "bank", reference: "", created_at: "" },
    { id: "p2", invoice_id: "paid", receipt_number: "", paid_on: today, amount: 200000, method: "bank", reference: "", created_at: "" },
  ],
  agency: [{ ticket_id: null, id: "ap", voucher_number: "", agency: "A", agency_id: "a1", legacy: false, explicit_allocation: false, agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", invoice_id: null, paid_on: today, amount: 100000, method: "bank", reference: "", paid_from: "", description: "", created_at: "", emailed_at: null, emailed_to: null }],
  attachments: [],
  agencies: [
    { id: "a1", name: "Al Noor", kind: "package", contact: "", phone: "", email: "", address: "", notes: "", created_at: "" },
    { id: "a2", name: "Sky", kind: "ticketing", contact: "", phone: "", email: "", address: "", notes: "", created_at: "" },
    { id: "a3", name: "Settled", kind: "package", contact: "", phone: "", email: "", address: "", notes: "", created_at: "" },
  ],
  bills: [
    { id: "b1", agency_id: "a1", source: "package", ticket_id: null, quote_id: null, invoice_id: "late", bill_date: "2026-09-10", description: "", amount: 400000, created_at: "" },
    { id: "b2", agency_id: "a2", source: "ticket", ticket_id: "t1", quote_id: null, invoice_id: null, bill_date: "2026-10-05", description: "", amount: 340000, created_at: "" },
  ],
  allocations: [],
  tickets: [{ id: "t1", customer_name: "S", agency_id: "a2", invoice_id: null, purchase_date: "2026-10-05", total_sell: 370000, total_buy: 340000, customer_phone: "", travel_date: "2026-10-09", flight_from: "Islamabad (ISB)", flight_to: "JED" }],
  ticketPayments: [{ ticket_id: "t1", amount: 370000 }],
};

describe("overview numbers", () => {
  it("lists what customers owe, late first, ignoring paid and cancelled invoices", () => {
    const r = receivables(data, today);
    expect(r.rows.map((x) => [x.customer, x.bucket, x.balance])).toEqual([["late", "late", 400000], ["week", "week", 500000], ["later", "later", 300000]]);
    expect(r.rows[0]!.daysLate).toBe(5);
    expect(r.rows[0]!.paidShare).toBeCloseTo(0.6);
    expect(r.total).toBe(1200000);
    expect(r.byBucket).toEqual({ late: 400000, week: 500000, later: 300000, none: 0 });
  });

  it("includes tickets sold on their own, due by the travel date, and flags balances with no date", () => {
    const tk = data.tickets[0]!;
    const r = receivables({
      ...data,
      invoices: [...data.invoices, inv("undated", 50000, null)],
      tickets: [tk, { ...tk, id: "t2", customer_name: "Flown", travel_date: "2026-10-04" }, { ...tk, id: "t3", customer_name: "Booked", invoice_id: "late" }],
      ticketPayments: [{ ticket_id: "t1", amount: 70000 }],
    }, today);
    // t3 is paid through its booking invoice, so counting it again would double the debt.
    expect(r.rows.map((x) => [x.customer, x.bucket, x.balance])).toEqual([
      ["late", "late", 400000], ["Flown", "late", 370000], ["S", "week", 300000], ["week", "week", 500000], ["undated", "none", 50000], ["later", "later", 300000],
    ]);
    expect(r.rows[1]).toMatchObject({ kind: "ticket", ticketId: "t2", route: "ISB → JED", daysLate: 3 });
    expect(r.byBucket.none).toBe(50000);
  });

  it("lists agencies we owe, oldest unpaid bill first", () => {
    const p = payables(data, today);
    expect(p.rows.map((x) => [x.name, x.balance, x.oldestUnpaidDays])).toEqual([["Al Noor", 300000, 27], ["Sky", 340000, 2]]);
    expect(p.rows[0]!.paidShare).toBeCloseTo(0.25);
    expect(p.byKind).toEqual({ package: 300000, ticketing: 340000 });
  });

  it("builds 12 months of sales and profit, including ticket sales", () => {
    expect(lastMonths(today)).toHaveLength(12);
    expect(lastMonths(today)[0]).toBe("2025-11");
    expect(lastMonths("2026-01-15", 3)).toEqual(["2025-11", "2025-12", "2026-01"]);
    const m = monthlySeries(data, today);
    const oct = m[m.length - 1]!;
    expect(oct.key).toBe("2026-10");
    expect(oct.sales).toBe(1800000 + 370000);
    expect(oct.costs).toBe(400000 + 340000);
    expect(oct.profit).toBe(oct.sales - oct.costs);
    const sep = m[m.length - 2]!;
    expect(sep.sales).toBe(200000); // the cancelled invoice is left out
    expect(sumSeries(m).sales).toBe(oct.sales + sep.sales);
    expect(yearlySeries(data, today).map((p) => p.key)).toEqual(["2026"]);
  });

  it("writes amounts the Pakistani way", () => {
    expect(shortPKR(440000)).toBe("4.4 lakh");
    expect(shortPKR(22010000)).toBe("2.2 crore");
    expect(shortPKR(19480000)).toBe("1.95 crore");
    expect(shortPKR(75000)).toBe("75 thousand");
    expect(shortPKR(440000, "ur")).toBe("4.4 لاکھ");
  });

  it("picks a tidy chart axis", () => {
    expect(niceAxis(4400000)).toEqual({ top: 5000000, step: 1000000, unit: 100000 });
    expect(niceAxis(550000).unit).toBe(100000);
    expect(niceAxis(80000).unit).toBe(1000);
  });
});
