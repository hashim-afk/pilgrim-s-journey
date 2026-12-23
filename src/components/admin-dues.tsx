import { useMemo, useState } from "react";
import { AlertTriangle, Clock3 } from "lucide-react";
import { RemindButton, money, today, voucherBusiness, type Accounts, type AccountsCtx } from "@/components/admin-accounts";
import { FilterChips, Loading, WhatsAppMenu, type Chip } from "@/components/admin-ui";
import { EmptyState, NoMatch, PageHead, StatStrip } from "@/components/admin-kit";
import { Pager, pageOf } from "@/components/admin-layout";
import { DATE } from "@/lib/admin-format";
import { fill, useAdminI18n } from "@/lib/admin-i18n";
import { receivables, type DueBucket, type Receivable } from "@/lib/dashboard";
import { reminderMessage } from "@/lib/documents";
import { whatsappReplyUrl } from "@/lib/reply-templates";

/** Payments due: who owes us money and when, across booking invoices and tickets sold on their own. */

type Open = { openInvoice?: ((number: string) => void) | undefined; openTicket?: ((id: string) => void) | undefined };

/** The customer, and the invoice number or flight the money is for. Opens the record. */
export function DueName({ row, openInvoice, openTicket }: { row: Receivable } & Open) {
  const { t } = useAdminI18n();
  const ref = "text-xs font-normal text-muted-foreground";
  const text = (
    <>
      <bdi dir="auto">{row.customer}</bdi>{" "}
      {row.kind === "invoice" ? <bdi dir="ltr" className={`font-mono ${ref}`}>{row.invoice.number}</bdi> : <span className={ref}>{t.duTicket} <bdi dir="ltr">{row.route}</bdi></span>}
    </>
  );
  const open = row.kind === "invoice" ? openInvoice && (() => openInvoice(row.invoice.number)) : openTicket && (() => openTicket(row.ticketId));
  return open
    ? <button type="button" className="cursor-pointer text-start font-bold hover:underline focus-visible:underline" onClick={open}>{text}</button>
    : <span className="font-bold">{text}</span>;
}

/** When it is due, in words: red when late, amber within 7 days or when there is no date. */
export function DueWhen({ row }: { row: Receivable }) {
  const { t, lang } = useAdminI18n();
  const ticket = row.kind === "ticket";
  const date = row.date ? new Date(row.date + "T00:00:00").toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { day: "numeric", month: "short" }) : "";
  const words = row.bucket === "late" ? fill(ticket ? t.duTravelled : t.dbDaysLate, { n: row.daysLate })
    : row.bucket === "none" ? (ticket ? t.duNoTravel : t.dbNoDue)
    : fill(ticket ? t.duTravels : t.dbDue, { date });
  const cls = row.bucket === "late" ? "text-destructive" : row.bucket === "later" ? "text-muted-foreground" : "text-[var(--kh-amber)]";
  const Icon = row.bucket === "late" ? AlertTriangle : row.bucket === "week" ? Clock3 : null;
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-medium ${cls}`}>{Icon && <Icon className="h-3 w-3" aria-hidden="true" />}{words}</span>;
}

/** The WhatsApp reminder. Staff press send themselves; nothing goes to a customer automatically. */
export function DueRemind({ row, ctx, reload }: { row: Receivable; ctx: AccountsCtx; reload: () => Promise<void> }) {
  const { t } = useAdminI18n();
  if (row.kind === "invoice") return <RemindButton invoice={row.invoice} paid={row.paid} ctx={ctx} reload={reload} />;
  if (!row.phone) return <span className="text-xs text-muted-foreground">{t.acRemNoPhone}</span>;
  return (
    <WhatsAppMenu label={t.acRemSend} link={(l) => whatsappReplyUrl(row.phone, reminderMessage(
      { customer_name: row.customer, invoice_number: "", ticket_route: row.route, total: row.total, paid: row.paid, due_date: row.date }, ctx.payment, voucherBusiness(), l))} />
  );
}

export function DuesTab({ data, ctx, reload, openInvoice, openTicket }: { data: Accounts | null; ctx: AccountsCtx; reload: () => Promise<void> } & Open) {
  const { t, lang } = useAdminI18n();
  const [filter, setFilter] = useState<DueBucket | "all">("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const now = today();
  const dues = useMemo(() => (data ? receivables(data, now) : null), [data, now]);
  if (!dues) return <Loading />;

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const rows = dues.rows.filter((r) => (filter === "all" || r.bucket === filter)
    && (!q || r.customer.toLowerCase().includes(q) || (r.kind === "invoice" ? r.invoice.number : r.route).toLowerCase().includes(q) || (!!digits && r.phone.replace(/\D/g, "").includes(digits))));
  const count = (b: DueBucket) => dues.rows.filter((r) => r.bucket === b).length;
  const chips: Array<Chip<DueBucket | "all">> = [
    { value: "all", label: t.filterAll, count: dues.rows.length },
    { value: "late", label: t.dbLate, count: count("late"), tone: "red" },
    { value: "week", label: t.dbThisWeek, count: count("week"), tone: "gold" },
    { value: "none", label: t.duNoDate, count: count("none"), tone: "gold" },
    { value: "later", label: t.dbLater, count: count("later") },
  ];
  const pg = pageOf(rows, page);
  const amount = (n: number) => <bdi dir="ltr">{money(n)}</bdi>;

  return (
    <div className="space-y-5">
      <PageHead title={t.duTitle} sub={t.duHelp} />
      {!dues.rows.length ? <EmptyState title={t.dbNothingToCollect} /> : (
        <>
          <div className="@3xl:[&>section]:grid-cols-4!"><StatStrip label={t.duTitle} items={[
            { label: t.duOwed, value: amount(dues.total) },
            { label: t.dbLate, value: amount(dues.byBucket.late), tone: dues.byBucket.late > 0 ? "red" : undefined },
            { label: t.dbThisWeek, value: amount(dues.byBucket.week), tone: dues.byBucket.week > 0 ? "amber" : undefined },
            { label: t.duNoDate, value: amount(dues.byBucket.none), hint: dues.byBucket.none > 0 ? t.duNoDateHint : undefined },
          ]} /></div>
          <FilterChips chips={chips} value={filter} onChange={(f) => { setFilter(f); setPage(0); }} label={t.filterLabel} />
          <input type="search" dir="auto" className="field h-11" placeholder={t.duSearch} aria-label={t.duSearch} value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
          {!rows.length ? <NoMatch text={t.duNoMatch} onClear={() => { setQuery(""); setFilter("all"); }} /> : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {pg.items.map((r) => (
                <li key={r.key} className="grid gap-x-4 gap-y-2 px-4 py-3 @xl:grid-cols-[minmax(0,1fr)_auto_11rem] @xl:items-center @xl:px-5">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><DueName row={r} openInvoice={openInvoice} openTicket={openTicket} /><DueWhen row={r} /></span>
                    <span className="block text-xs text-muted-foreground">
                      {r.phone && <bdi dir="ltr">{r.phone}</bdi>}
                      {r.kind === "invoice" && r.invoice.last_reminded_at && <>{r.phone && " · "}{fill(t.acRemLast, { when: new Date(r.invoice.last_reminded_at).toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", DATE) })}</>}
                    </span>
                  </span>
                  <span className="text-sm @xl:text-end"><bdi dir="ltr" className="font-bold tabular-nums">{money(r.balance)}</bdi><span className="block text-xs text-muted-foreground">{fill(t.dbLeftOf, { total: money(r.total) })}</span></span>
                  <span className="@xl:text-end"><DueRemind row={r} ctx={ctx} reload={reload} /></span>
                </li>
              ))}
            </ul>
          )}
          <Pager page={pg.page} pages={pg.pages} total={rows.length} onPage={(p) => { setPage(p); window.scrollTo({ top: 0 }); }} />
        </>
      )}
    </div>
  );
}
