import type { Accounts } from "@/components/admin-accounts";

export type ProfitLine = { key: string; label: string; sub: string; bookings: number; sales: number; received: number; costs: number };

/**
 * Profit per departure group and per booking, for a chosen year ("" = all years).
 * - Bookings: invoice total minus the agency costs for that booking (bills linked to the invoice,
 *   tickets linked to it that have no agency, and older payments linked to it).
 * - Ticket sales that are not part of a booking: selling total minus buying total (by purchase date).
 * - Other agency costs: bills added by hand or for packages without an invoice, and older payments
 *   that were not linked to a booking.
 */
export function buildProfit(data: Accounts, year: string) {
  const inYear = (d: string) => !year || d.startsWith(year);
  const invoices = data.invoices.filter((i) => !i.cancelled && inYear(i.issue_date));
  const received = (id: string) => data.payments.filter((p) => p.invoice_id === id).reduce((s, p) => s + p.amount, 0);
  const costs = (id: string) =>
    data.bills.filter((b) => b.invoice_id === id).reduce((s, b) => s + b.amount, 0) +
    data.tickets.filter((x) => x.invoice_id === id && !x.agency_id).reduce((s, x) => s + x.total_buy, 0) +
    data.agency.filter((p) => p.legacy && p.invoice_id === id).reduce((s, p) => s + p.amount, 0);

  const bookings: ProfitLine[] = invoices.map((i) => ({
    key: i.id, label: i.customer_name, sub: `${i.number}${i.group_name ? ` · ${i.group_name}` : ""}`,
    bookings: 1, sales: i.total, received: received(i.id), costs: costs(i.id),
  }));

  const groups = new Map<string, ProfitLine>();
  for (const b of bookings) {
    const inv = invoices.find((i) => i.id === b.key)!;
    const name = inv.group_name.trim();
    const key = name.toLowerCase();
    const g = groups.get(key) ?? { key, label: name, sub: "", bookings: 0, sales: 0, received: 0, costs: 0 };
    g.bookings += 1; g.sales += b.sales; g.received += b.received; g.costs += b.costs;
    groups.set(key, g);
  }

  const invoiceIds = new Set(data.invoices.map((i) => i.id));
  const linked = (id: string | null) => !!id && invoiceIds.has(id);
  // Ticket sales on their own (not part of a booking with an invoice).
  const tickets = data.tickets.filter((x) => !linked(x.invoice_id) && inYear(x.purchase_date));
  const ticketSales = tickets.reduce((s, x) => s + x.total_sell, 0);
  const ticketCosts = tickets.reduce((s, x) => s + x.total_buy, 0);
  // Other agency costs not tied to a booking or a ticket sale.
  const otherCosts =
    data.bills.filter((b) => b.source !== "ticket" && !linked(b.invoice_id) && inYear(b.bill_date)).reduce((s, b) => s + b.amount, 0) +
    data.agency.filter((p) => p.legacy && !linked(p.invoice_id) && inYear(p.paid_on)).reduce((s, p) => s + p.amount, 0);

  const bookingSales = invoices.reduce((s, i) => s + i.total, 0);
  const bookingCosts = bookings.reduce((s, b) => s + b.costs, 0);
  const sales = bookingSales + ticketSales;
  const totalCosts = bookingCosts + ticketCosts + otherCosts;
  return {
    groups: [...groups.values()].sort((a, b) => (b.sales - b.costs) - (a.sales - a.costs)),
    bookings: bookings.sort((a, b) => (a.sales - a.costs) - (b.sales - b.costs)),
    tickets: { count: tickets.length, sales: ticketSales, costs: ticketCosts },
    totals: {
      bookings: invoices.length, sales, received: bookings.reduce((s, b) => s + b.received, 0),
      costs: totalCosts, unlinked: otherCosts, profit: sales - totalCosts,
    },
  };
}
