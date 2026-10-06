import { useMemo, useState } from "react";
import { useAdminI18n } from "@/lib/admin-i18n";
import { money, type Accounts } from "@/components/admin-accounts";

type Line = { key: string; label: string; sub: string; bookings: number; sales: number; received: number; costs: number };

/** Profit per departure group and per booking, for a chosen year (by invoice date). */
export function buildProfit(data: Accounts, year: string) {
  const invoices = data.invoices.filter((i) => !i.cancelled && (!year || i.issue_date.startsWith(year)));
  const ids = new Set(invoices.map((i) => i.id));
  const received = (id: string) => data.payments.filter((p) => p.invoice_id === id).reduce((s, p) => s + p.amount, 0);
  const costs = (id: string) => data.agency.filter((a) => a.invoice_id === id).reduce((s, a) => s + a.amount, 0);

  const bookings: Line[] = invoices.map((i) => ({
    key: i.id, label: i.customer_name, sub: `${i.number}${i.group_name ? ` · ${i.group_name}` : ""}`,
    bookings: 1, sales: i.total, received: received(i.id), costs: costs(i.id),
  }));

  const groups = new Map<string, Line>();
  for (const i of invoices) {
    const name = i.group_name.trim();
    const key = name.toLowerCase();
    const g = groups.get(key) ?? { key, label: name, sub: "", bookings: 0, sales: 0, received: 0, costs: 0 };
    g.bookings += 1; g.sales += i.total; g.received += received(i.id); g.costs += costs(i.id);
    groups.set(key, g);
  }
  // Agency payments in this year that are not linked to any booking (general costs).
  const unlinked = data.agency.filter((a) => (!a.invoice_id || !data.invoices.some((i) => i.id === a.invoice_id)) && (!year || a.paid_on.startsWith(year)));
  const unlinkedTotal = unlinked.reduce((s, a) => s + a.amount, 0);
  // Linked costs for bookings outside the selected year are not counted.
  const linkedCosts = data.agency.filter((a) => a.invoice_id && ids.has(a.invoice_id)).reduce((s, a) => s + a.amount, 0);

  const sales = invoices.reduce((s, i) => s + i.total, 0);
  const totals = { bookings: invoices.length, sales, received: bookings.reduce((s, b) => s + b.received, 0), costs: linkedCosts + unlinkedTotal, unlinked: unlinkedTotal };
  return {
    groups: [...groups.values()].sort((a, b) => (b.sales - b.costs) - (a.sales - a.costs)),
    bookings: bookings.sort((a, b) => (a.sales - a.costs) - (b.sales - b.costs)),
    totals: { ...totals, profit: sales - totals.costs },
  };
}

export function ProfitReport({ data }: { data: Accounts | null }) {
  const { t } = useAdminI18n();
  const years = useMemo(() => Array.from(new Set((data?.invoices ?? []).map((i) => i.issue_date.slice(0, 4)))).sort().reverse(), [data]);
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [view, setView] = useState<"groups" | "bookings">("groups");
  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;
  const r = buildProfit(data, year);
  const rows = view === "groups" ? r.groups : r.bookings;

  const M = ({ n, strong, tone }: { n: number; strong?: boolean; tone?: boolean }) => (
    <bdi dir="ltr" className={`whitespace-nowrap ${strong ? "font-semibold" : ""} ${tone ? (n < 0 ? "text-destructive" : "text-success") : ""}`}>{money(n)}</bdi>
  );
  const margin = (sales: number, profit: number) => (sales > 0 ? `${Math.round((profit / sales) * 100)}%` : "—");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-3xl"><h2 className="font-display text-2xl">{t.rpTitle}</h2><p className="mt-1 text-sm text-muted-foreground">{t.rpHelp}</p></div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm font-semibold">{t.rpYear}
            <select className="field h-10 w-auto py-0" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">{t.rpAllTime}</option>
              {Array.from(new Set([String(new Date().getFullYear()), ...years])).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <div role="group" className="inline-flex rounded-md border border-border bg-card p-1">
            {(["groups", "bookings"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-8 rounded px-3 text-sm font-semibold ${view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{v === "groups" ? t.rpByGroup : t.rpByBooking}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[[t.rpSales, r.totals.sales], [t.rpReceived, r.totals.received], [t.rpCosts, r.totals.costs], [t.rpProfit, r.totals.profit]].map(([label, n], i) => (
          <div key={String(label)} className="rounded-lg border border-border bg-background p-5 shadow-sm">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-bold"><M n={Number(n)} tone={i === 3} /></p>
            {i === 3 && <p className="mt-1 text-xs text-muted-foreground">{t.rpMargin}: {margin(r.totals.sales, r.totals.profit)}</p>}
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-background shadow-sm">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-muted/60 text-start text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-start">{view === "groups" ? t.rpGroup : t.rpBooking}</th>
              {view === "groups" && <th className="px-4 py-3 text-end">{t.rpBookings}</th>}
              <th className="px-4 py-3 text-end">{t.rpSales}</th>
              <th className="px-4 py-3 text-end">{t.rpReceived}</th>
              <th className="px-4 py-3 text-end">{t.rpCosts}</th>
              <th className="px-4 py-3 text-end">{t.rpProfit}</th>
              <th className="px-4 py-3 text-end">{t.rpMargin}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {!rows.length && <tr><td colSpan={7} className="px-4 py-6 text-muted-foreground">{t.rpEmpty}</td></tr>}
            {rows.map((g) => {
              const profit = g.sales - g.costs;
              return (
                <tr key={g.key}>
                  <td className="px-4 py-3"><span className="block font-semibold">{g.label || t.rpNoGroup}</span>{g.sub && <span className="block text-xs text-muted-foreground"><bdi dir="auto">{g.sub}</bdi></span>}</td>
                  {view === "groups" && <td className="px-4 py-3 text-end">{g.bookings}</td>}
                  <td className="px-4 py-3 text-end"><M n={g.sales} /></td>
                  <td className="px-4 py-3 text-end"><M n={g.received} /></td>
                  <td className="px-4 py-3 text-end"><M n={g.costs} /></td>
                  <td className="px-4 py-3 text-end"><M n={profit} strong tone /></td>
                  <td className="px-4 py-3 text-end">{margin(g.sales, profit)}</td>
                </tr>
              );
            })}
            {r.totals.unlinked > 0 && (
              <tr className="bg-muted/30">
                <td className="px-4 py-3" colSpan={view === "groups" ? 4 : 3}><span className="font-semibold">{t.rpUnlinked}</span><span className="block text-xs text-muted-foreground">{t.rpUnlinkedHint}</span></td>
                <td className="px-4 py-3 text-end"><M n={r.totals.unlinked} /></td>
                <td className="px-4 py-3 text-end"><M n={-r.totals.unlinked} strong tone /></td>
                <td />
              </tr>
            )}
          </tbody>
          <tfoot className="border-t-2 border-primary font-bold">
            <tr>
              <td className="px-4 py-3">{t.rpTotal}</td>
              {view === "groups" && <td className="px-4 py-3 text-end">{r.totals.bookings}</td>}
              <td className="px-4 py-3 text-end"><M n={r.totals.sales} /></td>
              <td className="px-4 py-3 text-end"><M n={r.totals.received} /></td>
              <td className="px-4 py-3 text-end"><M n={r.totals.costs} /></td>
              <td className="px-4 py-3 text-end"><M n={r.totals.profit} tone /></td>
              <td className="px-4 py-3 text-end">{margin(r.totals.sales, r.totals.profit)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t.rpNote}</p>
    </div>
  );
}
