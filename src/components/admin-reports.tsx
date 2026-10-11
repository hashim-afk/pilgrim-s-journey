import { useMemo, useState } from "react";
import { fill, useAdminI18n } from "@/lib/admin-i18n";
import { money, type Accounts } from "@/components/admin-accounts";
import { buildProfit } from "@/lib/profit";
import { Download, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SalesProfit } from "@/components/admin-dashboard";

export { buildProfit };

export function ProfitReport({ data }: { data: Accounts | null }) {
  const { t } = useAdminI18n();
  const years = useMemo(() => Array.from(new Set((data?.invoices ?? []).map((i) => i.issue_date.slice(0, 4)))).sort().reverse(), [data]);
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [view, setView] = useState<"groups" | "bookings">("groups");
  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;
  const r = buildProfit(data, year);
  const rows = view === "groups" ? r.groups : r.bookings;
  const noGroup = r.groups.find((g) => !g.label);

  function download() {
    const cell = (v: string | number) => (typeof v === "number" ? String(Math.round(v)) : `"${v.replace(/"/g, '""')}"`);
    const head = [view === "groups" ? t.rpGroup : t.rpBooking, ...(view === "groups" ? [t.rpBookings] : [t.rpInvoiceNo]), t.rpSales, t.rpReceived, t.rpCosts, t.rpProfit];
    const lines = rows.map((g) => [g.label || t.rpNoGroup, ...(view === "groups" ? [g.bookings] : [g.sub]), g.sales, g.received, g.costs, g.sales - g.costs]);
    if (r.tickets.count) lines.push([t.rpTickets, view === "groups" ? r.tickets.count : "", r.tickets.sales, "", r.tickets.costs, r.tickets.sales - r.tickets.costs]);
    if (r.totals.unlinked) lines.push([t.rpUnlinked, "", "", "", r.totals.unlinked, -r.totals.unlinked]);
    lines.push([t.rpTotal, view === "groups" ? r.totals.bookings : "", r.totals.sales, r.totals.received, r.totals.costs, r.totals.profit]);
    const csv = "\uFEFF" + [head, ...lines].map((l) => l.map((v) => cell(v as string | number)).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `karwan-e-hasnat-profit-${year || "all-years"}-${view}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const M = ({ n, strong, tone }: { n: number; strong?: boolean; tone?: boolean }) => (
    <bdi dir="ltr" className={`whitespace-nowrap ${strong ? "font-semibold" : ""} ${tone ? (n < 0 ? "text-destructive" : "text-success") : ""}`}>{money(n)}</bdi>
  );
  const margin = (sales: number, profit: number) => (sales > 0 ? `${Math.round((profit / sales) * 100)}%` : "—");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-3xl"><h1 className="font-display text-2xl">{t.rpTitle}</h1><p className="mt-1 text-sm text-muted-foreground">{t.rpHelp}</p></div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm font-semibold">{t.rpYear}
            <select className="field h-10 w-auto max-w-full py-0" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">{t.rpAllTime}</option>
              {Array.from(new Set([String(new Date().getFullYear()), ...years])).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <Button variant="outline" className="h-10" onClick={download}><Download /> {t.rpDownload}</Button>
          <div role="group" className="inline-flex rounded-md border border-border bg-card p-1">
            {(["groups", "bookings"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-8 rounded px-3 text-sm font-semibold ${view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{v === "groups" ? t.rpByGroup : t.rpByBooking}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[[t.rpSales, r.totals.sales], [t.rpReceived, r.totals.received], [t.rpCosts, r.totals.costs], [t.rpProfit, r.totals.profit]].map(([label, n], i) => (
          <div key={String(label)} className="rounded-lg border border-border bg-card p-5 shadow-sm">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-bold"><M n={Number(n)} tone={i === 3} /></p>
            {i === 3 && <p className="mt-1 text-xs text-muted-foreground">{t.rpMargin}: {margin(r.totals.sales, r.totals.profit)}</p>}
          </div>
        ))}
      </div>

      <SalesProfit data={data} today={new Date().toLocaleDateString("en-CA")} />

      {noGroup && view === "groups" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/60 bg-accent/10 p-4 text-sm">
          <span className="flex items-start gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-[#8a5a12]" aria-hidden="true" />{fill(t.rpNoGroupNote, { n: noGroup.bookings })}</span>
          <Button variant="outline" size="sm" onClick={() => setView("bookings")}>{t.rpShowBookings}</Button>
        </div>
      )}

      <div tabIndex={0} role="region" aria-label={t.rpTitle} className="overflow-x-auto rounded-lg border border-border bg-card shadow-sm focus-visible:ring-2 focus-visible:ring-secondary">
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
            {!rows.length && !r.tickets.count && <tr><td colSpan={7} className="px-4 py-6 text-muted-foreground">{t.rpEmpty}</td></tr>}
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
            {r.tickets.count > 0 && (
              <tr className="bg-muted/30">
                <td className="px-4 py-3"><span className="font-semibold">{t.rpTickets}</span><span className="block text-xs text-muted-foreground">{fill(t.rpTicketsHint, { n: r.tickets.count })}</span></td>
                {view === "groups" && <td className="px-4 py-3 text-end">—</td>}
                <td className="px-4 py-3 text-end"><M n={r.tickets.sales} /></td>
                <td className="px-4 py-3 text-end">—</td>
                <td className="px-4 py-3 text-end"><M n={r.tickets.costs} /></td>
                <td className="px-4 py-3 text-end"><M n={r.tickets.sales - r.tickets.costs} strong tone /></td>
                <td className="px-4 py-3 text-end">{margin(r.tickets.sales, r.tickets.sales - r.tickets.costs)}</td>
              </tr>
            )}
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
