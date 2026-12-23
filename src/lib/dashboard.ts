import type { Accounts, Invoice } from "@/components/admin-accounts";
import { agencyLedger } from "@/lib/agency-ledger";
import { airport } from "@/lib/ticket-info";
import { buildProfit } from "@/lib/profit";

/** Numbers for the Overview page: who owes us, whom we owe, and sales/profit over time. */

/** "none" = money is owed but there is no date to chase it by, so it would otherwise never be flagged. */
export type DueBucket = "late" | "week" | "later" | "none";
/**
 * One unpaid balance: a booking invoice, or tickets sold on their own. Tickets have no "pay by" date in the system, so
 * the travel date is used: the balance should be in before the customer flies.
 */
export type Receivable = {
  key: string; customer: string; phone: string; total: number; paid: number; balance: number; paidShare: number;
  date: string | null; bucket: DueBucket; daysLate: number;
} & ({ kind: "invoice"; invoice: Invoice } | { kind: "ticket"; ticketId: string; route: string });
export type Payable = { agencyId: string; name: string; kind: "package" | "ticketing"; balance: number; owed: number; paidShare: number; oldestUnpaidDays: number };
export type PeriodPoint = { key: string; sales: number; costs: number; profit: number; bookings: number };

const dayMs = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / dayMs);

function dueBucket(date: string | null, today: string): { bucket: DueBucket; daysLate: number } {
  if (!date) return { bucket: "none", daysLate: 0 };
  const days = daysBetween(today, date);
  if (days < 0) return { bucket: "late", daysLate: -days };
  return { bucket: days <= 7 ? "week" : "later", daysLate: 0 };
}

function balanceOf(total: number, payments: Array<{ amount: number }>) {
  const paid = Math.round(payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
  return { total, paid, balance: Math.round((total - paid) * 100) / 100, paidShare: total > 0 ? Math.min(1, Math.max(0, paid / total)) : 1 };
}

/** Everyone who still owes us money, the most urgent first: late, due within 7 days, no date set, then later. */
export function receivables(data: Accounts, today: string): { rows: Receivable[]; total: number; byBucket: Record<DueBucket, number> } {
  const rows: Receivable[] = [];
  for (const inv of data.invoices) {
    if (inv.cancelled) continue;
    const money = balanceOf(inv.total, data.payments.filter((p) => p.invoice_id === inv.id));
    if (money.balance <= 0) continue;
    rows.push({ kind: "invoice", key: `invoice-${inv.id}`, customer: inv.customer_name, phone: inv.customer_phone, date: inv.due_date, invoice: inv, ...money, ...dueBucket(inv.due_date, today) });
  }
  for (const tk of data.tickets) {
    if (tk.invoice_id) continue; // paid through its booking invoice, which is already listed
    const money = balanceOf(tk.total_sell, data.ticketPayments.filter((p) => p.ticket_id === tk.id));
    if (money.balance <= 0) continue;
    rows.push({ kind: "ticket", key: `ticket-${tk.id}`, customer: tk.customer_name, phone: tk.customer_phone, date: tk.travel_date, ticketId: tk.id, route: `${airport(tk.flight_from)} → ${airport(tk.flight_to)}`, ...money, ...dueBucket(tk.travel_date, today) });
  }
  const order: Record<DueBucket, number> = { late: 0, week: 1, none: 2, later: 3 };
  rows.sort((a, b) => order[a.bucket] - order[b.bucket] || (a.date ?? "").localeCompare(b.date ?? "") || b.balance - a.balance);
  const byBucket: Record<DueBucket, number> = { late: 0, week: 0, later: 0, none: 0 };
  for (const r of rows) byBucket[r.bucket] += r.balance;
  return { rows, total: rows.reduce((s, r) => s + r.balance, 0), byBucket };
}

export function payables(data: Accounts, today: string): { rows: Payable[]; total: number; byKind: Record<"package" | "ticketing", number> } {
  const rows: Payable[] = [];
  for (const a of data.agencies) {
    const l = agencyLedger(a, data.bills, data.agency, data.allocations);
    if (l.balance <= 0) continue;
    const open = l.bills.filter((b) => b.balance > 0);
    const oldest = open.reduce((m, b) => (b.bill.bill_date < m ? b.bill.bill_date : m), today);
    rows.push({ agencyId: a.id, name: a.name, kind: a.kind, balance: l.balance, owed: l.owed, paidShare: l.owed > 0 ? Math.min(1, Math.max(0, l.paid / l.owed)) : 0, oldestUnpaidDays: Math.max(0, daysBetween(oldest, today)) });
  }
  rows.sort((x, y) => y.oldestUnpaidDays - x.oldestUnpaidDays || y.balance - x.balance);
  const byKind = { package: 0, ticketing: 0 };
  for (const r of rows) byKind[r.kind] += r.balance;
  return { rows, total: rows.reduce((s, r) => s + r.balance, 0), byKind };
}

/** The last `count` months ending with the month of `today` (keys "YYYY-MM"). */
export function lastMonths(today: string, count = 12): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

function point(data: Accounts, key: string): PeriodPoint {
  const r = buildProfit(data, key);
  return { key, sales: r.totals.sales, costs: r.totals.costs, profit: r.totals.profit, bookings: r.totals.bookings };
}

export function monthlySeries(data: Accounts, today: string): PeriodPoint[] {
  return lastMonths(today).map((k) => point(data, k));
}

/** One point per year that has any invoice or ticket sale, plus the current year. */
export function yearlySeries(data: Accounts, today: string): PeriodPoint[] {
  const years = new Set<string>([today.slice(0, 4)]);
  for (const i of data.invoices) years.add(i.issue_date.slice(0, 4));
  for (const t of data.tickets) years.add(t.purchase_date.slice(0, 4));
  return [...years].sort().slice(-6).map((y) => point(data, y));
}

export function sumSeries(points: PeriodPoint[]) {
  return points.reduce((s, p) => ({ sales: s.sales + p.sales, costs: s.costs + p.costs, profit: s.profit + p.profit, bookings: s.bookings + p.bookings }), { sales: 0, costs: 0, profit: 0, bookings: 0 });
}

/** Pakistani short form: 4.4 lakh, 2.2 crore (thousands below one lakh). */
export function shortPKR(n: number, lang: "en" | "ur" = "en"): string {
  const abs = Math.abs(n), sign = n < 0 ? "-" : "";
  const trim = (x: number, d: number) => String(Number(x.toFixed(d)));
  if (abs >= 1e7) return `${sign}${trim(abs / 1e7, 2)} ${lang === "ur" ? "کروڑ" : "crore"}`;
  if (abs >= 1e5) return `${sign}${trim(abs / 1e5, 1)} ${lang === "ur" ? "لاکھ" : "lakh"}`;
  if (abs >= 1e3) return `${sign}${trim(abs / 1e3, 1)} ${lang === "ur" ? "ہزار" : "thousand"}`;
  return `${sign}${Math.round(abs)}`;
}
