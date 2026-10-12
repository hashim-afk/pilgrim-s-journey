/**
 * What we owe each agency.
 * - A bill is an amount owed: created automatically for a ticket sale (tickets × purchase price),
 *   for an approved package quote (hotels + visa, and tickets if the same agency supplied them),
 *   or added by hand.
 * - A payment can be tied to specific bills (allocations).
 * - Payments saved from 2026-10 on (explicit_allocation = true) pay ONLY the bills they are allocated to. Any part not
 *   allocated is an unallocated advance: it is never applied to a bill automatically (it can be allocated later).
 * - Older payments (explicit_allocation = false, everything saved before) keep their original behaviour: any part that
 *   is not tied to a bill pays off the oldest unpaid bills first. Nothing about them was changed.
 * - Payments recorded before bills existed ("legacy") are shown but not counted in the balance.
 */

export type AgencyKind = "package" | "ticketing";
export type Agency = {
  id: string; name: string; kind: AgencyKind; contact: string; phone: string; email: string; address: string; notes: string; created_at: string;
};
export type BillSource = "ticket" | "package" | "manual";
export type AgencyBill = {
  id: string; agency_id: string; source: BillSource; ticket_id: string | null; quote_id: string | null; invoice_id: string | null;
  bill_date: string; description: string; amount: number; created_at: string;
};
export type Allocation = { id: string; payment_id: string; bill_id: string; amount: number };
export type LedgerPayment = { id: string; agency_id: string | null; amount: number; legacy: boolean; paid_on: string; created_at: string; explicit_allocation?: boolean };

export type BillStatus = "unpaid" | "partly" | "paid";
export type BillState = { bill: AgencyBill; paid: number; balance: number; status: BillStatus };
export type AgencyLedger = {
  agency: Agency;
  bills: BillState[]; // oldest first
  owed: number; // total of all bills
  paid: number; // total of counted payments
  balance: number; // owed - paid (negative = we have paid in advance)
  legacyPaid: number;
  /** Unallocated advances on payments saved with explicit allocation (not applied to any bill). */
  advance: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const billOrder = (a: AgencyBill, b: AgencyBill) => (a.bill_date + a.created_at).localeCompare(b.bill_date + b.created_at);

export function agencyLedger(agency: Agency, allBills: AgencyBill[], allPayments: LedgerPayment[], allocations: Allocation[]): AgencyLedger {
  const bills = allBills.filter((b) => b.agency_id === agency.id).sort(billOrder);
  const payments = allPayments.filter((p) => p.agency_id === agency.id);
  const counted = payments.filter((p) => !p.legacy);
  const billIds = new Set(bills.map((b) => b.id));

  // Money tied to specific bills; older payments' untied money is free to pay the oldest bills; newer payments'
  // untied money is an unallocated advance that stays where it is.
  const tied = new Map<string, number>();
  let pool = 0;
  let advance = 0;
  for (const p of counted) {
    const mine = allocations.filter((a) => a.payment_id === p.id && billIds.has(a.bill_id));
    let used = 0;
    for (const a of mine) {
      const take = Math.min(a.amount, Math.max(0, p.amount - used)); // never use more than the payment
      used += take;
      tied.set(a.bill_id, (tied.get(a.bill_id) ?? 0) + take);
    }
    if (p.explicit_allocation) advance += p.amount - used;
    else pool += p.amount - used;
  }
  // A bill can't be paid more than its amount; any extra goes back into the pool.
  const paidOn = new Map<string, number>();
  for (const b of bills) {
    const t = tied.get(b.id) ?? 0;
    const keep = Math.min(t, b.amount);
    paidOn.set(b.id, keep);
    pool += t - keep;
  }
  for (const b of bills) {
    const need = b.amount - (paidOn.get(b.id) ?? 0);
    if (need <= 0 || pool <= 0) continue;
    const take = Math.min(need, pool);
    paidOn.set(b.id, (paidOn.get(b.id) ?? 0) + take);
    pool -= take;
  }

  const states: BillState[] = bills.map((b) => {
    const paid = r2(paidOn.get(b.id) ?? 0);
    const balance = r2(Math.max(0, b.amount - paid));
    return { bill: b, paid, balance, status: balance <= 0 ? "paid" : paid > 0 ? "partly" : "unpaid" };
  });
  const owed = r2(bills.reduce((s, b) => s + b.amount, 0));
  const paid = r2(counted.reduce((s, p) => s + p.amount, 0));
  return { agency, bills: states, owed, paid, balance: r2(owed - paid), legacyPaid: r2(payments.filter((p) => p.legacy).reduce((s, p) => s + p.amount, 0)), advance: r2(advance) };
}

/** The part of one payment that is not allocated to any bill. */
export function unallocatedOf(payment: { id: string; amount: number }, allocations: Allocation[]): number {
  return r2(Math.max(0, payment.amount - allocations.filter((a) => a.payment_id === payment.id).reduce((s, a) => s + a.amount, 0)));
}

/** Spread an amount over open bills, oldest first. Returns bill id -> amount. Only used when the admin asks for it
 *  ("pay the full balance"); a typed amount is never spread over bills automatically. */
export function suggestAllocation(bills: BillState[], amount: number): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.max(0, amount);
  for (const s of bills) {
    if (left <= 0) break;
    if (s.balance <= 0) continue;
    const take = r2(Math.min(s.balance, left));
    out[s.bill.id] = take;
    left = r2(left - take);
  }
  return out;
}

/** Total still owed to all agencies (agencies we've overpaid don't reduce what we owe others). */
export function totalOwed(ledgers: AgencyLedger[]) {
  return r2(ledgers.reduce((s, l) => s + Math.max(0, l.balance), 0));
}
