import { describe, expect, it } from "vitest";
import { agencyLedger, suggestAllocation, totalOwed, type Agency, type AgencyBill, type Allocation, type LedgerPayment } from "./agency-ledger";

const ag = (id: string): Agency => ({ id, name: id, kind: "package", contact: "", phone: "", email: "", address: "", notes: "", created_at: "" });
const bill = (id: string, amount: number, date: string, agency = "A"): AgencyBill => ({ id, agency_id: agency, source: "manual", ticket_id: null, quote_id: null, invoice_id: null, bill_date: date, description: id, amount, created_at: "" });
const pay = (id: string, amount: number, extra: Partial<LedgerPayment> = {}): LedgerPayment => ({ id, agency_id: "A", amount, legacy: false, paid_on: "2026-05-01", created_at: "", ...extra });

describe("agency ledger", () => {
  const bills = [bill("b1", 100, "2026-01-01"), bill("b2", 200, "2026-02-01"), bill("b3", 300, "2026-03-01"), bill("other", 999, "2026-01-01", "B")];

  it("pays the oldest amounts first when a payment isn't tied to bills", () => {
    const l = agencyLedger(ag("A"), bills, [pay("p1", 250)], []);
    expect(l.owed).toBe(600);
    expect(l.paid).toBe(250);
    expect(l.balance).toBe(350);
    expect(l.bills.map((b) => [b.bill.id, b.status, b.balance])).toEqual([["b1", "paid", 0], ["b2", "partly", 50], ["b3", "unpaid", 300]]);
  });

  it("uses tied amounts first, then the rest for the oldest", () => {
    const alloc: Allocation[] = [{ id: "x", payment_id: "p1", bill_id: "b3", amount: 300 }];
    const l = agencyLedger(ag("A"), bills, [pay("p1", 400)], alloc);
    expect(l.bills.map((b) => b.status)).toEqual(["paid", "unpaid", "paid"]);
  });

  it("treats overpayment as an advance and ignores older 'legacy' payments", () => {
    const l = agencyLedger(ag("A"), bills, [pay("p1", 700), pay("old", 5000, { legacy: true })], []);
    expect(l.balance).toBe(-100);
    expect(l.legacyPaid).toBe(5000);
    expect(l.bills.every((b) => b.status === "paid")).toBe(true);
    expect(totalOwed([l, agencyLedger(ag("B"), bills, [], [])])).toBe(999); // an advance to A doesn't reduce what we owe B
  });

  it("suggests how to spread a payment, oldest first", () => {
    const l = agencyLedger(ag("A"), bills, [], []);
    expect(suggestAllocation(l.bills, 350)).toEqual({ b1: 100, b2: 200, b3: 50 });
    expect(suggestAllocation(l.bills, 0)).toEqual({});
  });
});
