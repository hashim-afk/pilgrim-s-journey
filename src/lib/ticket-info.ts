/**
 * Ticket Information: one record per ticket sale, with the customer's installments and the
 * payments made to the agency for it. All totals here are worked out, never typed in.
 * The database enforces the same limits (see supabase/migrations/20261007_ticket_payments.sql).
 */

export type PayState = "unpaid" | "partial" | "paid";
/** "booking" = the customer pays through a booking invoice; "none" = no agency chosen. */
export type CustomerState = PayState | "booking";
export type AgencyState = PayState | "none";

export type TicketRecord = {
  id: string; customer_name: string; customer_phone: string; tickets: number; purchase_date: string;
  flight_from: string; flight_to: string; travel_date: string | null; sell_price: number; buy_price: number;
  agency: string; agency_id: string | null; invoice_id: string | null; notes: string; created_at: string;
  /** "return" = there and back on the same ticket. Stops are the connecting airports in travel order. */
  trip_type: TripType; stops: string[]; return_date: string | null; return_stops: string[];
  /** Where the return journey starts and ends ("" = the reverse of the outbound). */
  return_from: string; return_to: string;
};
export type TripType = "oneway" | "return";
export type TicketPayment = { id: string; ticket_id: string; paid_on: string; amount: number; method: string; note: string; created_at: string; updated_at: string };

export type TicketRow = {
  ticket: TicketRecord; agencyName: string;
  totalSell: number; totalBuy: number; profit: number;
  custPaid: number; custRemaining: number; custStatus: CustomerState;
  agPaid: number; agRemaining: number; agStatus: AgencyState;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "PKR 100,000" (decimals only when there are paisa), the same as the rest of the admin panel. */
export function rs(n: number): string {
  const v = r2(n);
  const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  return `${v < 0 ? "-" : ""}PKR ${s}`;
}

export function payState(total: number, paid: number): PayState {
  if (r2(total - paid) <= 0) return "paid";
  return paid > 0 ? "partial" : "unpaid";
}

/** Build the money picture for every ticket. `agencyPaid` = ticket id -> amount paid to the agency for it. */
export function buildTicketRows(tickets: TicketRecord[], payments: TicketPayment[], agencyPaid: Map<string, number>, agencyName: (t: TicketRecord) => string): TicketRow[] {
  const paidBy = new Map<string, number>();
  for (const p of payments) paidBy.set(p.ticket_id, (paidBy.get(p.ticket_id) ?? 0) + p.amount);
  return tickets.map((t) => {
    const totalSell = r2(t.tickets * t.sell_price);
    const totalBuy = r2(t.tickets * t.buy_price);
    const custPaid = r2(paidBy.get(t.id) ?? 0);
    const agPaid = r2(agencyPaid.get(t.id) ?? 0);
    return {
      ticket: t, agencyName: agencyName(t), totalSell, totalBuy, profit: r2(totalSell - totalBuy),
      custPaid, custRemaining: t.invoice_id ? 0 : r2(Math.max(0, totalSell - custPaid)),
      custStatus: t.invoice_id ? "booking" : payState(totalSell, custPaid),
      agPaid, agRemaining: r2(Math.max(0, totalBuy - agPaid)),
      agStatus: t.agency_id ? payState(totalBuy, agPaid) : "none",
    };
  });
}

export type TicketSummary = {
  tickets: number; sales: number; purchases: number; customerPaid: number; customerOutstanding: number;
  agencyPaid: number; agencyOutstanding: number; profit: number; inBookings: number;
};
export function summarize(rows: TicketRow[]): TicketSummary {
  const s: TicketSummary = { tickets: 0, sales: 0, purchases: 0, customerPaid: 0, customerOutstanding: 0, agencyPaid: 0, agencyOutstanding: 0, profit: 0, inBookings: 0 };
  for (const r of rows) {
    s.tickets += r.ticket.tickets; s.sales += r.totalSell; s.purchases += r.totalBuy; s.profit += r.profit;
    s.customerPaid += r.custPaid; s.customerOutstanding += r.custRemaining;
    s.agencyPaid += r.agPaid; s.agencyOutstanding += r.agRemaining;
    if (r.custStatus === "booking") s.inBookings += 1;
  }
  for (const k of Object.keys(s) as Array<keyof TicketSummary>) s[k] = r2(s[k]);
  return s;
}

export type TicketFilters = {
  query: string; boughtFrom: string; boughtTo: string; travelFrom: string; travelTo: string;
  customer: "" | CustomerState; agency: "" | AgencyState; agencyId: string; route: string;
};
export const emptyFilters = (): TicketFilters => ({ query: "", boughtFrom: "", boughtTo: "", travelFrom: "", travelTo: "", customer: "", agency: "", agencyId: "", route: "" });
const clean = (xs: string[] | null | undefined) => (xs ?? []).map((x) => x.trim()).filter(Boolean);
/**
 * The short name of an airport as typed by the team: "Islamabad (ISB)" -> "ISB", "isb" -> "ISB".
 * Anything else is shown exactly as entered; we never guess a code.
 */
export function airport(s: string): string {
  const v = s.trim();
  const inBrackets = /\(([A-Za-z]{3})\)/.exec(v);
  if (inBrackets) return inBrackets[1]!.toUpperCase();
  if (/^[A-Za-z]{3}$/.test(v)) return v.toUpperCase();
  return v || "?";
}
/** Where the return journey starts and ends; empty fields fall back to the reverse of the outbound. */
export const returnFrom = (t: TicketRecord) => t.return_from?.trim() || t.flight_to.trim();
export const returnTo = (t: TicketRecord) => t.return_to?.trim() || t.flight_from.trim();
/** Every airport on the way out, as entered, e.g. ["Islamabad (ISB)", "DXB", "Jeddah (JED)"]. */
export const outboundCities = (t: TicketRecord) => [t.flight_from.trim() || "?", ...clean(t.stops), t.flight_to.trim() || "?"];
/** Every airport on the way back, as entered (empty for one-way). */
export const returnCities = (t: TicketRecord) => (t.trip_type === "return" ? [returnFrom(t) || "?", ...clean(t.return_stops), returnTo(t) || "?"] : []);
/** The outbound route as airport codes: ["ISB", "DXB", "JED"]. */
export const outboundRoute = (t: TicketRecord) => outboundCities(t).map(airport);
/** The return route as airport codes (empty for one-way). */
export const returnRoute = (t: TicketRecord) => returnCities(t).map(airport);
/** Route used for the filter: "ISB → JED", or "ISB ⇄ JED" for a return ticket. */
export const routeOf = (t: TicketRecord) => `${airport(t.flight_from)} ${t.trip_type === "return" ? "⇄" : "→"} ${airport(t.flight_to)}`;
/** The travel dates on the ticket: outbound and, for a return ticket, the return date. */
export const travelDates = (t: TicketRecord) => [t.travel_date, t.trip_type === "return" ? t.return_date : null].filter((d): d is string => !!d);
/** Turn whatever the database returns into a clean list of airports. */
export function normaliseStops(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 10) : [];
}

export function filterRows(rows: TicketRow[], f: TicketFilters): TicketRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(({ ticket: t, agencyName, custStatus, agStatus }) =>
    (!q || [t.customer_name, t.customer_phone, agencyName, t.flight_from, t.flight_to, t.return_from ?? "", t.return_to ?? "", ...t.stops, ...t.return_stops].some((v) => v.toLowerCase().includes(q)) || t.customer_phone.replace(/\D/g, "").includes(q.replace(/\D/g, "") || "\u0000")) &&
    (!f.boughtFrom || t.purchase_date >= f.boughtFrom) && (!f.boughtTo || t.purchase_date <= f.boughtTo) &&
    ((!f.travelFrom && !f.travelTo) || travelDates(t).some((d) => (!f.travelFrom || d >= f.travelFrom) && (!f.travelTo || d <= f.travelTo))) &&
    (!f.customer || custStatus === f.customer) && (!f.agency || agStatus === f.agency) &&
    (!f.agencyId || t.agency_id === f.agencyId) && (!f.route || routeOf(t) === f.route));
}

export type SortKey = "purchase" | "travel" | "name" | "tickets" | "sell" | "buy" | "custRemaining" | "agRemaining" | "profit";
export type SortDir = "asc" | "desc";
export function sortRows(rows: TicketRow[], key: SortKey, dir: SortDir): TicketRow[] {
  const val = (r: TicketRow): string | number => {
    switch (key) {
      case "purchase": return r.ticket.purchase_date + "|" + r.ticket.created_at;
      case "travel": return r.ticket.travel_date ?? (dir === "asc" ? "9999" : "0000");
      case "name": return r.ticket.customer_name.toLowerCase();
      case "tickets": return r.ticket.tickets;
      case "sell": return r.totalSell;
      case "buy": return r.totalBuy;
      case "custRemaining": return r.custRemaining;
      case "agRemaining": return r.agRemaining;
      case "profit": return r.profit;
    }
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = val(a), y = val(b);
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c * sign || (b.ticket.purchase_date + b.ticket.created_at).localeCompare(a.ticket.purchase_date + a.ticket.created_at);
  });
}

/**
 * Check a payment before saving. `others` = what is already paid without this payment
 * (when editing, leave the payment being edited out). Returns what is wrong, or null when it's fine.
 */
export type PaymentProblem = { kind: "zero" } | { kind: "over"; left: number };
export function checkPayment(total: number, others: number, amount: number): PaymentProblem | null {
  if (!(amount > 0)) return { kind: "zero" };
  const left = r2(Math.max(0, total - others));
  if (r2(amount) > left) return { kind: "over", left };
  return null;
}
/** The exact English wording the business asked for. */
export const overMessage = (side: "customer" | "agency", left: number) => `Payment cannot exceed the remaining ${side} balance of ${rs(left)}.`;
