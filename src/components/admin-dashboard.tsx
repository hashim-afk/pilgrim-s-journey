import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronRight, Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { RemindButton, money, type Accounts, type AccountsCtx } from "@/components/admin-accounts";
import { Collapsible } from "@/components/admin-layout";
import { monthlySeries, payables, receivables, sumSeries, yearlySeries, type PeriodPoint } from "@/lib/dashboard";

const todayStr = () => new Date().toLocaleDateString("en-CA");
/* One accent (Dec 2026 redesign): profit in the navy, costs in a neutral step, a loss in red. */
const COST = "#CFCBC3";
const PROFIT = "#14243F";
const LOSS = "#B42318";
const AGENCY_TRACK = "#8D887F";

type Lang = "en" | "ur";
const monthName = (key: string, lang: Lang, style: "short" | "long" | "narrow" = "short") =>
  new Date(key.length === 7 ? `${key}-01T00:00:00` : `${key}-01-01T00:00:00`).toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", key.length === 7 ? { month: style, ...(style === "long" ? { year: "numeric" } : {}) } : { year: "numeric" });

function Label({ children }: { children: ReactNode }) {
  return <span className="text-[15px] font-medium text-foreground">{children}</span>;
}
function Pill({ tone, children }: { tone: "late" | "soon" | "plain"; children: ReactNode }) {
  // A status is a coloured word, not a filled pill: red when late, amber when due soon, muted otherwise.
  const cls = tone === "late" ? "text-destructive" : tone === "soon" ? "text-[var(--kh-amber)]" : "text-muted-foreground";
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-medium ${cls}`}>{children}</span>;
}
function Track({ share, color }: { share: number; color: string }) {
  return (
    <span className="col-span-full block h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <span className="block h-full rounded-full" style={{ width: `${Math.round(share * 100)}%`, background: color }} />
    </span>
  );
}
function Amount({ n, className = "" }: { n: number; className?: string }) {
  return <bdi dir="ltr" className={`whitespace-nowrap tabular-nums ${className}`}>{money(n)}</bdi>;
}

/* ------------------------------------------------------------------ */
/* Overview money + enquiry dashboard                                  */
/* ------------------------------------------------------------------ */
export type StripData = { newCount: number | null; oldestNewDays: number | null; waiting: number | null; next: { name: string; when: string; seats: string } | null };

export function OverviewDashboard({ data, ctx, reload, strip, go, openInvoice, beforeCharts }: {
  data: Accounts | null; ctx: AccountsCtx; reload: () => Promise<void>; strip: StripData; go: (tab: "enquiries" | "invoices" | "agency" | "reports" | "departures") => void;
  openInvoice?: (number: string) => void; beforeCharts?: ReactNode;
}) {
  const { t, lang } = useAdminI18n();
  const today = todayStr();
  const rec = useMemo(() => (data ? receivables(data, today) : null), [data, today]);
  const pay = useMemo(() => (data ? payables(data, today) : null), [data, today]);
  const bookedThisMonth = data ? data.invoices.filter((i) => !i.cancelled && i.issue_date.startsWith(today.slice(0, 7))).length : null;
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const date = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(locale, { day: "numeric", month: "short" });

  const stripCell = (label: string, value: ReactNode, hint: ReactNode, onClick: () => void) => (
    <button type="button" onClick={onClick} className="min-w-0 border-border p-4 text-start transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--kh-focus)] [&:not(:first-child)]:border-s max-md:[&:nth-child(3)]:border-s-0 max-md:[&:nth-child(n+3)]:border-t">
      <Label>{label}</Label>
      <span className={`mt-1.5 block tabular-nums ${typeof value === "string" && value.length > 8 ? "text-base font-medium leading-snug" : "font-mono text-2xl font-medium"}`}>{value}</span>
      <span className="block truncate text-xs text-muted-foreground">{hint}</span>
    </button>
  );

  return (
    <div className="space-y-5">
      <section aria-label={t.dbStripLabel} className="grid grid-cols-2 overflow-hidden rounded-[14px] border border-border bg-card md:grid-cols-4">
        {stripCell(t.ovNew, strip.newCount ?? "…", strip.oldestNewDays !== null && strip.newCount ? fill(t.dbOldest, { n: strip.oldestNewDays }) : t.dbNoneWaiting, () => go("enquiries"))}
        {stripCell(t.dbWaiting, strip.waiting ?? "…", strip.waiting ? t.dbFollowUp : t.dbAllReplied, () => go("enquiries"))}
        {stripCell(t.dbBookedMonth, bookedThisMonth ?? "…", t.dbBookedHint, () => go("invoices"))}
        {stripCell(t.ovNext, strip.next ? strip.next.when : "—", strip.next ? [strip.next.name, strip.next.seats].filter(Boolean).join(" · ") : t.ovNoDeparture, () => go("departures"))}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Customers owe us */}
        <section className="min-w-0 rounded-[14px] border border-border bg-card p-5 md:p-6">
          <div className="flex items-center justify-between gap-2"><Label>{t.dbCollect}</Label><Button variant="link" size="sm" className="h-auto px-0" onClick={() => go("invoices")}>{t.dbInvoices} <ChevronRight className="rtl:-scale-x-100" /></Button></div>
          <p className="mt-2 font-mono text-[28px] font-medium leading-tight">{rec ? <Amount n={rec.total} /> : "…"}</p>
          {rec && rec.total > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {rec.byBucket.late > 0 && <Pill tone="late"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{t.dbLate} {money(rec.byBucket.late)}</Pill>}
              {rec.byBucket.week > 0 && <Pill tone="soon"><Clock3 className="h-3 w-3" aria-hidden="true" />{t.dbThisWeek} {money(rec.byBucket.week)}</Pill>}
              {rec.byBucket.later > 0 && <Pill tone="plain">{t.dbLater} {money(rec.byBucket.later)}</Pill>}
            </div>
          )}
          {rec && !rec.rows.length && <p className="mt-3 text-sm text-muted-foreground">{t.dbNothingToCollect}</p>}
          <ul className="mt-3 divide-y divide-border">
            {rec?.rows.slice(0, 4).map((r) => (
              <li key={r.invoice.id} className="grid grid-cols-1 gap-y-1.5 py-3">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  {openInvoice
                    ? <button type="button" className="cursor-pointer text-start font-bold hover:underline focus-visible:underline" onClick={() => openInvoice(r.invoice.number)}><bdi dir="auto">{r.invoice.customer_name}</bdi> <bdi dir="ltr" className="font-mono text-xs font-normal text-muted-foreground">{r.invoice.number}</bdi></button>
                    : <span className="font-bold">{r.invoice.customer_name}</span>}
                  {r.bucket === "late" ? <Pill tone="late"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{fill(t.dbDaysLate, { n: r.daysLate })}</Pill>
                    : r.invoice.due_date ? <Pill tone={r.bucket === "week" ? "soon" : "plain"}>{r.bucket === "week" && <Clock3 className="h-3 w-3" aria-hidden="true" />}{fill(t.dbDue, { date: date(r.invoice.due_date) })}</Pill>
                    : <Pill tone="plain">{t.dbNoDue}</Pill>}
                </span>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm"><Amount n={r.balance} className="font-bold" /> <span className="block text-xs text-muted-foreground">{fill(t.dbLeftOf, { total: money(r.invoice.total) })}</span></span>
                  {r.bucket !== "later" && <RemindButton invoice={r.invoice} paid={r.invoice.total - r.balance} ctx={ctx} reload={reload} />}
                </span>
                <Track share={r.paidShare} color={PROFIT} />
              </li>
            ))}
          </ul>
          {rec && rec.rows.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{t.dbBarCustomer}{rec.rows.length > 4 && <> · {fill(t.dbMore, { n: rec.rows.length - 4 })}</>}</p>}
        </section>

        {/* We owe agencies */}
        <section className="min-w-0 rounded-[14px] border border-border bg-card p-5 md:p-6">
          <div className="flex items-center justify-between gap-2"><Label>{t.dbPay}</Label><Button variant="link" size="sm" className="h-auto px-0" onClick={() => go("agency")}>{t.dbAgencies} <ChevronRight className="rtl:-scale-x-100" /></Button></div>
          <p className="mt-2 font-mono text-[28px] font-medium leading-tight">{pay ? <Amount n={pay.total} /> : "…"}</p>
          {pay && pay.total > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {pay.byKind.package > 0 && <Pill tone="plain">{t.dbPackageAgencies} {money(pay.byKind.package)}</Pill>}
              {pay.byKind.ticketing > 0 && <Pill tone="plain">{t.dbTicketing} {money(pay.byKind.ticketing)}</Pill>}
            </div>
          )}
          {pay && !pay.rows.length && <p className="mt-3 text-sm text-muted-foreground">{t.dbNothingToPay}</p>}
          <ul className="mt-3 divide-y divide-border">
            {pay?.rows.slice(0, 4).map((r) => (
              <li key={r.agencyId} className="grid grid-cols-1 gap-x-3 gap-y-1.5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span dir="auto" className="truncate font-bold">{r.name}</span>
                  <span className="text-xs text-muted-foreground">{r.kind === "ticketing" ? t.agKindShort_ticketing : t.agKindShort_package}</span>
                  {r.oldestUnpaidDays >= 14 && <Pill tone="late"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{fill(t.dbOldestBill, { n: r.oldestUnpaidDays })}</Pill>}
                </span>
                <span className="text-sm sm:text-end"><Amount n={r.balance} className="font-bold" /> <span className="block text-xs text-muted-foreground">{fill(t.dbLeftOf, { total: money(r.owed) })}</span></span>
                <Track share={r.paidShare} color={AGENCY_TRACK} />
              </li>
            ))}
          </ul>
          {pay && pay.rows.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{t.dbBarAgency}{pay.rows.length > 4 && <> · {fill(t.dbMore, { n: pay.rows.length - 4 })}</>}</p>}
        </section>
      </div>

      {beforeCharts}
      {data && (
        <Collapsible title={t.dbSalesTitle} summary={t.dbChartsSummary} storageKey="today-charts" className="p-0">
          <SalesProfit data={data} today={today} />
        </Collapsible>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sales and profit charts                                             */
/* ------------------------------------------------------------------ */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => { if (e) setW(e.contentRect.width); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** A tidy axis: max and step in rupees, and the unit to label ticks in. */
export function niceAxis(max: number): { top: number; step: number; unit: number } {
  const unit = max >= 1e5 ? 1e5 : 1e3;
  const m = Math.max(max / unit, 1);
  // Try round steps (1, 2, 2.5, 5 × 10ⁿ) and keep the one with the lowest top that gives 3–6 grid lines.
  let best = { top: Infinity, step: 1 };
  for (let k = Math.floor(Math.log10(m)) - 2; k <= Math.floor(Math.log10(m)) + 1; k++) {
    for (const b of [1, 2, 2.5, 5]) {
      const step = b * 10 ** k, count = Math.ceil(m / step);
      if (count >= 3 && count <= 6 && count * step < best.top) best = { top: count * step, step };
    }
  }
  return { top: best.top * unit, step: best.step * unit, unit };
}

export function SalesProfit({ data, today }: { data: Accounts; today: string }) {
  const { t, lang } = useAdminI18n();
  const [view, setView] = useState<"months" | "years">("months");
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const points = useMemo(() => (view === "months" ? monthlySeries(data, today) : yearlySeries(data, today)), [data, today, view]);
  const total = view === "months" ? sumSeries(points) : points[points.length - 1] ?? { sales: 0, costs: 0, profit: 0, bookings: 0 };
  const label = (p: PeriodPoint, style: "short" | "long" | "narrow" = "short") => (view === "months" ? monthName(p.key, lang, style) : p.key);
  const hasAny = points.some((p) => p.sales > 0 || p.costs > 0);

  return (
    <section className="min-w-0 rounded-[14px] border border-border bg-card p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="kh-h2 text-[22px]">{t.dbSalesTitle}</h2><p className="mt-0.5 text-sm text-muted-foreground">{view === "months" ? t.dbSalesHelpMonths : t.dbSalesHelpYears}</p></div>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label={t.dbPeriod} className="inline-flex rounded-md border border-border bg-background p-1">
            {(["months", "years"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setActive(null); }} className={`min-h-9 rounded px-3 text-sm font-semibold ${view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{v === "months" ? t.dbMonths : t.dbYears}</button>
            ))}
          </div>
          <Button variant="link" size="sm" className="h-auto px-0" aria-pressed={table} onClick={() => setTable((x) => !x)}>{table ? t.dbShowChart : t.dbShowTable}</Button>
        </div>
      </div>

      <dl className="mt-4 flex flex-wrap gap-x-9 gap-y-3">
        {([[view === "months" ? t.dbSales12 : fill(t.dbSalesYear, { y: points[points.length - 1]?.key ?? "" }), total.sales, ""], [t.dbCosts, total.costs, ""], [t.dbProfit, total.profit, "text-success"]] as const).map(([k, v, cls], i) => (
          <div key={k}>
            <dt><Label>{k}</Label></dt>
            <dd className={`mt-0.5 text-xl font-extrabold ${cls} ${v < 0 ? "!text-destructive" : ""}`}><Amount n={v} /></dd>
            {i === 2 && total.sales > 0 && <dd className="text-xs text-muted-foreground">{fill(t.dbMargin, { p: ((total.profit / total.sales) * 100).toFixed(1) })}</dd>}
          </div>
        ))}
      </dl>

      {!hasAny ? <p className="mt-6 rounded-md bg-muted/60 p-4 text-sm text-muted-foreground">{t.dbNoSales}</p> : table ? (
        <div tabIndex={0} role="region" aria-label={t.dbSalesTitle} className="mt-4 overflow-x-auto focus-visible:ring-2 focus-visible:ring-[var(--kh-focus)]">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground"><tr>
              <th className="py-2 text-start">{view === "months" ? t.dbMonth : t.dbYear}</th><th className="py-2 text-end">{t.dbSalesShort}</th><th className="py-2 text-end">{t.dbCosts}</th><th className="py-2 text-end">{t.dbProfit}</th><th className="py-2 text-end">{t.dbBookings}</th>
            </tr></thead>
            <tbody className="divide-y divide-border">
              {[...points].reverse().map((p) => (
                <tr key={p.key}><td className="py-2">{label(p, "long")}</td><td className="py-2 text-end"><Amount n={p.sales} /></td><td className="py-2 text-end"><Amount n={p.costs} /></td><td className={`py-2 text-end font-semibold ${p.profit < 0 ? "text-destructive" : "text-success"}`}><Amount n={p.profit} /></td><td className="py-2 text-end tabular-nums">{p.bookings}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-4 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: COST }} aria-hidden="true" />{t.dbCosts}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: PROFIT }} aria-hidden="true" />{t.dbProfit}</span>
            <span className="text-xs">{t.dbTapHint}</span>
          </div>
          <BarCharts points={points} label={label} active={active} setActive={setActive} t={t} lang={lang} />
        </>
      )}
    </section>
  );
}

function BarCharts({ points, label, active, setActive, t, lang }: {
  points: PeriodPoint[]; label: (p: PeriodPoint, s?: "short" | "long" | "narrow") => string; active: number | null; setActive: (i: number | null) => void; t: AdminDict; lang: Lang;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const narrow = W > 0 && W < 520;
  const H1 = narrow ? 180 : 230, H2 = narrow ? 84 : 100;
  const left = narrow ? 30 : 44, right = 6;
  const n = points.length;
  const band = W > 0 ? (W - left - right) / n : 0;
  const bw = Math.min(narrow ? 18 : 36, band * 0.6);
  const sales = niceAxis(Math.max(...points.map((p) => p.sales), 1));
  const pMax = Math.max(...points.map((p) => p.profit), 0), pMin = Math.min(...points.map((p) => p.profit), 0);
  const prof = niceAxis(Math.max(pMax, -pMin, 1));
  const pTop = pMax > 0 ? prof.top : 0, pBottom = pMin < 0 ? -prof.top : 0;
  const unitWord = (u: number) => (u === 1e5 ? t.dbLakh : t.dbThousand);
  const y1 = (v: number) => 14 + (H1 - 14 - 26) * (1 - v / sales.top);
  const y2 = (v: number) => 14 + (H2 - 14 - 6) * ((pTop - v) / Math.max(pTop - pBottom, 1));
  const x = (i: number) => left + band * i + (band - bw) / 2;
  const fmt = (v: number, u: number) => String(Number((v / u).toFixed(1)));
  const peak = points.reduce((m, p, i) => (p.sales > (points[m]?.sales ?? 0) ? i : m), 0);
  const last = n - 1;
  const shown = active ?? null;
  const tip = shown !== null ? points[shown] : null;

  const ticks = (top: number, step: number) => { const out: number[] = []; for (let v = 0; v <= top + 1; v += step) out.push(v); return out; };
  const hit = (i: number, h: number) => (
    <rect key={`h${i}`} x={left + band * i} y={0} width={band} height={h} fill="transparent" tabIndex={0} role="button"
      aria-label={`${label(points[i]!, "long")}: ${t.dbSalesShort} ${money(points[i]!.sales)}, ${t.dbProfit} ${money(points[i]!.profit)}`}
      onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
      onClick={() => setActive(active === i ? null : i)} className="cursor-pointer outline-none focus-visible:stroke-secondary" />
  );

  return (
    <div ref={ref} className="relative mt-2" dir="ltr">
      {W > 0 && <>
        <p className="text-xs text-muted-foreground">{fill(t.dbAxisUnit, { unit: unitWord(sales.unit) })}</p>
        <svg width={W} height={H1} className="block overflow-visible text-[12px]" role="group" aria-label={t.dbSalesTitle}>
          {ticks(sales.top, sales.step).map((v) => <g key={v}><line x1={left} x2={W - right} y1={y1(v)} y2={y1(v)} stroke="var(--border)" /><text x={left - 6} y={y1(v) + 4} textAnchor="end" fill="var(--muted-foreground)">{fmt(v, sales.unit)}</text></g>)}
          {points.map((p, i) => {
            const cost = Math.min(p.costs, p.sales), gain = Math.max(0, p.sales - p.costs);
            const dim = shown !== null && shown !== i;
            return (
              <g key={p.key} opacity={dim ? 0.45 : 1}>
                {cost > 0 && <rect x={x(i)} y={y1(cost)} width={bw} height={Math.max(0, y1(0) - y1(cost))} fill={COST} />}
                {gain > 0 && <rect x={x(i)} y={y1(p.sales)} width={bw} height={Math.max(1, y1(cost) - y1(p.sales) - (cost > 0 ? 2 : 0))} rx={3} fill={PROFIT} />}
                {(i === peak || i === last) && p.sales > 0 && <text x={x(i) + bw / 2} y={y1(p.sales) - 5} textAnchor="middle" fontWeight={800} fill="var(--foreground)">{fmt(p.sales, sales.unit)}</text>}
                <text x={x(i) + bw / 2} y={H1 - 8} textAnchor="middle" fill={i === last ? "var(--foreground)" : "var(--muted-foreground)"} fontWeight={i === last ? 800 : 400}>{label(p, narrow && n > 8 ? "narrow" : "short")}</text>
              </g>
            );
          })}
          {points.map((_, i) => hit(i, H1))}
        </svg>
        <p className="mt-3 text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">{t.dbProfitEach} <span className="font-normal normal-case tracking-normal">({unitWord(prof.unit)})</span></p>
        <svg width={W} height={H2} className="block overflow-visible text-[12px]" role="group" aria-label={t.dbProfitEach}>
          {[pTop, 0, pBottom].filter((v, i, a) => a.indexOf(v) === i).map((v) => <g key={v}><line x1={left} x2={W - right} y1={y2(v)} y2={y2(v)} stroke="var(--border)" /><text x={left - 6} y={y2(v) + 4} textAnchor="end" fill="var(--muted-foreground)">{fmt(v, prof.unit)}</text></g>)}
          {points.map((p, i) => {
            const top = y2(Math.max(p.profit, 0)), bottom = y2(Math.min(p.profit, 0));
            const best = points.reduce((m, q, j) => (q.profit > (points[m]?.profit ?? 0) ? j : m), 0);
            return (
              <g key={p.key} opacity={shown !== null && shown !== i ? 0.45 : 1}>
                {p.profit !== 0 && <rect x={x(i)} y={top} width={bw} height={Math.max(1, bottom - top)} rx={3} fill={p.profit < 0 ? LOSS : PROFIT} />}
                {(i === best || i === last || p.profit < 0) && p.profit !== 0 && <text x={x(i) + bw / 2} y={p.profit < 0 ? bottom + 12 : top - 4} textAnchor="middle" fontWeight={800} fill="var(--foreground)">{fmt(p.profit, prof.unit)}</text>}
              </g>
            );
          })}
          {points.map((_, i) => hit(i, H2))}
        </svg>
        {tip && shown !== null && (
          <div role="status" className="pointer-events-none absolute top-6 z-10 rounded-lg bg-primary px-3 py-2 text-[13px] leading-relaxed text-primary-foreground shadow-lg"
            style={x(shown) > W / 2 ? { right: Math.max(0, W - x(shown) + 8) } : { left: x(shown) + bw + 8 }}>
            <b>{label(tip, "long")}</b><br />
            {t.dbSalesShort}: <b>{money(tip.sales)}</b><br />
            {t.dbCosts}: <b>{money(tip.costs)}</b><br />
            {t.dbProfit}: <b className={tip.profit < 0 ? "text-red-300" : "text-emerald-300"}>{money(tip.profit)}</b>{tip.sales > 0 && <> · {((tip.profit / tip.sales) * 100).toFixed(1)}%</>}<br />
            <span className="opacity-75">{fill(t.dbBookingsN, { n: tip.bookings })}</span>
          </div>
        )}
      </>}
    </div>
  );
}
