import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowUp, Banknote, Columns3, Eye, Pencil, Plus, Printer, Save, SlidersHorizontal, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { fetchAll } from "@/lib/fetch-all";
import { METHODS, methodLabel, printVoucher, today, type Accounts } from "@/components/admin-accounts";
import { createAgency, useLedgers } from "@/components/admin-agencies";
import { FilterChips, LoadError, Loading, MoreMenu, StaleBanner } from "@/components/admin-ui";
import { Pager, RecordSplit, pageOf, useSplitView } from "@/components/admin-layout";
import { ConfirmDialog, EmptyState, NoMatch, PageHead, StatStrip } from "@/components/admin-kit";
import { useLeave, useUnsavedChanges } from "@/components/admin-leave";
import type { PackagesData, TicketSale } from "@/components/admin-packages";
import type { AgencyKind } from "@/lib/agency-ledger";
import {
  airport as airportCode, buildTicketRows, checkPayment, emptyFilters, filterRows, outboundCities, outboundRoute, returnCities, returnRoute, routeOf, rs, sortRows, summarize, travelDates,
  type AgencyState, type CustomerState, type TicketRecord, type TripType, type SortDir, type SortKey, type TicketFilters, type TicketPayment, type TicketRow,
} from "@/lib/ticket-info";

const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
/** An airport typed as a bare 3-letter code is saved in capitals ("isb" → "ISB"); names like "Islamabad (ISB)" stay as typed. */
export const codeCase = (v: string) => { const x = v.trim(); return /^[A-Za-z]{3}$/.test(x) ? x.toUpperCase() : x; };

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */
function useTicketPayments() {
  const [rows, setRows] = useState<TicketPayment[] | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    // Page by page: Supabase sends at most 1,000 rows per request, and a missing payment would make a ticket look unpaid.
    const { data, error } = await fetchAll((a, b) => getSupabase().from("ticket_payments").select("*").order("paid_on", { ascending: true }).order("created_at", { ascending: true }).order("id").range(a, b));
    // Never treat a failed load as "no payments": every ticket would look unpaid (audit P0-3).
    if (error) { setError(error.message || "Network error"); return; }
    setError("");
    setRows((data ?? []).map((p) => ({ ...p, amount: num(p.amount), note: p.note ?? "" }) as TicketPayment));
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { rows, reload, error };
}

/** Error text from the database, in the admin's language where we know the wording. */
function dbError(t: AdminDict, msg: string) {
  const m = /remaining (customer|agency) balance of ((?:Rs\.|PKR) [\d,.]+)/.exec(msg);
  if (m) return fill(m[1] === "customer" ? t.tiOverCustomer : t.tiOverAgency, { amount: m[2] ?? "" });
  return msg;
}

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */
function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  // Each box sizes its own contents (container queries), so two boxes side by side never squeeze a two-column grid.
  return <section className={`@container kh-card p-5 @xl:p-6 ${className}`}>{children}</section>;
}
function Field({ label, hint, error, children, className = "" }: { label: string; hint?: string | undefined; error?: boolean | undefined; children: ReactNode; className?: string }) {
  return (
    <label className={`grid content-start gap-1.5 text-sm font-semibold ${className}`}>
      <span>{label}{error && <span className="ms-1 text-destructive" aria-hidden="true">*</span>}</span>
      {children}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}
function Amount({ n, className = "" }: { n: number; className?: string }) {
  return <bdi dir="ltr" className={`whitespace-nowrap tabular-nums ${className}`}>{rs(n)}</bdi>;
}
export function StateBadge({ state }: { state: CustomerState | AgencyState }) {
  const { t } = useAdminI18n();
  const map: Record<CustomerState | AgencyState, [string, string]> = {
    unpaid: [t.tiUnpaid, "kh-pr"],
    partial: [t.tiPartial, "kh-pa"],
    paid: [t.tiPaidFull, "kh-pg"],
    booking: [t.tiInBookingShort, "kh-pn"],
    none: [t.tkNoAgencyShort, "kh-pn"],
  };
  const [label, cls] = map[state];
  return <span className={`shrink-0 ${cls}`}>{label}</span>;
}
function Progress({ total, paid }: { total: number; paid: number }) {
  const pct = total > 0 ? Math.min(100, Math.max(0, (paid / total) * 100)) : 100;
  return <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className={`h-full rounded-full ${pct >= 100 ? "bg-success" : "bg-accent"}`} style={{ width: `${pct}%` }} /></div>;
}
function Row({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? "font-bold" : ""}`}><dt className={strong ? "" : "text-muted-foreground"}>{label}</dt><dd className="text-end">{children}</dd></div>;
}

/* ------------------------------------------------------------------ */
/* The tab                                                             */
/* ------------------------------------------------------------------ */
type View = { kind: "list" } | { kind: "details"; id: string } | { kind: "form"; id: string | null };
type Chip = "all" | "custOwes" | "agencyOwed" | "soon";

/** The ticket screen from the address: #tickets, #tickets/<id>, #tickets/<id>/edit, #tickets/new. */
function viewOf(record: string | null): View {
  if (!record) return { kind: "list" };
  if (record === "new") return { kind: "form", id: null };
  if (record.endsWith("/edit")) return { kind: "form", id: record.slice(0, -5) };
  return { kind: "details", id: record };
}

export function TicketsTab({ data, accounts, reload, record = null, onRecord, onOpenInvoice }: {
  data: PackagesData | null; accounts: Accounts | null; reload: () => Promise<void>;
  record?: string | null; onRecord?: (rec: string | null, opts?: { replace?: boolean }) => void; onOpenInvoice?: (number: string) => void;
}) {
  const { t, lang } = useAdminI18n();
  const pays = useTicketPayments();
  // The open ticket lives in the address when the dashboard gives onRecord; otherwise it is kept here.
  const [localRec, setLocalRec] = useState<string | null>(null);
  const rec = onRecord ? record : localRec;
  const go = useCallback((r: string | null, opts?: { replace?: boolean }) => { if (onRecord) onRecord(r, opts); else setLocalRec(r); }, [onRecord]);
  const view = viewOf(rec);
  const [filters, setFilters] = useState<TicketFilters>(emptyFilters());
  const [sortKey, setSortKey] = useState<SortKey>("purchase");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  // Opens on the work to do: tickets where the customer still owes money (UX audit). "All" is one tap away.
  const [chip, setChipState] = useState<Chip>("custOwes");
  const [page, setPage] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [allTotals, setAllTotals] = useState(false);
  // Laptop-friendly by default: one compact row per booking (7 columns). The full 19-column table stays one click away,
  // and the choice is remembered in this browser (Dec 2026).
  const [allCols, setAllColsState] = useState<boolean>(() => { try { return localStorage.getItem("kh-tickets-all-cols") === "1"; } catch { return false; } });
  const setAllCols = (v: boolean) => { setAllColsState(v); try { localStorage.setItem("kh-tickets-all-cols", v ? "1" : "0"); } catch { /* private mode */ } };
  const [deleting, setDeleting] = useState<TicketRow | null>(null);
  const split = useSplitView();

  const ledgers = useLedgers(accounts);
  const agencyPaid = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of ledgers) for (const s of l.bills) if (s.bill.ticket_id) m.set(s.bill.ticket_id, s.paid);
    return m;
  }, [ledgers]);
  const rows = useMemo(() => {
    if (!data || !pays.rows) return null;
    const name = (x: TicketRecord) => accounts?.agencies.find((a) => a.id === x.agency_id)?.name ?? x.agency;
    return buildTicketRows(data.tickets, pays.rows, agencyPaid, name);
  }, [data, pays.rows, agencyPaid, accounts]);

  const reloadAll = useCallback(async () => { await Promise.all([reload(), pays.reload()]); }, [reload, pays]);

  if (!pays.rows && pays.error) return <LoadError detail={pays.error} onRetry={pays.reload} />;
  if (!rows || !data) return <Loading />;
  const stale = pays.error ? <StaleBanner onRetry={pays.reload} /> : null;
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const date = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "—");
  const todayIso = today();
  const in14 = new Date(Date.now() + 14 * 86_400_000).toLocaleDateString("en-CA");
  const flyingSoon = (r: TicketRow) => travelDates(r.ticket).some((d) => d >= todayIso && d <= in14);
  const chipTest: Record<Chip, (r: TicketRow) => boolean> = { all: () => true, custOwes: (r) => r.custRemaining > 0, agencyOwed: (r) => r.agRemaining > 0, soon: flyingSoon };
  const setChip = (v: Chip) => { setChipState(v); setPage(0); if (v === "soon") { setSortKey("travel"); setSortDir("asc"); } };

  async function removeTicket(r: TicketRow) {
    const { error } = await getSupabase().from("tickets").delete().eq("id", r.ticket.id);
    if (error) { toast.error(error.message); return; }
    toast.success(t.tiDeleted);
    setDeleting(null);
    go(null, { replace: true });
    await reloadAll();
  }
  const paymentCounts = (r: TicketRow) => {
    const customer = (pays.rows ?? []).filter((p) => p.ticket_id === r.ticket.id).length;
    const billIds = new Set((accounts?.bills ?? []).filter((b) => b.ticket_id === r.ticket.id).map((b) => b.id));
    const allocs = (accounts?.allocations ?? []).filter((a) => billIds.has(a.bill_id));
    const own = allocs.filter((a) => accounts?.agency.find((p) => p.id === a.payment_id)?.ticket_id === r.ticket.id).length;
    return { customer, agency: own, shared: allocs.length - own };
  };
  // D2: the one confirmation dialog, Keep it first and focused, listing what goes with the ticket.
  const deleteCounts = deleting ? paymentCounts(deleting) : null;
  const deleteBanner = (
    <ConfirmDialog open={!!deleting} onOpenChange={(o) => { if (!o) setDeleting(null); }}
      title={deleting ? fill(t.tiDeleteConfirm, { name: deleting.ticket.customer_name }) : ""} body={t.tiCantUndo}
      consequences={deleteCounts ? [fill(t.tiDeleteCust, { n: deleteCounts.customer }), fill(t.tiDeleteAgency, { n: deleteCounts.agency }), ...(deleteCounts.shared > 0 ? [fill(t.tiDeleteShared, { n: deleteCounts.shared })] : []), t.tiDeleteBill] : []}
      confirmLabel={t.tiDeleteYes} keepLabel={t.tiKeep} onConfirm={() => (deleting ? removeTicket(deleting) : undefined)} />
  );

  /* ---------- the open record (form or details) ---------- */
  let recordView: ReactNode = null;
  if (view.kind === "form") {
    const ticket = view.id ? data.tickets.find((x) => x.id === view.id) ?? null : null;
    const row = ticket ? rows.find((r) => r.ticket.id === ticket.id) ?? null : null;
    recordView = view.id && !ticket
      ? <div className="space-y-3"><Button variant="ghost" onClick={() => go(null)}><ArrowLeft className="rtl:rotate-180" /> {t.tiAll}</Button><EmptyState title={t.tiGone} /></div>
      : <TicketForm key={view.id ?? "new"} ticket={ticket} row={row} accounts={accounts} reload={reloadAll}
          onCancel={() => go(view.id ? view.id : null, { replace: true })} onSaved={(id) => go(id, { replace: true })} />;
  } else if (view.kind === "details") {
    const row = rows.find((r) => r.ticket.id === view.id);
    recordView = !row
      ? <div className="space-y-3"><Button variant="ghost" onClick={() => go(null)}><ArrowLeft className="rtl:rotate-180" /> {t.tiAll}</Button><EmptyState title={t.tiGone} /></div>
      : (
        <div className="space-y-4">
          {deleteBanner}
          <TicketDetails row={row} accounts={accounts} payments={(pays.rows ?? []).filter((p) => p.ticket_id === row.ticket.id)} date={date} reload={reloadAll}
            onBack={() => go(null)} onEdit={() => go(`${row.ticket.id}/edit`)} onDelete={() => setDeleting(row)} onOpenInvoice={onOpenInvoice} />
        </div>
      );
  }
  const compact = !!recordView && split;

  /* ---------- list ---------- */
  const filtered = sortRows(filterRows(rows, filters), sortKey, sortDir).filter(chipTest[chip]);
  const s = summarize(filtered);
  // Display only: the selling total of tickets paid through a booking invoice, so the three figures visibly add up.
  const viaBooking = filtered.filter((r) => r.custStatus === "booking").reduce((sum, r) => sum + r.totalSell, 0);
  const narrowed = chip !== "all" || JSON.stringify(filters) !== JSON.stringify(emptyFilters());
  const filtersOn = (Object.keys(filters) as Array<keyof TicketFilters>).filter((k) => k !== "query" && filters[k] !== emptyFilters()[k]).length + (sortKey !== "purchase" || sortDir !== "desc" ? 1 : 0);
  const routes = [...new Set(rows.map((r) => routeOf(r.ticket)))].sort();
  const agencies = [...(accounts?.agencies ?? [])].filter((a) => rows.some((r) => r.ticket.agency_id === a.id)).sort((a, b) => a.name.localeCompare(b.name));
  const setF = (p: Partial<TicketFilters>) => { setFilters((f) => ({ ...f, ...p })); setPage(0); };
  const clearAll = () => { setFilters(emptyFilters()); setChipState("all"); setPage(0); };
  const open = (r: TicketRow) => go(r.ticket.id);
  const selectedId = view.kind === "details" || view.kind === "form" ? view.id : null;
  const actions = (r: TicketRow) => [
    { label: t.tiView, icon: <Eye className="h-4 w-4" />, onSelect: () => open(r) },
    { label: t.tiEdit, icon: <Pencil className="h-4 w-4" />, onSelect: () => go(`${r.ticket.id}/edit`) },
    { label: t.del, icon: <Trash2 className="h-4 w-4" />, onSelect: () => setDeleting(r), danger: true, separatorBefore: true },
  ];
  const keyCards: Array<[string, string, ("red" | "amber" | "green" | undefined)?]> = [
    [t.tiCardSales, rs(s.sales)],
    [t.tiCardCustOut, rs(s.customerOutstanding), s.customerOutstanding > 0 ? "red" : undefined],
    [t.tiCardAgOut, rs(s.agencyOutstanding), s.agencyOutstanding > 0 ? "amber" : undefined],
  ];
  const moreCards: Array<[string, string, ("red" | "amber" | "green" | undefined)?]> = [
    [t.tiCardTickets, String(s.tickets)],
    [t.tiCardPurchases, rs(s.purchases)],
    [t.tiCardProfit, rs(s.profit), s.profit < 0 ? "red" : "green"],
    [t.tiCardCustPaid, rs(s.customerPaid)],
    ...(viaBooking > 0 ? [[t.tiPaidViaBooking, rs(viaBooking)] as [string, string]] : []),
    [t.tiCardAgPaid, rs(s.agencyPaid)],
  ];
  const pg = pageOf(filtered, page);
  const th = "px-3 py-2.5 text-start font-semibold whitespace-nowrap";
  const thEnd = "px-3 py-2.5 text-end font-semibold whitespace-nowrap";
  const td = "px-3 py-3 whitespace-nowrap";
  const tdEnd = "px-3 py-3 whitespace-nowrap text-end tabular-nums";
  const addButton = <Button variant="gold" onClick={() => go("new")}><Plus /> {t.tkAdd}</Button>;

  const cardList = (
    <ul className={`space-y-3 ${compact ? "" : "@2xl:hidden"}`}>
      {pg.items.map((r) => {
        const x = r.ticket;
        const selected = selectedId === x.id;
        return (
          <li key={x.id} className={`rounded-xl border border-border bg-card p-4 text-sm shadow-sm ${selected ? "kh-row-selected" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <button type="button" onClick={() => open(r)} aria-current={selected ? "true" : undefined} className="min-w-0 cursor-pointer text-start">
                <span className="block font-semibold"><bdi dir="auto">{x.customer_name}</bdi> <span className="text-xs font-normal text-muted-foreground">· {fill(t.tkTicketsN, { n: x.tickets })}</span></span>
                {flyingSoon(r) && <span className="block text-xs font-bold text-[#8a5a12]">{t.tkSoonLabel}</span>}
              </button>
              <MoreMenu size="icon" actions={actions(r)} />
            </div>
            <button type="button" onClick={() => open(r)} tabIndex={-1} className="mt-1.5 block w-full cursor-pointer text-start text-sm"><RouteLines x={x} date={date} /></button>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs">
              <div className="space-y-1"><span className="block text-muted-foreground">{t.tiSecCustomer}</span><StateBadge state={r.custStatus} />{r.custRemaining > 0 && <span className="block">{t.tiRemaining}: <Amount n={r.custRemaining} className="font-semibold text-destructive" /></span>}</div>
              <div className="space-y-1"><span className="block text-muted-foreground">{t.tiSecAgency}{r.agencyName ? ` · ${r.agencyName}` : ""}</span><StateBadge state={r.agStatus} />{r.agRemaining > 0 && <span className="block">{t.tiRemaining}: <Amount n={r.agRemaining} className="font-semibold text-[#8a5a12]" /></span>}</div>
            </div>
          </li>
        );
      })}
    </ul>
  );

  const list = (
    <div className="space-y-4">
      {stale}
      <PageHead title={t.tkTitle} sub={compact ? undefined : t.tkHelp} actions={addButton} />

      {!compact && (
        <div>
          <StatStrip label={narrowed ? t.tiCardsFiltered : t.tiCardsAll} items={(allTotals ? [...keyCards, ...moreCards] : keyCards).map(([label, value, tone]) => ({ label, value: <bdi dir="ltr">{value}</bdi>, tone }))} />
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>{narrowed ? t.tiCardsFiltered : t.tiCardsAll}</span>
            {allTotals && viaBooking > 0 && <span>{t.tiTotalsExplain}</span>}
            <button type="button" className="cursor-pointer font-semibold text-secondary underline" aria-expanded={allTotals} onClick={() => setAllTotals((v) => !v)}>{allTotals ? t.tiTotalsLess : t.tiTotalsMore}</button>
          </p>
        </div>
      )}

      <FilterChips label={t.filterLabel} value={chip} onChange={setChip} chips={[
        { value: "custOwes", label: t.tiChipCustOwes, count: rows.filter(chipTest.custOwes).length, tone: "red" },
        { value: "agencyOwed", label: t.tiChipAgencyOwed, count: rows.filter(chipTest.agencyOwed).length, tone: "gold" },
        { value: "soon", label: t.tkFlyingSoon, count: rows.filter(flyingSoon).length },
        { value: "all", label: t.filterAll, count: rows.length },
      ]} />

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" dir="auto" className="field h-11 min-w-48 flex-1" placeholder={t.tkSearchPh} aria-label={t.acAgSearch} value={filters.query} onChange={(e) => setF({ query: e.target.value })} />
        {/* Sort, dates, statuses, agency and route stay behind one button until asked for (UX audit). */}
        <Button variant="outline" className="h-11" aria-expanded={filtersOpen} aria-controls="ticket-filters" onClick={() => setFiltersOpen((o) => !o)}>
          <SlidersHorizontal /> {filtersOn ? fill(t.tiFiltersN, { n: filtersOn }) : t.uiFilters}
        </Button>
      </div>

      {filtersOpen && (
        <div id="ticket-filters" className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="grid gap-3 @xl:grid-cols-2">
            <Field label={t.acAgSort}>
              <select className="field" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
                {(["purchase", "travel", "name", "tickets", "sell", "buy", "custRemaining", "agRemaining", "profit"] as SortKey[]).map((k) => <option key={k} value={k}>{t[`tiSort_${k}`]}</option>)}
              </select>
            </Field>
            <Field label={t.tiOrder}>
              <select className="field" value={sortDir} onChange={(e) => setSortDir(e.target.value as SortDir)}>
                <option value="desc">{sortKey === "name" ? t.tiZA : sortKey === "purchase" || sortKey === "travel" ? t.tiNewest : t.tiHighest}</option>
                <option value="asc">{sortKey === "name" ? t.tiAZ : sortKey === "purchase" || sortKey === "travel" ? t.tiOldest : t.tiLowest}</option>
              </select>
            </Field>
          </div>
          <div className={`grid gap-3 @xl:grid-cols-2 ${compact ? "" : "@4xl:grid-cols-4"}`}>
            <Field label={t.tiBoughtFrom}><input type="date" dir="ltr" className="field text-start" value={filters.boughtFrom} onChange={(e) => setF({ boughtFrom: e.target.value })} /></Field>
            <Field label={t.tiBoughtTo}><input type="date" dir="ltr" className="field text-start" value={filters.boughtTo} onChange={(e) => setF({ boughtTo: e.target.value })} /></Field>
            <Field label={t.tiTravelFrom}><input type="date" dir="ltr" className="field text-start" value={filters.travelFrom} onChange={(e) => setF({ travelFrom: e.target.value })} /></Field>
            <Field label={t.tiTravelTo}><input type="date" dir="ltr" className="field text-start" value={filters.travelTo} onChange={(e) => setF({ travelTo: e.target.value })} /></Field>
            <Field label={t.tiCustStatus}>
              <select className="field" value={filters.customer} onChange={(e) => setF({ customer: e.target.value as TicketFilters["customer"] })}>
                <option value="">{t.filterAll}</option><option value="unpaid">{t.tiUnpaid}</option><option value="partial">{t.tiPartial}</option><option value="paid">{t.tiPaidFull}</option>
                {rows.some((r) => r.custStatus === "booking") && <option value="booking">{t.tiInBookingShort}</option>}
              </select>
            </Field>
            <Field label={t.tiAgStatus}>
              <select className="field" value={filters.agency} onChange={(e) => setF({ agency: e.target.value as TicketFilters["agency"] })}>
                <option value="">{t.filterAll}</option><option value="unpaid">{t.tiUnpaid}</option><option value="partial">{t.tiPartial}</option><option value="paid">{t.tiPaidFull}</option>
              </select>
            </Field>
            <Field label={t.tiAgency}>
              <select className="field" value={filters.agencyId} onChange={(e) => setF({ agencyId: e.target.value })}>
                <option value="">{t.filterAll}</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            <Field label={t.tkRoute}>
              <select className="field" value={filters.route} onChange={(e) => setF({ route: e.target.value })}>
                <option value="">{t.filterAll}</option>{routes.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
          </div>
          {narrowed && <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={clearAll}><X /> {t.tiClear}</Button></div>}
        </div>
      )}

      {!deleting || recordView ? null : deleteBanner}

      {!filtered.length ? (narrowed ? <NoMatch text={t.tkNoMatch} onClear={clearAll} /> : <EmptyState title={t.tkEmpty} action={<Button variant="gold" className="self-start" onClick={() => go("new")}><Plus /> {t.tkAdd}</Button>} />) : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{fill(t.tiBookingsCount, { a: filtered.length, b: s.tickets })}</p>
          {!compact && <Button variant="ghost" size="sm" className="hidden @2xl:inline-flex" aria-pressed={allCols} onClick={() => setAllCols(!allCols)}><Columns3 /> {allCols ? t.tiColsFewer : t.tiColsAll}</Button>}
        </div>
        {/* Computer: the full table, scrolls sideways; the customer column stays put. Beside an open ticket: cards. */}
        {!compact && !allCols && (
        <div className="hidden rounded-xl border border-border bg-card @2xl:block">
          <p className="border-b border-border ps-4 pe-2.5 py-2 text-xs text-muted-foreground">{t.tiCompactHint}</p>
          <div tabIndex={-1} role="region" aria-label={t.tkTitle} className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-[13px] text-muted-foreground">
                <tr className="border-b border-border">
                  <th scope="col" className="ps-4 pe-2.5 py-2.5 text-start font-medium">{t.tiSecCustomer}</th>
                  <th scope="col" className="px-2.5 py-2.5 text-start font-medium">{t.tiColRouteDates}</th>
                  <th scope="col" className="px-2.5 py-2.5 text-end font-medium">{t.tiColTickets}</th>
                  <th scope="col" className="px-2.5 py-2.5 text-end font-medium">{t.tiSecSelling}</th>
                  <th scope="col" className="px-2.5 py-2.5 text-end font-medium">{t.tiSecAgency}</th>
                  <th scope="col" className="px-2.5 py-2.5 text-end font-medium">{t.tiGrossProfit}</th>
                  <th scope="col" className="px-2.5 py-2.5"><span className="sr-only">{t.tiActions}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pg.items.map((r) => {
                  const x = r.ticket;
                  return (
                    <tr key={x.id} className="group align-top hover:bg-muted/40">
                      <th scope="row" className="ps-4 pe-2.5 py-3 text-start font-normal">
                        <button type="button" onClick={() => open(r)} className="cursor-pointer text-start font-semibold hover:underline"><bdi dir="auto">{x.customer_name}</bdi></button>
                        {x.customer_phone && <span className="block font-mono text-xs text-muted-foreground"><bdi dir="ltr">{x.customer_phone}</bdi></span>}
                        {flyingSoon(r) && <span className="block text-xs font-medium text-[var(--kh-amber)]">{t.tkSoonLabel}</span>}
                      </th>
                      <td className="px-2.5 py-3">
                        <RouteLines x={x} date={date} />
                        <span className="mt-1 block text-xs text-muted-foreground">{fill(t.tiBoughtOn, { date: date(x.purchase_date) })}</span>
                      </td>
                      <td className="px-2.5 py-3 text-end font-mono tabular-nums">{x.tickets}</td>
                      <td className="px-2.5 py-3 text-end">
                        <Amount n={r.totalSell} className="font-medium" />
                        <span className="mt-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                          <StateBadge state={r.custStatus} />
                          {r.custStatus !== "booking" && r.custRemaining > 0 && r.custRemaining < r.totalSell && <span className="text-xs text-destructive">{fill(t.tiLeftAmount, { amount: rs(r.custRemaining) })}</span>}
                        </span>
                      </td>
                      <td className="px-2.5 py-3 text-end">
                        {r.agencyName ? <><Amount n={r.totalBuy} className="font-medium" /><span className="block max-w-[11rem] truncate ms-auto text-xs text-muted-foreground" title={r.agencyName}><bdi dir="auto">{r.agencyName}</bdi></span></> : <span className="text-xs font-semibold text-destructive">{t.tkNoAgencyShort}</span>}
                        <span className="mt-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                          <StateBadge state={r.agStatus} />
                          {r.agRemaining > 0 && r.agRemaining < r.totalBuy && <span className="text-xs text-[var(--kh-amber)]">{fill(t.tiLeftAmount, { amount: rs(r.agRemaining) })}</span>}
                        </span>
                      </td>
                      <td className={`px-2.5 py-3 text-end font-medium ${r.profit < 0 ? "text-destructive" : ""}`}><Amount n={r.profit} /></td>
                      <td className="ps-1 pe-3 py-2 text-end"><MoreMenu size="icon" actions={actions(r)} /></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-foreground/20 text-[13px]">
                <tr>
                  <th scope="row" className="ps-4 pe-2.5 py-3 text-start font-medium whitespace-nowrap">{fill(t.tiRowsShown, { n: filtered.length })}</th>
                  <td />
                  <td className="px-2.5 py-3 text-end font-mono font-medium tabular-nums">{s.tickets}</td>
                  <td className="px-2.5 py-3 text-end"><Amount n={s.sales} className="font-medium" /><span className="block text-xs text-destructive">{fill(t.tiLeftAmount, { amount: rs(s.customerOutstanding) })}</span></td>
                  <td className="px-2.5 py-3 text-end"><Amount n={s.purchases} className="font-medium" /><span className="block text-xs text-[var(--kh-amber)]">{fill(t.tiLeftAmount, { amount: rs(s.agencyOutstanding) })}</span></td>
                  <td className={`px-2.5 py-3 text-end font-medium ${s.profit < 0 ? "text-destructive" : ""}`}><Amount n={s.profit} /></td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
        )}
        {!compact && allCols && (
        <div className="hidden rounded-xl border border-border bg-card shadow-sm @2xl:block">
          <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">{t.tiScrollHint}</p>
          <div tabIndex={0} role="region" aria-label={t.tkTitle} className="relative overflow-x-auto focus-visible:ring-2 focus-visible:ring-secondary">
            <table className="w-full min-w-[2300px] text-sm">
              <caption className="sr-only">{t.tkTitle}</caption>
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr className="border-b border-border text-[11px] uppercase tracking-wide">
                  <td className="sticky start-0 z-10 bg-muted px-4 py-2" />
                  <th scope="colgroup" colSpan={5} className="px-3 py-2 text-start">{t.tiSecTicket}</th>
                  <th scope="colgroup" colSpan={2} className="border-s border-border px-3 py-2 text-start">{t.tiSecSelling}</th>
                  <th scope="colgroup" colSpan={3} className="border-s border-border px-3 py-2 text-start">{t.tiSecPurchasing}</th>
                  <th scope="colgroup" colSpan={3} className="border-s border-border px-3 py-2 text-start">{t.tiSecCustomer}</th>
                  <th scope="colgroup" colSpan={3} className="border-s border-border px-3 py-2 text-start">{t.tiSecAgency}</th>
                  <td className="border-s border-border px-3 py-2" />
                  <td className="px-3 py-2" />
                </tr>
                <tr>
                  <th scope="col" className={`sticky start-0 z-10 bg-muted ${th} px-4`}>{t.acCustomer}</th>
                  <th scope="col" className={thEnd}>{t.tiColTickets}</th>
                  <th scope="col" className={th}>{t.acPhone}</th>
                  <th scope="col" className={th}>{t.tkPurchaseDate}</th>
                  <th scope="col" className={th}>{t.tkRoute}</th>
                  <th scope="col" className={th}>{t.tkTravelDate}</th>
                  <th scope="col" className={`border-s border-border ${thEnd}`}>{t.tiPerTicket}</th>
                  <th scope="col" className={thEnd}>{t.tiTotal}</th>
                  <th scope="col" className={`border-s border-border ${th}`}>{t.tiAgency}</th>
                  <th scope="col" className={thEnd}>{t.tiPerTicket}</th>
                  <th scope="col" className={thEnd}>{t.tiTotal}</th>
                  <th scope="col" className={`border-s border-border ${thEnd}`}>{t.tiPaid}</th>
                  <th scope="col" className={thEnd}>{t.tiRemaining}</th>
                  <th scope="col" className={th}>{t.tiStatus}</th>
                  <th scope="col" className={`border-s border-border ${thEnd}`}>{t.tiPaid}</th>
                  <th scope="col" className={thEnd}>{t.tiRemaining}</th>
                  <th scope="col" className={th}>{t.tiStatus}</th>
                  <th scope="col" className={`border-s border-border ${thEnd}`}>{t.tiGrossProfit}</th>
                  <th scope="col" className={th}><span className="sr-only">{t.tiActions}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pg.items.map((r) => {
                  const x = r.ticket;
                  return (
                    <tr key={x.id} className="group align-top hover:bg-muted/30">
                      <th scope="row" className="sticky start-0 z-10 bg-card px-4 py-3 text-start font-normal group-hover:bg-muted">
                        <button type="button" onClick={() => open(r)} className="cursor-pointer text-start font-semibold hover:underline"><bdi dir="auto">{x.customer_name}</bdi></button>
                        {flyingSoon(r) && <span className="block text-xs font-bold text-[#8a5a12]">{t.tkSoonLabel}</span>}
                      </th>
                      <td className={tdEnd}>{x.tickets}</td>
                      <td className={td}><bdi dir="ltr">{x.customer_phone || "—"}</bdi></td>
                      <td className={td}>{date(x.purchase_date)}</td>
                      <td className="whitespace-nowrap px-3 py-3"><RouteLines x={x} /></td>
                      <td className={td}><span className="grid gap-y-1 leading-5"><span>{date(x.travel_date)}</span>{x.trip_type === "return" && <span>{date(x.return_date)}</span>}</span></td>
                      <td className={`border-s border-border ${tdEnd}`}><Amount n={x.sell_price} /></td>
                      <td className={`${tdEnd} font-semibold`}><Amount n={r.totalSell} /></td>
                      <td className={`border-s border-border ${td}`}>{r.agencyName || <span className="text-xs font-semibold text-destructive">{t.tkNoAgencyShort}</span>}</td>
                      <td className={tdEnd}><Amount n={x.buy_price} /></td>
                      <td className={`${tdEnd} font-semibold`}><Amount n={r.totalBuy} /></td>
                      <td className={`border-s border-border ${tdEnd}`}>{r.custStatus === "booking" ? "—" : <Amount n={r.custPaid} />}</td>
                      <td className={`${tdEnd} ${r.custRemaining > 0 ? "font-semibold text-destructive" : ""}`}>{r.custStatus === "booking" ? "—" : <Amount n={r.custRemaining} />}</td>
                      <td className={td}><StateBadge state={r.custStatus} /></td>
                      <td className={`border-s border-border ${tdEnd}`}><Amount n={r.agPaid} /></td>
                      <td className={`${tdEnd} ${r.agRemaining > 0 ? "font-semibold text-[#8a5a12]" : ""}`}><Amount n={r.agRemaining} /></td>
                      <td className={td}><StateBadge state={r.agStatus} /></td>
                      <td className={`border-s border-border ${tdEnd} font-bold ${r.profit < 0 ? "text-destructive" : "text-success"}`}><Amount n={r.profit} /></td>
                      <td className="px-3 py-2.5 text-end">
                        <span className="inline-flex gap-1">
                          <Button variant="outline" size="sm" onClick={() => open(r)}><Eye /> {t.tiView}</Button>
                          <MoreMenu size="icon" actions={actions(r).slice(1)} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-primary font-bold">
                <tr>
                  <th scope="row" className="sticky start-0 z-10 bg-card px-4 py-3 text-start whitespace-nowrap">{fill(t.tiRowsShown, { n: filtered.length })}</th>
                  <td className={tdEnd}>{s.tickets}</td>
                  <td colSpan={4} />
                  <td className="border-s border-border" />
                  <td className={tdEnd}><Amount n={s.sales} /></td>
                  <td className="border-s border-border" colSpan={2} />
                  <td className={tdEnd}><Amount n={s.purchases} /></td>
                  <td className={`border-s border-border ${tdEnd}`}><Amount n={s.customerPaid} /></td>
                  <td className={tdEnd}><Amount n={s.customerOutstanding} /></td>
                  <td />
                  <td className={`border-s border-border ${tdEnd}`}><Amount n={s.agencyPaid} /></td>
                  <td className={tdEnd}><Amount n={s.agencyOutstanding} /></td>
                  <td />
                  <td className={`border-s border-border ${tdEnd} ${s.profit < 0 ? "text-destructive" : "text-success"}`}><Amount n={s.profit} /></td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
        )}

        {/* Phone (and beside an open ticket): one card per ticket; everything else is on the ticket itself. */}
        {cardList}
        <Pager page={pg.page} pages={pg.pages} total={filtered.length} onPage={(p) => { setPage(p); window.scrollTo({ top: 0 }); }} />
      </>}
    </div>
  );

  return <RecordSplit list={list} record={recordView} label={t.tkTitle} />;
}

/* ------------------------------------------------------------------ */
/* View details                                                        */
/* ------------------------------------------------------------------ */
function TicketDetails({ row, accounts, payments, date, reload, onBack, onEdit, onDelete, onOpenInvoice }: {
  row: TicketRow; accounts: Accounts | null; payments: TicketPayment[]; date: (d: string | null) => string; reload: () => Promise<void>;
  onBack: () => void; onEdit: () => void; onDelete: () => void; onOpenInvoice?: ((number: string) => void) | undefined;
}) {
  const { t } = useAdminI18n();
  const x = row.ticket;
  const invoiceNo = x.invoice_id ? accounts?.invoices.find((i) => i.id === x.invoice_id)?.number ?? "" : "";

  // Agency payments tied to this ticket's bill.
  const bill = accounts?.bills.find((b) => b.ticket_id === x.id) ?? null;
  const allocs = bill ? (accounts?.allocations ?? []).filter((a) => a.bill_id === bill.id) : [];
  const agencyItems: PayItem[] = allocs.flatMap((a) => {
    const p = accounts?.agency.find((q) => q.id === a.payment_id);
    if (!p) return [];
    const single = (accounts?.allocations ?? []).filter((q) => q.payment_id === p.id).length === 1;
    const editable = p.ticket_id === x.id && single;
    return [{ id: p.id, date: p.paid_on, amount: a.amount, method: p.method, note: p.description, ref: p.voucher_number, editable, onPrint: () => printVoucher(p, invoiceNo || null) }];
  }).sort((a, b) => a.date.localeCompare(b.date));
  const tiedTotal = agencyItems.reduce((s, i) => s + i.amount, 0);
  const advance = Math.max(0, Math.round((row.agPaid - tiedTotal) * 100) / 100);

  async function saveCustomer(id: string | null, v: PayInput): Promise<string | null> {
    const sb = getSupabase();
    const body = { paid_on: v.date, amount: v.amount, method: v.method, note: v.note.trim() };
    const { error } = id ? await sb.from("ticket_payments").update(body).eq("id", id) : await sb.from("ticket_payments").insert({ ...body, ticket_id: x.id });
    if (error) return dbError(t, error.message);
    await reload();
    return null;
  }
  async function deleteCustomer(id: string) {
    const { error } = await getSupabase().from("ticket_payments").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success(t.tiPayDeleted);
    await reload();
  }
  async function saveAgency(id: string | null, v: PayInput): Promise<string | null> {
    const { error } = await getSupabase().rpc("save_ticket_agency_payment", { p_ticket_id: x.id, p_payment_id: id, p_paid_on: v.date, p_amount: v.amount, p_method: v.method, p_note: v.note.trim() });
    if (error) return dbError(t, error.message);
    await reload();
    return null;
  }
  async function deleteAgency(id: string) {
    const { error } = await getSupabase().from("agency_payments").delete().eq("id", id).eq("ticket_id", x.id);
    if (error) { toast.error(error.message); return; }
    toast.success(t.tiPayDeleted);
    await reload();
  }

  const info = (label: string, value: ReactNode) => <Row label={label}>{value}</Row>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={onBack}><ArrowLeft className="rtl:rotate-180" /> {t.tiAll}</Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onEdit}><Pencil /> {t.tiEdit}</Button>
          <MoreMenu actions={[{ label: t.del, icon: <Trash2 className="h-4 w-4" />, onSelect: onDelete, danger: true }]} />
        </div>
      </div>
      <div>
        <h1 className="kh-h1">{x.customer_name}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <bdi dir="auto">{routeOf(x)}</bdi> · {x.trip_type === "return" ? t.tiReturn : t.tiOneWay} · {date(x.travel_date)}{x.trip_type === "return" && <> – {date(x.return_date)}</>} · {fill(t.tkTicketsN, { n: x.tickets })}
          <span className="inline-flex items-center gap-1">{t.tiSecCustomer}: <StateBadge state={row.custStatus} /></span>
          <span className="inline-flex items-center gap-1">{t.tiSecAgency}: <StateBadge state={row.agStatus} /></span>
        </p>
      </div>

      <div className="grid gap-4 @2xl:grid-cols-2">
        <Panel>
          <h3 className="kh-h3">{t.tiSecTicketDetails}</h3>
          <dl className="mt-2 divide-y divide-border text-sm">
            {info(t.acCustomer, x.customer_name)}
            {info(t.tkNumber, x.tickets)}
            {info(t.acPhone, x.customer_phone ? <a className="underline" href={`tel:${x.customer_phone}`}><bdi dir="ltr">{x.customer_phone}</bdi></a> : "—")}
            {info(t.tkPurchaseDate, date(x.purchase_date))}
            {info(t.tiTripType, x.trip_type === "return" ? t.tiReturn : t.tiOneWay)}
            {info(t.tiOutbound, <><RoutePath codes={outboundRoute(x)} full={outboundCities(x)} /><span className="block text-xs text-muted-foreground">{date(x.travel_date)} · {x.stops.length ? fill(t.tiStopsN, { n: x.stops.length }) : t.tiDirectShort}</span></>)}
            {x.trip_type === "return" && info(t.tiReturnFlight, <><RoutePath codes={returnRoute(x)} full={returnCities(x)} /><span className="block text-xs text-muted-foreground">{date(x.return_date)} · {x.return_stops.length ? fill(t.tiStopsN, { n: x.return_stops.length }) : t.tiDirectShort}</span></>)}
            {x.notes && info(t.notesOpt, <bdi dir="auto">{x.notes}</bdi>)}
            {invoiceNo && info(t.tiBooking, onOpenInvoice ? <button type="button" className="cursor-pointer font-semibold text-secondary underline" onClick={() => onOpenInvoice(invoiceNo)}><bdi dir="ltr">{invoiceNo}</bdi></button> : <bdi dir="ltr">{invoiceNo}</bdi>)}
          </dl>
        </Panel>
        {/* One place for the prices and the profit; paid and remaining are in the two payment boxes below. */}
        <Panel>
          <div className="grid gap-x-8 @md:grid-cols-2">
            <div>
              <h3 className="kh-h3">{t.tiSecSellingDetails}</h3>
              <dl className="mt-2 divide-y divide-border text-sm">
                {info(t.tiSellPer, <Amount n={x.sell_price} />)}
                <Row label={t.tiTotalSell} strong><Amount n={row.totalSell} /> <span className="block text-xs font-normal text-muted-foreground"><bdi dir="ltr">{x.tickets} × {rs(x.sell_price)}</bdi></span></Row>
              </dl>
            </div>
            <div>
              <h3 className="kh-h3 max-@md:mt-4">{t.tiSecPurchasingDetails}</h3>
              <dl className="mt-2 divide-y divide-border text-sm">
                {info(t.tiAgency, row.agencyName || <span className="font-semibold text-destructive">{t.tkNoAgencyShort}</span>)}
                {info(t.tiBuyPer, <Amount n={x.buy_price} />)}
                <Row label={t.tiTotalBuy} strong><Amount n={row.totalBuy} /> <span className="block text-xs font-normal text-muted-foreground"><bdi dir="ltr">{x.tickets} × {rs(x.buy_price)}</bdi></span></Row>
              </dl>
            </div>
          </div>
          <dl className="mt-3 border-t border-border pt-2 text-sm"><Row label={t.tiGrossProfit} strong><Amount n={row.profit} className={row.profit < 0 ? "text-destructive" : "text-success"} /></Row></dl>
        </Panel>
      </div>

      <div className="grid gap-4 @2xl:grid-cols-2">
        <PaymentsPanel side="customer" title={t.tiSecCustPayments} totalLabel={t.tiTotalSell} total={row.totalSell} paid={row.custPaid} state={row.custStatus} defaultMethod="cash"
          items={payments.map((p) => ({ id: p.id, date: p.paid_on, amount: p.amount, method: p.method, note: p.note, editable: true }))}
          blocked={x.invoice_id ? fill(t.tiCustInBooking, { n: invoiceNo }) : null}
          onSave={saveCustomer} onDelete={deleteCustomer} date={date} />
        <PaymentsPanel side="agency" title={t.tiSecAgPayments} totalLabel={t.tiTotalBuy} total={row.totalBuy} paid={row.agPaid} state={row.agStatus} defaultMethod="bank"
          items={agencyItems} advance={advance}
          blocked={!x.agency_id ? t.tiNeedAgency : row.totalBuy <= 0 ? t.tiNothingToPay : null}
          onSave={saveAgency} onDelete={deleteAgency} date={date} />
      </div>

    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Payment history + add / edit / delete                               */
/* ------------------------------------------------------------------ */
type PayItem = { id: string; date: string; amount: number; method: string; note: string; ref?: string; editable: boolean; onPrint?: () => void };
type PayInput = { date: string; amount: number; method: string; note: string };

function PaymentsPanel({ side, title, totalLabel, total, paid, state, items, advance = 0, blocked, defaultMethod, onSave, onDelete, date }: {
  side: "customer" | "agency"; title: string; totalLabel: string; total: number; paid: number; state: CustomerState | AgencyState;
  items: PayItem[]; advance?: number; blocked: string | null; defaultMethod: string;
  onSave: (id: string | null, v: PayInput) => Promise<string | null>; onDelete: (id: string) => Promise<void>; date: (d: string | null) => string;
}) {
  const { t } = useAdminI18n();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const remaining = Math.max(0, Math.round((total - paid) * 100) / 100);
  const current = editing && editing !== "new" ? items.find((i) => i.id === editing) ?? null : null;
  const formId = `${side}-pay-form`;

  return (
    <Panel className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="kh-h3">{title}</h3>
        <StateBadge state={state} />
      </div>
      {blocked && state === "booking" ? <p className="rounded-md bg-muted/60 p-3 text-sm">{blocked}</p> : <>
        <dl className="text-sm">
          <Row label={totalLabel}><Amount n={total} /></Row>
          <Row label={t.tiTotalPaid}><Amount n={paid} className="text-success" /></Row>
          <Row label={t.tiRemaining} strong><Amount n={remaining} className={remaining > 0 ? (side === "customer" ? "text-destructive" : "text-[#8a5a12]") : "text-success"} /></Row>
        </dl>
        <Progress total={total} paid={paid} />

        <div>
          <h4 className="text-sm font-semibold">{t.tiHistory}</h4>
          {!items.length && advance <= 0 ? <p className="mt-1 text-sm text-muted-foreground">{t.tiNoPayments}</p> : (
            <ul className="mt-2 divide-y divide-border rounded-md border border-border">
              {items.map((i) => (
                <li key={i.id} className="px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold"><Amount n={i.amount} /></span>
                      <span className="block text-xs text-muted-foreground">{date(i.date)} · {methodLabel(t, i.method)}{i.ref && <> · <bdi dir="ltr">{i.ref}</bdi></>}</span>
                      {i.note && <span className="block text-xs"><bdi dir="auto">{i.note}</bdi></span>}
                      {!i.editable && <span className="block text-xs text-muted-foreground">{t.tiFromAgencies}</span>}
                    </div>
                    <span className="flex shrink-0 gap-1">
                      {i.onPrint && <Button variant="ghost" size="sm" onClick={i.onPrint} aria-label={t.tiPrintVoucher}><Printer /></Button>}
                      {i.editable && <Button variant="ghost" size="sm" onClick={() => { setEditing(i.id); setConfirmDel(null); }} aria-label={t.tiEditPayment}><Pencil /></Button>}
                      {i.editable && <Button variant="ghost" size="sm" onClick={() => { setConfirmDel(i.id); setEditing(null); }} aria-label={t.tiDeletePayment}><Trash2 /></Button>}
                    </span>
                  </div>
                  <ConfirmDialog open={confirmDel === i.id} onOpenChange={(o) => { if (!o) setConfirmDel(null); }} title={t.tiDeletePayment}
                    body={fill(t.tiDeletePayConfirm, { amount: rs(i.amount) })} confirmLabel={t.tiDeletePayment} keepLabel={t.tiKeep}
                    onConfirm={async () => { await onDelete(i.id); }} />
                  {editing === i.id && current && <PaymentForm key={i.id} id={formId} side={side} total={total} others={paid - current.amount} start={current} defaultMethod={defaultMethod} onCancel={() => setEditing(null)} onSave={async (v) => { const e = await onSave(i.id, v); if (!e) { setEditing(null); toast.success(t.tiPaySaved); } return e; }} />}
                </li>
              ))}
              {advance > 0 && <li className="px-3 py-2.5 text-sm"><span className="font-semibold"><Amount n={advance} /></span><span className="block text-xs text-muted-foreground">{t.tiAdvance}</span></li>}
            </ul>
          )}
        </div>

        {blocked ? <p className="rounded-md bg-muted/60 p-3 text-sm">{blocked}</p>
          : editing === "new" ? <PaymentForm id={formId} side={side} total={total} others={paid} start={null} defaultMethod={defaultMethod} onCancel={() => setEditing(null)} onSave={async (v) => { const e = await onSave(null, v); if (!e) { setEditing(null); toast.success(t.tiPaySaved); } return e; }} />
          : remaining > 0 ? <Button variant={side === "customer" ? "gold" : "navy"} className="w-full @xl:w-auto" onClick={() => { setEditing("new"); setConfirmDel(null); }}><Banknote /> {side === "customer" ? t.tiAddCustPay : t.tiAddAgPay}</Button>
          : <p className="text-sm font-semibold text-success">{side === "customer" ? t.tiCustDone : t.tiAgDone}</p>}
      </>}
    </Panel>
  );
}

function PaymentForm({ id, side, total, others, start, defaultMethod, onSave, onCancel }: {
  id: string; side: "customer" | "agency"; total: number; others: number; start: PayItem | null; defaultMethod: string;
  onSave: (v: PayInput) => Promise<string | null>; onCancel: () => void;
}) {
  const { t } = useAdminI18n();
  const [f, setF] = useState<{ date: string; amount: string; method: string; note: string }>({ date: start?.date ?? today(), amount: start ? String(start.amount) : "", method: start?.method ?? defaultMethod, note: start?.note ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false); // a double click can't send the payment twice
  const left = Math.max(0, Math.round((total - others) * 100) / 100);

  async function submit() {
    if (saving.current) return;
    const amount = num(f.amount);
    if (!f.date) { setError(t.tiNeedDate); return; }
    const p = checkPayment(total, others, amount);
    if (p) { setError(p.kind === "zero" ? t.tiNeedAmount : fill(side === "customer" ? t.tiOverCustomer : t.tiOverAgency, { amount: rs(p.left) })); return; }
    saving.current = true; setBusy(true); setError(null);
    const e = await onSave({ date: f.date, amount, method: f.method, note: f.note });
    saving.current = false; setBusy(false);
    if (e) setError(e);
  }

  return (
    <form id={id} className="mt-3 space-y-3 rounded-md border border-dashed border-border p-3" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      <p className="text-sm font-semibold">{start ? t.tiEditPayment : side === "customer" ? t.tiAddCustPay : t.tiAddAgPay}</p>
      <div className="grid gap-3 @xl:grid-cols-2">
        {/* Same words as the invoice payment form (UX audit). The amount starts empty: no grey number that looks filled. */}
        <Field label={t.acPayDate}><input type="date" required dir="ltr" className="field text-start" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={t.acPayAmount} hint={fill(t.acPayUpTo, { amount: rs(left) })}>
          <input type="number" inputMode="decimal" min={1} step="any" required dir="ltr" className="field text-start" value={f.amount} aria-invalid={!!error}
            onChange={(e) => { setF({ ...f, amount: e.target.value }); setError(null); }} autoFocus />
        </Field>
        <Field label={t.acPayMethod}>
          <select className="field" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{METHODS.map((m) => <option key={m} value={m}>{methodLabel(t, m)}</option>)}</select>
        </Field>
        <Field label={t.acPayRef}><input dir="auto" className="field" maxLength={500} placeholder={t.acPayRefPh} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      {left > 0 && num(f.amount) !== left && <button type="button" className="cursor-pointer text-xs font-semibold text-secondary underline" onClick={() => { setF({ ...f, amount: String(left) }); setError(null); }}>{fill(t.tiFillRemaining, { amount: rs(left) })}</button>}
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-sm font-semibold text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>{t.close}</Button>
        <Button type="submit" variant="gold" disabled={busy} aria-busy={busy || undefined}><Save /> {busy ? t.acSaving : start ? t.tiSaveChanges : t.tiSavePayment}</Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit a ticket                                                 */
/* ------------------------------------------------------------------ */
function TicketForm({ ticket, row, accounts, reload, onCancel, onSaved }: { ticket: TicketSale | null; row: TicketRow | null; accounts: Accounts | null; reload: () => Promise<void>; onCancel: () => void; onSaved: (id: string) => void }) {
  const { t } = useAdminI18n();
  const [f, setF] = useState({
    customer_name: ticket?.customer_name ?? "", customer_phone: ticket?.customer_phone ?? "", tickets: ticket ? String(ticket.tickets) : "1",
    purchase_date: ticket?.purchase_date ?? today(), flight_from: ticket?.flight_from ?? "", flight_to: ticket?.flight_to ?? "",
    travel_date: ticket?.travel_date ?? "", trip_type: (ticket?.trip_type ?? "oneway") as TripType, stops: ticket?.stops ?? [], return_date: ticket?.return_date ?? "", return_stops: ticket?.return_stops ?? [], return_from: ticket?.return_from ?? "", return_to: ticket?.return_to ?? "", sell_price: ticket ? String(ticket.sell_price) : "", agency_id: ticket?.agency_id ?? "", buy_price: ticket ? String(ticket.buy_price) : "", notes: ticket?.notes ?? "",
  });
  const [newAgency, setNewAgency] = useState({ name: "", kind: "ticketing" as AgencyKind });
  // Unsaved changes: compared with what the form held when it opened.
  const [baseline] = useState(() => JSON.stringify([f, newAgency]));
  useUnsavedChanges("ticket", JSON.stringify([f, newAgency]) !== baseline);
  const leave = useLeave();
  const [missing, setMissing] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const agencies = [...(accounts?.agencies ?? [])].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "ticketing" ? -1 : 1));
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setError(null); };
  const count = Math.floor(num(f.tickets)), sell = num(f.sell_price), buy = num(f.buy_price);
  const totalSell = count * sell, totalBuy = count * buy;
  const bad = (k: string) => missing.includes(k);

  const saving = useRef(false);
  async function save() {
    if (saving.current) return; // a double click can't save the ticket twice
    const need: Array<[string, boolean]> = [
      ["customer_name", !f.customer_name.trim()], ["customer_phone", f.customer_phone.replace(/\D/g, "").length < 7],
      ["tickets", !(count >= 1) || String(count) !== f.tickets.trim()], ["purchase_date", !f.purchase_date],
      ["flight_from", !f.flight_from.trim()], ["flight_to", !f.flight_to.trim()], ["travel_date", !f.travel_date],
      ["return_date", f.trip_type === "return" && (!f.return_date || (!!f.travel_date && f.return_date < f.travel_date))],
      ["return_from", f.trip_type === "return" && !f.return_from.trim()], ["return_to", f.trip_type === "return" && !f.return_to.trim()],
      ["sell_price", !(sell > 0)], ["agency_id", !f.agency_id || (f.agency_id === "__new" && !newAgency.name.trim())], ["buy_price", !(buy > 0)],
    ];
    const miss = need.filter(([, b]) => b).map(([k]) => k);
    setMissing(miss);
    if (miss.length) { setError(t.tiFixFields); return; }
    if (row && row.custStatus !== "booking" && totalSell < row.custPaid) { setError(fill(t.tiSellBelowPaid, { total: rs(totalSell), paid: rs(row.custPaid) })); return; }
    if (row && totalBuy < row.agPaid) { setError(fill(t.tiBuyBelowPaid, { total: rs(totalBuy), paid: rs(row.agPaid) })); return; }
    saving.current = true; setBusy(true);
    let agencyId: string | null = f.agency_id;
    if (agencyId === "__new") {
      agencyId = await createAgency({ name: newAgency.name, kind: newAgency.kind }, t);
      if (!agencyId) { saving.current = false; setBusy(false); return; }
    }
    const agencyName = accounts?.agencies.find((a) => a.id === agencyId)?.name ?? newAgency.name.trim();
    const body = {
      customer_name: f.customer_name.trim(), customer_phone: f.customer_phone.trim(), tickets: count, purchase_date: f.purchase_date,
      flight_from: codeCase(f.flight_from), flight_to: codeCase(f.flight_to), travel_date: f.travel_date, sell_price: sell, buy_price: buy,
      trip_type: f.trip_type, stops: f.stops.map(codeCase).filter(Boolean),
      return_date: f.trip_type === "return" ? f.return_date : null, return_stops: f.trip_type === "return" ? f.return_stops.map(codeCase).filter(Boolean) : [],
      return_from: f.trip_type === "return" ? codeCase(f.return_from) : "", return_to: f.trip_type === "return" ? codeCase(f.return_to) : "",
      agency_id: agencyId, agency: agencyName, notes: f.notes.trim(),
    };
    const sb = getSupabase();
    const res = ticket ? await sb.from("tickets").update(body).eq("id", ticket.id).select("id").single() : await sb.from("tickets").insert(body).select("id").single();
    saving.current = false; setBusy(false);
    if (res.error) { setError(res.error.message); return; }
    toast.success(t.tkSaved);
    await reload();
    onSaved(String(res.data.id));
  }

  const inputCls = (k: string, extra = "") => `field ${extra} ${bad(k) ? "border-destructive ring-1 ring-destructive" : ""}`;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="ghost" onClick={() => leave(onCancel)}><ArrowLeft className="rtl:rotate-180" /> {t.tiBack}</Button>
      </div>
      <div><h1 className="kh-h1">{ticket ? t.tkEdit : t.tkAdd}</h1><p className="mt-1 text-sm text-muted-foreground">{ticket ? t.tiEditHelp : t.tiAllRequired}</p></div>

      <Panel>
        <h3 className="kh-h3">{t.tiSecTicketDetails}</h3>
        <div className="mt-3 grid gap-4 @2xl:grid-cols-3">
          <Field label={t.acCustomer} error={bad("customer_name")}><input dir="auto" required className={inputCls("customer_name")} aria-invalid={bad("customer_name")} value={f.customer_name} onChange={(e) => set({ customer_name: e.target.value })} /></Field>
          <Field label={t.acPhone} error={bad("customer_phone")} hint={bad("customer_phone") ? t.tiPhoneHint : undefined}><input dir="ltr" required inputMode="tel" className={inputCls("customer_phone", "text-start")} aria-invalid={bad("customer_phone")} placeholder="03xx-xxxxxxx" value={f.customer_phone} onChange={(e) => set({ customer_phone: e.target.value })} /></Field>
          <Field label={t.tkNumber} error={bad("tickets")} hint={bad("tickets") ? t.tkNeedCount : undefined}><input type="number" inputMode="numeric" min={1} step={1} required dir="ltr" className={inputCls("tickets", "text-start")} aria-invalid={bad("tickets")} value={f.tickets} onChange={(e) => set({ tickets: e.target.value })} /></Field>
          <Field label={t.tkPurchaseDate} error={bad("purchase_date")}><input type="date" required dir="ltr" className={inputCls("purchase_date", "text-start")} aria-invalid={bad("purchase_date")} value={f.purchase_date} onChange={(e) => set({ purchase_date: e.target.value })} /></Field>
          <Field label={t.notesOpt} className="@2xl:col-span-2"><input dir="auto" className="field" placeholder={t.tkNotesPh} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        </div>
      </Panel>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="kh-h3">{t.tiSecFlight}</h3>
          <div role="radiogroup" aria-label={t.tiTripType} className="inline-flex rounded-lg border border-border bg-muted/50 p-1">
            {(["oneway", "return"] as TripType[]).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={f.trip_type === v} onClick={() => set(v === "return" && !f.return_from.trim() && !f.return_to.trim() ? { trip_type: v, return_from: f.flight_to, return_to: f.flight_from, return_stops: f.return_stops.length ? f.return_stops : [...f.stops].reverse() } : { trip_type: v })}
                className={`min-h-9 cursor-pointer rounded-md px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${f.trip_type === v ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                {v === "oneway" ? t.tiOneWay : t.tiReturn}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 space-y-3">
          <p className="text-sm font-semibold text-muted-foreground">{t.tiOutbound} <span className="font-normal">· {t.tiCodeHint}</span></p>
          <div className="grid gap-4 @2xl:grid-cols-3">
            <Field label={t.tkFlightFrom} error={bad("flight_from")}><input dir="auto" required className={inputCls("flight_from")} aria-invalid={bad("flight_from")} placeholder={t.tkFromPh} value={f.flight_from} onChange={(e) => set({ flight_from: e.target.value })} /></Field>
            <Field label={t.tkFlightTo} error={bad("flight_to")}><input dir="auto" required className={inputCls("flight_to")} aria-invalid={bad("flight_to")} placeholder={t.tkToPh} value={f.flight_to} onChange={(e) => set({ flight_to: e.target.value })} /></Field>
            <Field label={t.tkTravelDate} error={bad("travel_date")}><input type="date" required dir="ltr" className={inputCls("travel_date", "text-start")} aria-invalid={bad("travel_date")} value={f.travel_date} onChange={(e) => set({ travel_date: e.target.value })} /></Field>
          </div>
          <StopsEditor id="out" label={t.tiOutbound} stops={f.stops} onChange={(stops) => set({ stops })} from={f.flight_from} to={f.flight_to} />
        </div>
        {f.trip_type === "return" && (
          <div className="mt-5 space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-muted-foreground">{t.tiReturnFlight}</p>
              <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => set({ return_from: f.flight_to, return_to: f.flight_from, return_stops: [...f.stops].reverse() })}><ArrowLeftRight /> {t.tiReverseOutbound}</Button>
            </div>
            <div className="grid gap-4 @2xl:grid-cols-3">
              <Field label={t.tkFlightFrom} error={bad("return_from")}><input dir="auto" required className={inputCls("return_from")} aria-invalid={bad("return_from")} placeholder={t.tkToPh} value={f.return_from} onChange={(e) => set({ return_from: e.target.value })} /></Field>
              <Field label={t.tkFlightTo} error={bad("return_to")}><input dir="auto" required className={inputCls("return_to")} aria-invalid={bad("return_to")} placeholder={t.tkFromPh} value={f.return_to} onChange={(e) => set({ return_to: e.target.value })} /></Field>
              <Field label={t.tiReturnDate} error={bad("return_date")} hint={bad("return_date") && f.return_date ? t.tiReturnBefore : undefined}><input type="date" required dir="ltr" min={f.travel_date || undefined} className={inputCls("return_date", "text-start")} aria-invalid={bad("return_date")} value={f.return_date} onChange={(e) => set({ return_date: e.target.value })} /></Field>
            </div>
            <StopsEditor id="ret" label={t.tiReturnFlight} stops={f.return_stops} onChange={(return_stops) => set({ return_stops })} from={f.return_from} to={f.return_to} />
          </div>
        )}
      </Panel>

      <div className="grid gap-4 @3xl:grid-cols-2">
        <Panel>
          <h3 className="kh-h3">{t.tiSecSellingDetails}</h3>
          <div className="mt-3 grid gap-4 @xl:grid-cols-2">
            <Field label={t.tiSellPer} error={bad("sell_price")}><input type="number" inputMode="decimal" min={0} step="any" required dir="ltr" className={inputCls("sell_price", "text-start")} aria-invalid={bad("sell_price")} placeholder="0" value={f.sell_price} onChange={(e) => set({ sell_price: e.target.value })} /></Field>
            <div className="self-end rounded-md bg-muted/60 p-3 text-sm" aria-live="polite"><span className="block text-muted-foreground">{t.tiTotalSell}</span><bdi dir="ltr" className="font-bold">{count || 0} × {rs(sell)} = {rs(totalSell)}</bdi></div>
          </div>
        </Panel>
        <Panel>
          <h3 className="kh-h3">{t.tiSecPurchasingDetails}</h3>
          <div className="mt-3 grid gap-4 @xl:grid-cols-2">
            <Field label={t.tiAgency} error={bad("agency_id")} hint={row && row.agPaid > 0 ? t.tiAgencyLocked : undefined}>
              <select required className={inputCls("agency_id")} aria-invalid={bad("agency_id")} value={f.agency_id} disabled={!!row && row.agPaid > 0} onChange={(e) => set({ agency_id: e.target.value })}>
                <option value="">{t.tiChooseAgency}</option>
                {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}{a.kind === "package" ? ` (${t.agKindShort_package})` : ""}</option>)}
                <option value="__new">{t.tkAgencyNew}</option>
              </select>
            </Field>
            <Field label={t.tiBuyPer} error={bad("buy_price")}><input type="number" inputMode="decimal" min={0} step="any" required dir="ltr" className={inputCls("buy_price", "text-start")} aria-invalid={bad("buy_price")} placeholder="0" value={f.buy_price} onChange={(e) => set({ buy_price: e.target.value })} /></Field>
            {f.agency_id === "__new" && (
              <div className="grid gap-2 rounded-md border border-dashed border-border p-3 @xl:col-span-2 @xl:grid-cols-[1fr_auto]">
                <Field label={t.tkAgencyNewName}><input dir="auto" className={inputCls("agency_id")} value={newAgency.name} onChange={(e) => setNewAgency({ ...newAgency, name: e.target.value })} /></Field>
                <Field label={t.agKind}><select className="field" value={newAgency.kind} onChange={(e) => setNewAgency({ ...newAgency, kind: e.target.value as AgencyKind })}><option value="ticketing">{t.agKind_ticketing}</option><option value="package">{t.agKind_package}</option></select></Field>
              </div>
            )}
            <div className="rounded-md bg-muted/60 p-3 text-sm @xl:col-span-2" aria-live="polite"><span className="block text-muted-foreground">{t.tiTotalBuy}</span><bdi dir="ltr" className="font-bold">{count || 0} × {rs(buy)} = {rs(totalBuy)}</bdi></div>
          </div>
        </Panel>
      </div>

      <Panel className={totalSell - totalBuy < 0 ? "border-destructive/40" : ""}>
        <dl className="grid gap-3 text-sm @xl:grid-cols-3" aria-live="polite">
          <div><dt className="text-muted-foreground">{t.tiTotalSell}</dt><dd className="text-lg font-bold"><Amount n={totalSell} /></dd></div>
          <div><dt className="text-muted-foreground">{t.tiTotalBuy}</dt><dd className="text-lg font-bold"><Amount n={totalBuy} /></dd></div>
          <div><dt className="text-muted-foreground">{t.tiGrossProfit}</dt><dd className={`text-lg font-bold ${totalSell - totalBuy < 0 ? "text-destructive" : "text-success"}`}><Amount n={totalSell - totalBuy} /></dd></div>
        </dl>
        {row && (row.custPaid > 0 || row.agPaid > 0) && <p className="mt-3 text-xs text-muted-foreground">{t.tiPaymentsKept}</p>}
      </Panel>

      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm font-semibold text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>{t.close}</Button>
        <Button type="submit" variant="gold" disabled={busy}><Save /> {busy ? t.acSaving : t.tkSave}</Button>
      </div>
    </form>
  );
}

/** A route as airport codes joined by arrows: ISB → DXB → JED. Hover shows the names as typed. */
function RoutePath({ codes, full }: { codes: string[]; full?: string[] }) {
  const { t } = useAdminI18n();
  return (
    <bdi dir="ltr" title={full?.join(" → ")} className="inline font-semibold tracking-wide">
      {codes.map((c, i) => (
        <span key={i} className="whitespace-nowrap">
          {i > 0 && <><span aria-hidden="true" className="px-1 font-normal text-muted-foreground">→</span><span className="sr-only"> {t.tiTo} </span></>}{c}
        </span>
      ))}
    </bdi>
  );
}

/** Outbound and Return routes, one labelled line each. Pass `date` to show the travel date next to each. */
function RouteLines({ x, date }: { x: TicketRecord; date?: ((d: string | null) => string) | undefined }) {
  const { t } = useAdminI18n();
  const legs = [
    { key: "out", label: t.tiOutbound, codes: outboundRoute(x), full: outboundCities(x), when: x.travel_date },
    ...(x.trip_type === "return" ? [{ key: "ret", label: t.tiReturnFlight, codes: returnRoute(x), full: returnCities(x), when: x.return_date }] : []),
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-2.5 gap-y-1 leading-5">
      {legs.map((l) => (
        <Fragment key={l.key}>
          <dt className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{l.label}</dt>
          <dd><RoutePath codes={l.codes} full={l.full} />{date && <span className="ms-2 whitespace-nowrap text-xs text-muted-foreground">{date(l.when)}</span>}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** Connecting airports for one journey, in travel order. Shows the whole route as you type. */
function StopsEditor({ id, label, stops, onChange, from, to }: { id: string; label: string; stops: string[]; onChange: (s: string[]) => void; from: string; to: string }) {
  const { t } = useAdminI18n();
  const route = [from, ...stops.filter((x) => x.trim()), to].map((x) => airportCode(x));
  const move = (i: number) => onChange(stops.map((x, j) => (j === i - 1 ? stops[i]! : j === i ? stops[i - 1]! : x)));
  return (
    <div className="space-y-2">
      {stops.map((st, i) => (
        <div key={`${id}-${i}`} className="flex items-end gap-1">
          <Field label={fill(t.tiStopN, { n: i + 1 })} className="flex-1 @2xl:max-w-sm"><input dir="auto" className="field" placeholder={t.tiStopPh} value={st} autoFocus={!st} onChange={(e) => onChange(stops.map((x, j) => (j === i ? e.target.value : x)))} /></Field>
          {i > 0 && <Button type="button" variant="ghost" size="icon" aria-label={fill(t.tiMoveStopUp, { n: i + 1 })} onClick={() => move(i)}><ArrowUp /></Button>}
          <Button type="button" variant="ghost" size="icon" aria-label={fill(t.tiRemoveStop, { n: i + 1 })} onClick={() => onChange(stops.filter((_, j) => j !== i))}><X /></Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {stops.length < 10 && <Button type="button" variant="outline" size="sm" onClick={() => onChange([...stops, ""])}><Plus /> {t.tiAddStop}</Button>}
        <span className="text-sm text-muted-foreground">{label}: <bdi dir="ltr" className="font-semibold text-foreground">{route.join(" → ")}</bdi>{!stops.length && <> · {t.tiDirectShort}</>}</span>
      </div>
    </div>
  );
}
