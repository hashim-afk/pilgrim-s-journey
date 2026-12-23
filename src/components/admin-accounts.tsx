import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlarmClock, ArrowLeft, ChevronDown, Ban, Banknote, BellRing, Building2, FileText, HandCoins, Mail, MessageCircle, Pencil, Plus, Printer, Receipt, RotateCcw, Trash2, TrendingUp, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { business } from "@/lib/site-data";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { whatsappReplyUrl } from "@/lib/reply-templates";
import { buildVoucherHtml, buildVoucherText, voucherSubject, type VoucherBusiness, type VoucherData } from "@/lib/voucher";
import { buildReceiptHtml, openPrintWindow, receiptMessage, receiptSubject, reminderMessage, type PaymentDetails, type ReceiptData } from "@/lib/documents";
import { agencyLedger, totalOwed, type Agency, type AgencyBill, type Allocation } from "@/lib/agency-ledger";
import { buildProfit } from "@/lib/profit";
import { Attachments, ProofBadge, attachmentsFor, removeStoredFiles, type Attachment } from "@/components/admin-attachments";
import { checkInvoicePayment, fieldForServerError, type PaymentFieldErrors } from "@/lib/payment-checks";
import { isRequestReused, isUnknownOutcome, newRequestId, recordInvoicePayment, type PaymentClient } from "@/lib/invoice-payment";
import { FilterChips, MoreMenu, WhatsAppMenu, type Chip } from "@/components/admin-ui";
import { ConfirmDialog, DeleteButton, EmptyState, NoMatch } from "@/components/admin-kit";
import { useLeave, useUnsavedChanges } from "@/components/admin-leave";
import { Collapsible, FieldWarning, Pager, RecordSplit, pageOf, usePhone } from "@/components/admin-layout";
import { fetchAll } from "@/lib/fetch-all";
import logo from "@/assets/logo.png";
import { DATE, DATE_TIME } from "@/lib/admin-format";

/* ------------------------------------------------------------------ */
/* Types and data                                                      */
/* ------------------------------------------------------------------ */
export type InvoiceItem = { description: string; qty: number; unit_price: number };
export type Invoice = {
  id: string; number: string; enquiry_id: string | null; customer_name: string; customer_phone: string;
  issue_date: string; due_date: string | null; items: InvoiceItem[]; discount: number; total: number;
  notes: string; cancelled: boolean; created_at: string;
  customer_email: string; group_name: string; last_reminded_at: string | null;
};
export type InvoicePayment = { id: string; invoice_id: string; receipt_number: string; paid_on: string; amount: number; method: Method; reference: string; created_at: string };
export type AgencyPayment = {
  id: string; voucher_number: string; agency: string; agency_contact: string; agency_phone: string; agency_email: string; agency_address: string;
  invoice_id: string | null; paid_on: string; amount: number; method: Method; reference: string; paid_from: string; description: string;
  created_at: string; emailed_at: string | null; emailed_to: string | null;
  agency_id: string | null; legacy: boolean; ticket_id: string | null;
  /** Saved by record_agency_payment: any part not allocated is an unallocated advance (never applied automatically). */
  explicit_allocation: boolean;
};
/** The parts of a ticket sale the money screens need. */
export type TicketLite = { id: string; customer_name: string; agency_id: string | null; invoice_id: string | null; purchase_date: string; total_sell: number; total_buy: number; customer_phone: string; travel_date: string | null; flight_from: string; flight_to: string };
/** What a customer has paid towards a ticket sold on its own (tickets in a booking are paid through its invoice). */
export type TicketPaymentLite = { ticket_id: string; amount: number };
export type Accounts = {
  invoices: Invoice[]; payments: InvoicePayment[]; agency: AgencyPayment[]; attachments: Attachment[];
  agencies: Agency[]; bills: AgencyBill[]; allocations: Allocation[]; tickets: TicketLite[]; ticketPayments: TicketPaymentLite[];
};
/** Extra context from the website content: payment details for reminders and departure group names. */
export type AccountsCtx = { payment: PaymentDetails; groups: string[] };
export type InvoicePrefill = { enquiry_id: string | null; customer_name: string; customer_phone: string; description: string; qty: number; unit_price?: number };

export const METHODS = ["cash", "bank", "jazzcash", "easypaisa", "cheque", "other"] as const;
export type Method = (typeof METHODS)[number];
type PayStatus = "unpaid" | "partly" | "paid" | "cancelled";

export const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
export const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time

function normaliseInvoice(r: Record<string, unknown>): Invoice {
  const items = Array.isArray(r["items"]) ? (r["items"] as Array<Record<string, unknown>>) : [];
  return {
    id: String(r["id"]), number: String(r["number"]), enquiry_id: (r["enquiry_id"] as string | null) ?? null,
    customer_name: String(r["customer_name"] ?? ""), customer_phone: String(r["customer_phone"] ?? ""),
    issue_date: String(r["issue_date"]), due_date: (r["due_date"] as string | null) ?? null,
    items: items.map((i) => ({ description: String(i["description"] ?? ""), qty: num(i["qty"]), unit_price: num(i["unit_price"]) })),
    discount: num(r["discount"]), total: num(r["total"]), notes: String(r["notes"] ?? ""), cancelled: !!r["cancelled"], created_at: String(r["created_at"]),
    customer_email: String(r["customer_email"] ?? ""), group_name: String(r["group_name"] ?? ""), last_reminded_at: (r["last_reminded_at"] as string | null) ?? null,
  };
}

export const emptyAccounts = (): Accounts => ({ invoices: [], payments: [], agency: [], attachments: [], agencies: [], bills: [], allocations: [], tickets: [], ticketPayments: [] });

/**
 * All money records. A failed request never replaces good data with empty lists (audit P0-3):
 * the first failure leaves `data` null with `error` set (the page shows "Couldn't load" + Try again);
 * a failed refresh keeps the earlier data on screen and sets `error` so the page can say it may be out of date.
 */
export function useAccounts() {
  const [data, setData] = useState<Accounts | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  const reload = useCallback(async (): Promise<boolean> => {
    const id = ++request.current;
    const sb = getSupabase();
    // Every table is read page by page (Supabase sends at most 1,000 rows per request); "id" keeps the pages stable.
    const [inv, pay, ag, att, agencies, bills, alloc, tk, tkPay] = await Promise.all([
      fetchAll((a, b) => sb.from("invoices").select("*").order("created_at", { ascending: false }).order("id").range(a, b)),
      fetchAll((a, b) => sb.from("invoice_payments").select("*").order("paid_on", { ascending: false }).order("id").range(a, b)),
      fetchAll((a, b) => sb.from("agency_payments").select("*").order("paid_on", { ascending: false }).order("id").range(a, b)),
      fetchAll((a, b) => sb.from("attachments").select("*").order("created_at", { ascending: true }).order("id").range(a, b)),
      fetchAll((a, b) => sb.from("agencies").select("*").order("name").order("id").range(a, b)),
      fetchAll((a, b) => sb.from("agency_bills").select("*").order("bill_date", { ascending: true }).order("id").range(a, b)),
      fetchAll((a, b) => sb.from("agency_payment_allocations").select("*").order("id").range(a, b)),
      fetchAll((a, b) => sb.from("tickets").select("id, customer_name, agency_id, invoice_id, purchase_date, total_sell, total_buy, customer_phone, travel_date, flight_from, flight_to").order("id").range(a, b)),
      fetchAll((a, b) => sb.from("ticket_payments").select("ticket_id, amount").order("id").range(a, b)),
    ]);
    const err = inv.error ?? pay.error ?? ag.error ?? att.error ?? agencies.error ?? bills.error ?? alloc.error ?? tk.error ?? tkPay.error;
    if (id !== request.current) return false; // a newer reload has started
    if (err) { setError(err.message || "Network error"); return false; }
    setError("");
    setData({
      invoices: (inv.data ?? []).map(normaliseInvoice),
      payments: (pay.data ?? []).map((p) => ({ ...p, amount: num(p.amount) }) as InvoicePayment),
      agency: (ag.data ?? []).map((p) => ({ ...p, amount: num(p.amount), legacy: !!p.legacy, agency_id: p.agency_id ?? null, ticket_id: p.ticket_id ?? null, explicit_allocation: !!p.explicit_allocation }) as AgencyPayment),
      attachments: (att.data ?? []) as Attachment[],
      agencies: (agencies.data ?? []) as Agency[],
      bills: (bills.data ?? []).map((b) => ({ ...b, amount: num(b.amount) }) as AgencyBill),
      allocations: (alloc.data ?? []).map((a) => ({ ...a, amount: num(a.amount) }) as Allocation),
      tickets: (tk.data ?? []).map((x) => ({ ...x, total_sell: num(x.total_sell), total_buy: num(x.total_buy), customer_phone: x.customer_phone ?? "", travel_date: x.travel_date ?? null, flight_from: x.flight_from ?? "", flight_to: x.flight_to ?? "" }) as TicketLite),
      ticketPayments: (tkPay.data ?? []).map((p) => ({ ticket_id: String(p.ticket_id), amount: num(p.amount) })),
    });
    return true;
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { data, reload, error };
}

function paidFor(invoiceId: string, payments: InvoicePayment[]) {
  return payments.filter((p) => p.invoice_id === invoiceId).reduce((s, p) => s + p.amount, 0);
}
function statusOf(inv: Invoice, paid: number): PayStatus {
  if (inv.cancelled) return "cancelled";
  if (inv.total > 0 && paid >= inv.total) return "paid";
  return paid > 0 ? "partly" : "unpaid";
}
export type DueState = "overdue" | "soon" | "open";
/** Payment reminder state for an invoice that still has a balance. */
export function dueStateOf(inv: Invoice, paid: number, now = today()): DueState | null {
  if (inv.cancelled || inv.total - paid <= 0) return null;
  if (!inv.due_date) return "open";
  if (inv.due_date < now) return "overdue";
  const soon = new Date(now + "T00:00:00"); soon.setDate(soon.getDate() + 7);
  return inv.due_date <= soon.toLocaleDateString("en-CA") ? "soon" : "open";
}
/** Paid up to and including this payment (by date, then entry time). */
function paidToDate(p: InvoicePayment, payments: InvoicePayment[]) {
  const key = (x: InvoicePayment) => x.paid_on + "|" + x.created_at;
  return payments.filter((x) => x.invoice_id === p.invoice_id && key(x) <= key(p)).reduce((s, x) => s + x.amount, 0);
}
export function money(n: number) {
  return `PKR ${Math.round(n).toLocaleString("en-PK")}`;
}
const sumItems = (items: InvoiceItem[]) => items.reduce((s, i) => s + i.qty * i.unit_price, 0);

/* ------------------------------------------------------------------ */
/* Small UI helpers                                                    */
/* ------------------------------------------------------------------ */
export function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  // Each box sizes its own contents (container queries).
  return <div className={`@container kh-card p-5 @xl:p-6 ${className}`}>{children}</div>;
}
export function Lbl({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`grid gap-1.5 text-sm font-semibold ${className}`}>{label}{children}</label>;
}
export function Money({ n, className = "" }: { n: number; className?: string }) {
  return <bdi dir="ltr" className={`whitespace-nowrap ${className}`}>{money(n)}</bdi>;
}
export function methodLabel(t: AdminDict, m: string) {
  const map: Record<string, string> = { cash: t.acM_cash, bank: t.acM_bank, jazzcash: t.acM_jazzcash, easypaisa: t.acM_easypaisa, cheque: t.acM_cheque, other: t.acM_other };
  return map[m] ?? m;
}
function StatusBadge({ status }: { status: PayStatus }) {
  const { t } = useAdminI18n();
  const map: Record<PayStatus, [string, string]> = {
    unpaid: [t.acSt_unpaid, "kh-pr"],
    partly: [t.acSt_partly, "kh-pa"],
    paid: [t.acSt_paid, "kh-pg"],
    cancelled: [t.acSt_cancelled, "kh-pn"],
  };
  const [label, cls] = map[status];
  return <span className={`shrink-0 ${cls}`}>{label}</span>;
}
/** Kept under its old name for the screens that use it; it now asks in the confirmation dialog (D2). */
export function ArmedDelete({ onConfirm, label }: { onConfirm: () => void; label: string }) {
  return <DeleteButton label={label} onConfirm={onConfirm} />;
}

/** Agency costs for one booking: bills linked to the invoice, tickets linked without an agency, and older payments linked to it. */
export type BookingCost = { key: string; agency: string; description: string; date: string; amount: number; status: "unpaid" | "partly" | "paid" | null };
export function bookingCosts(data: Accounts, invoiceId: string): BookingCost[] {
  const name = (id: string | null) => data.agencies.find((a) => a.id === id)?.name ?? "";
  const status = new Map<string, "unpaid" | "partly" | "paid">();
  for (const a of data.agencies) for (const s of agencyLedger(a, data.bills, data.agency, data.allocations).bills) status.set(s.bill.id, s.status);
  return [
    ...data.bills.filter((b) => b.invoice_id === invoiceId).map((b) => ({ key: b.id, agency: name(b.agency_id), description: b.description, date: b.bill_date, amount: b.amount, status: status.get(b.id) ?? null })),
    ...data.tickets.filter((x) => x.invoice_id === invoiceId && !x.agency_id && x.total_buy > 0).map((x) => ({ key: x.id, agency: "", description: x.customer_name, date: x.purchase_date, amount: x.total_buy, status: null })),
    ...data.agency.filter((p) => p.legacy && p.invoice_id === invoiceId).map((p) => ({ key: p.id, agency: p.agency, description: p.description, date: p.paid_on, amount: p.amount, status: "paid" as const })),
  ];
}
export function BillStatusBadge({ status }: { status: "unpaid" | "partly" | "paid" }) {
  const { t } = useAdminI18n();
  const map = { unpaid: [t.agBillUnpaid, "kh-pr"], partly: [t.agBillPartly, "kh-pa"], paid: [t.agBillPaid, "kh-pg"] } as const;
  const [label, cls] = map[status];
  return <span className={`shrink-0 ${cls}`}>{label}</span>;
}

/* ------------------------------------------------------------------ */
/* Overview money cards                                                */
/* ------------------------------------------------------------------ */
export function MoneyOverview({ data, onOpen, ctx, reload }: { data: Accounts | null; onOpen: (tab: "invoices" | "agency" | "reports") => void; ctx: AccountsCtx; reload: () => Promise<void> }) {
  const { t, lang } = useAdminI18n();
  const now = new Date();
  const ym = today().slice(0, 7);
  const y = String(now.getFullYear());
  const live = data?.invoices.filter((i) => !i.cancelled) ?? [];
  const liveIds = new Set(live.map((i) => i.id));
  const salesMonth = live.filter((i) => i.issue_date.startsWith(ym)).reduce((s, i) => s + i.total, 0);
  const salesYear = live.filter((i) => i.issue_date.startsWith(y)).reduce((s, i) => s + i.total, 0);
  const receivedMonth = (data?.payments ?? []).filter((p) => p.paid_on.startsWith(ym) && liveIds.has(p.invoice_id)).reduce((s, p) => s + p.amount, 0);
  const outstanding = live.reduce((s, i) => s + Math.max(0, i.total - paidFor(i.id, data?.payments ?? [])), 0);
  const weOwe = data ? totalOwed(data.agencies.map((a) => agencyLedger(a, data.bills, data.agency, data.allocations))) : 0;
  const profitYear = data ? buildProfit(data, y).totals.profit : 0;

  const card = (icon: ReactNode, label: string, value: number, onClick?: () => void, hint?: string) => (
    <button type="button" onClick={onClick} disabled={!onClick} title={hint} className={`flex flex-col items-start gap-2 rounded-lg border border-border bg-card p-4 text-start shadow-sm transition-[border-color,box-shadow] duration-200 enabled:cursor-pointer enabled:hover:border-accent enabled:hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary @xl:flex-row @xl:gap-3 @2xl:p-5 ${hint ? "col-span-2 @3xl:col-span-1" : ""}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent/15 text-primary" aria-hidden="true">{icon}</span>
      <span className="min-w-0"><span className="block text-sm text-muted-foreground">{label}</span><span className={`mt-0.5 block text-lg font-bold tabular-nums @xl:text-xl ${value < 0 ? "text-destructive" : ""}`}>{data ? <Money n={value} /> : "…"}</span>{hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}</span>
    </button>
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="kh-h2 text-[22px]">{t.ovMoney}</h2><p className="text-xs text-muted-foreground">{t.ovMoneyNote}</p></div>
      <div className="grid grid-cols-2 gap-3 @2xl:gap-4 @3xl:grid-cols-3">
        {card(<FileText className="h-5 w-5" />, t.ovSalesMonth, salesMonth, () => onOpen("invoices"))}
        {card(<TrendingUp className="h-5 w-5" />, t.ovSalesYear, salesYear, () => onOpen("invoices"))}
        {card(<Banknote className="h-5 w-5" />, t.ovReceivedMonth, receivedMonth, () => onOpen("invoices"))}
        {card(<Wallet className="h-5 w-5" />, t.ovOutstanding, outstanding, () => onOpen("invoices"))}
        {card(<Building2 className="h-5 w-5" />, t.ovWeOwe, weOwe, () => onOpen("agency"))}
        {card(<HandCoins className="h-5 w-5" />, t.ovProfitYear, profitYear, () => onOpen("reports"), t.ovProfitHint)}
      </div>
      {data && <RemindersCard data={data} ctx={ctx} reload={reload} lang={lang} onOpen={() => onOpen("invoices")} />}
    </section>
  );
}

function RemindersCard({ data, ctx, reload, lang, onOpen }: { data: Accounts; ctx: AccountsCtx; reload: () => Promise<void>; lang: "en" | "ur"; onOpen: () => void }) {
  const { t } = useAdminI18n();
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const rows = data.invoices
    .map((i) => { const paid = paidFor(i.id, data.payments); return { i, paid, due: dueStateOf(i, paid) }; })
    .filter((r): r is { i: Invoice; paid: number; due: "overdue" | "soon" } => r.due === "overdue" || r.due === "soon")
    .sort((a, b) => (a.i.due_date ?? "").localeCompare(b.i.due_date ?? ""));
  return (
    <div className="kh-card p-5 @xl:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-xl"><BellRing className="h-5 w-5 text-accent" /> {t.acRemTitle}</h2>
        <Button variant="link" size="sm" onClick={onOpen}>{t.acRemViewAll}</Button>
      </div>
      {!rows.length ? <p className="mt-2 text-sm text-muted-foreground">{t.acRemNone}</p> : (
        <ul className="mt-2 divide-y divide-border text-sm">
          {rows.slice(0, 8).map(({ i, paid, due }) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="min-w-0">
                <span className="block font-semibold">{i.customer_name} <bdi dir="ltr" className="font-mono text-xs font-normal text-muted-foreground">{i.number}</bdi></span>
                <span className={`block text-xs ${due === "overdue" ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
                  {fill(due === "overdue" ? t.acRemOverdue : t.acRemDue, { date: new Date(i.due_date + "T00:00:00").toLocaleDateString(locale, DATE) })} · {t.acBalance}: <Money n={i.total - paid} />
                  {i.last_reminded_at && <> · {fill(t.acRemLast, { when: new Date(i.last_reminded_at).toLocaleDateString(locale, DATE) })}</>}
                </span>
              </span>
              <RemindButton invoice={i} paid={paid} ctx={ctx} reload={reload} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function reminderText(invoice: Invoice, paid: number, ctx: AccountsCtx, l: "en" | "ur") {
  return reminderMessage({ customer_name: invoice.customer_name, invoice_number: invoice.number, total: invoice.total, paid, due_date: invoice.due_date }, ctx.payment, voucherBusiness(), l);
}
function noteReminded(invoice: Invoice, reload: () => Promise<void>) {
  void getSupabase().from("invoices").update({ last_reminded_at: new Date().toISOString() }).eq("id", invoice.id).then(() => reload());
}
/** The reminder as two actions (English, Urdu), for menus. Same message and same "last reminded" note as the button. */
function remindLinks(invoice: Invoice, paid: number, ctx: AccountsCtx, reload: () => Promise<void>) {
  const send = (l: "en" | "ur") => () => { window.open(whatsappReplyUrl(invoice.customer_phone, reminderText(invoice, paid, ctx, l)), "_blank", "noopener"); noteReminded(invoice, reload); };
  return { en: send("en"), ur: send("ur") };
}

export function RemindButton({ invoice, paid, ctx, reload }: { invoice: Invoice; paid: number; ctx: AccountsCtx; reload: () => Promise<void> }) {
  const { t } = useAdminI18n();
  if (!invoice.customer_phone) return <span className="text-xs text-muted-foreground">{t.acRemNoPhone}</span>;
  return (
    <WhatsAppMenu label={t.acRemSend} link={(l) => whatsappReplyUrl(invoice.customer_phone, reminderText(invoice, paid, ctx, l))}
      onSent={() => noteReminded(invoice, reload)} />
  );
}

/* ------------------------------------------------------------------ */
/* Invoices tab                                                        */
/* ------------------------------------------------------------------ */
type InvoiceFilter = PayStatus | "all" | "owing" | "overdue" | "soon";

/** Status words for an invoice, the same in the list, the invoice itself and the reminder: paid state + lateness. */
export function InvoiceStatus({ status, due }: { status: PayStatus; due: DueState | null }) {
  const { t } = useAdminI18n();
  return (
    <>
      <StatusBadge status={status} />
      {due === "overdue" && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold text-destructive-foreground"><AlarmClock className="h-3 w-3" aria-hidden="true" />{t.acFilterOverdue}</span>}
      {due === "soon" && <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent/60 px-2 py-0.5 text-[11px] font-bold text-primary"><AlarmClock className="h-3 w-3" aria-hidden="true" />{t.acFilterSoon}</span>}
    </>
  );
}

export function InvoicesTab({ data, reload, prefill, clearPrefill, ctx, record = null, onRecord, newSignal = 0 }: {
  data: Accounts | null; reload: () => Promise<void>; prefill: InvoicePrefill | null; clearPrefill: () => void; ctx: AccountsCtx;
  /** The open invoice from the address (#invoices/KH-2026-0018), "new", or null for the list. */
  record?: string | null; onRecord?: (rec: string | null, opts?: { replace?: boolean }) => void; newSignal?: number;
}) {
  const { t, lang } = useAdminI18n();
  // The open record is normally the address; without onRecord (older callers) it is kept here.
  const [localOpen, setLocalOpen] = useState<string | null>(null);
  const open = onRecord ? record : localOpen;
  const setOpen = useCallback((rec: string | null, opts?: { replace?: boolean }) => { if (onRecord) onRecord(rec, opts); else setLocalOpen(rec); }, [onRecord]);
  const [query, setQuery] = useState("");
  // Opens on the work to do: invoices with money still to collect (UX audit). "All" is one tap away.
  const [filter, setFilterState] = useState<InvoiceFilter>("owing");
  const [page, setPage] = useState(0);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const setFilter = (f: InvoiceFilter) => { setFilterState(f); setPage(0); };

  useEffect(() => { if (prefill && open !== "new") setOpen("new"); }, [prefill]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (newSignal) setOpen("new"); }, [newSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;

  const inv = open && open !== "new" ? data.invoices.find((i) => i.number === open || i.id === open) ?? null : null;
  let recordView: ReactNode = null;
  if (open === "new" || inv) {
    recordView = (
      <InvoiceEditor
        key={open === "new" ? "new" : inv!.id}
        invoice={inv}
        prefill={open === "new" ? prefill : null}
        data={data}
        ctx={ctx}
        reload={reload}
        onSaved={(number, isNew) => { clearPrefill(); if (isNew) setOpen(number, { replace: true }); }}
        onClose={() => { clearPrefill(); setOpen(null); }}
      />
    );
  } else if (open) {
    recordView = (
      <div className="space-y-3">
        <Button variant="ghost" onClick={() => setOpen(null)}><ArrowLeft className="rtl:-scale-x-100" /> {t.acBack}</Button>
        <EmptyState title={fill(t.acNotFound, { n: open })} />
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const all = data.invoices.map((i) => { const paid = paidFor(i.id, data.payments); return { i, paid, status: statusOf(i, paid), due: dueStateOf(i, paid) }; });
  const match = (r: (typeof all)[number], f: InvoiceFilter) => f === "all" || (f === "owing" ? r.status === "unpaid" || r.status === "partly" : f === "overdue" || f === "soon" ? r.due === f : r.status === f);
  const rows = all
    .filter(({ i }) => !q || [i.number, i.customer_name, i.customer_phone, i.group_name].some((v) => v.toLowerCase().includes(q)))
    .filter((r) => match(r, filter))
    .sort((x, y) => (y.i.issue_date + y.i.created_at).localeCompare(x.i.issue_date + x.i.created_at));
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const count = (f: InvoiceFilter) => all.filter((r) => match(r, f)).length;
  const chips: Array<Chip<InvoiceFilter>> = [
    { value: "owing", label: t.acChipCollect, count: count("owing"), tone: "gold" },
    { value: "overdue", label: t.acFilterOverdue, count: count("overdue"), tone: "red" },
    { value: "soon", label: t.acFilterSoon, count: count("soon"), tone: "gold" },
    { value: "paid", label: t.acSt_paid, count: count("paid"), tone: "green" },
    { value: "cancelled", label: t.acSt_cancelled, count: count("cancelled") },
    { value: "all", label: t.acFilterAll, count: all.length },
  ];
  const pg = pageOf(rows, page);
  // Group the page by the month the invoice was issued, newest first. The two newest months start open; older months
  // are folded (a tap opens them). While searching, everything found is shown.
  const months: Array<{ key: string; items: typeof rows }> = [];
  for (const r of pg.items) {
    const key = r.i.issue_date.slice(0, 7);
    const last = months[months.length - 1];
    if (last && last.key === key) last.items.push(r); else months.push({ key, items: [r] });
  }
  const compact = !!recordView;
  const isFolded = (key: string, idx: number) => !q && (folded[key] ?? (pg.page > 0 ? false : idx >= 2));

  const list = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h1 className="kh-h1">{t.acInvTitle}</h1>{!compact && <p className="mt-1 text-sm text-muted-foreground">{t.acInvHelp}</p>}</div>
        <Button variant="gold" onClick={() => setOpen("new")}><Plus /> {t.acNew}</Button>
      </div>
      <FilterChips chips={chips} value={filter} onChange={setFilter} label={t.filterLabel} />
      <input type="search" dir="auto" className="field h-11" placeholder={t.acSearch} aria-label={t.acSearch} value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
      {!rows.length ? (all.length ? <NoMatch text={t.acNoMatch} onClear={() => { setQuery(""); setFilter("all"); }} /> : <EmptyState title={t.acEmpty} />) : months.map((m, idx) => {
        const sales = m.items.filter((r) => !r.i.cancelled).reduce((sum, r) => sum + r.i.total, 0);
        const shut = isFolded(m.key, idx);
        const monthLabel = new Date(m.key + "-01T00:00:00").toLocaleDateString(locale, { month: "long", year: "numeric" });
        return (
          <section key={m.key} className="space-y-2">
            <h2 className="px-1">
              <button type="button" className="flex w-full cursor-pointer flex-wrap items-baseline justify-between gap-2 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary" aria-expanded={!shut} onClick={() => setFolded((f) => ({ ...f, [m.key]: !shut }))}>
                <span className="flex items-center gap-1.5 font-display text-lg"><ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${shut ? "-rotate-90 rtl:rotate-90" : ""}`} aria-hidden="true" />{monthLabel}</span>
                <span className="text-sm text-muted-foreground">{fill(t.acMonthSummary, { n: m.items.length })} · <Money n={sales} className="font-semibold text-foreground" /></span>
              </button>
            </h2>
            {!shut && (
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                {m.items.map(({ i, paid, status, due }) => {
                  const selected = inv?.id === i.id;
                  return (
                    <li key={i.id}>
                      <button type="button" onClick={() => setOpen(i.number || i.id)} aria-current={selected ? "true" : undefined}
                        className={`grid w-full cursor-pointer gap-2 px-4 py-3 text-start hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-secondary ${compact ? "" : "@xl:grid-cols-[minmax(0,1fr)_16rem] @xl:items-center @xl:px-5"} ${selected ? "kh-row-selected" : ""}`}>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2"><span dir="auto" className="truncate font-semibold">{i.customer_name}</span><InvoiceStatus status={status} due={due} /></span>
                          <span className="block truncate text-xs text-muted-foreground"><bdi dir="ltr" className="font-mono">{i.number}</bdi> · {new Date(i.issue_date + "T00:00:00").toLocaleDateString(locale, { day: "numeric", month: "short" })}{i.group_name && <> · {i.group_name}</>}{i.due_date && !i.cancelled && status !== "paid" && <> · {fill(t.acRemDue, { date: new Date(i.due_date + "T00:00:00").toLocaleDateString(locale, { day: "numeric", month: "short" }) })}</>}</span>
                        </span>
                        <span className={`text-sm ${compact ? "" : "@xl:text-end"}`}>
                          {i.cancelled ? <><span className="text-muted-foreground line-through"><Money n={i.total} /></span>{paid > 0 && <span className="block text-xs font-semibold text-[var(--kh-amber-ink)]">{fill(t.acCancelledPaidShort, { amount: money(paid) })}</span>}</>
                            : status === "paid" ? <span className="text-success"><span className="font-semibold">{t.acPaidInFull}</span> · <Money n={i.total} /></span>
                            : <><span className="block"><Money n={i.total - paid} className="font-bold text-destructive" /> <span className="block text-xs text-muted-foreground">{fill(t.dbLeftOf, { total: money(i.total) })}</span></span>
                                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-success" style={{ width: `${Math.min(100, Math.round((paid / Math.max(1, i.total)) * 100))}%` }} /></span></>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      <Pager page={pg.page} pages={pg.pages} total={rows.length} onPage={(p) => { setPage(p); window.scrollTo({ top: 0 }); }} />
    </div>
  );

  return <RecordSplit list={list} record={recordView} label={t.acInvTitle} />;
}

type InvoiceFieldErrors = { name?: string | undefined; items?: string | undefined; email?: string | undefined };

function InvoiceEditor({ invoice, prefill, data, ctx, reload, onSaved, onClose }: {
  invoice: Invoice | null; prefill: InvoicePrefill | null; data: Accounts; ctx: AccountsCtx; reload: () => Promise<void>; onSaved: (number: string, isNew: boolean) => void; onClose: () => void;
}) {
  const { t, lang } = useAdminI18n();
  const [name, setName] = useState(invoice?.customer_name ?? prefill?.customer_name ?? "");
  const [fieldErrs, setFieldErrs] = useState<InvoiceFieldErrors>({});
  const [phone, setPhone] = useState(invoice?.customer_phone ?? prefill?.customer_phone ?? "");
  const [email, setEmail] = useState(invoice?.customer_email ?? "");
  const [group, setGroup] = useState(invoice?.group_name ?? "");
  const [issue, setIssue] = useState(invoice?.issue_date ?? today());
  const [due, setDue] = useState(invoice?.due_date ?? "");
  const [items, setItems] = useState<InvoiceItem[]>(invoice?.items.length ? invoice.items : [{ description: prefill?.description ?? "", qty: prefill?.qty ?? 1, unit_price: prefill?.unit_price ?? 0 }]);
  const [discount, setDiscount] = useState(invoice?.discount ?? 0);
  const [notes, setNotes] = useState(invoice?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(!invoice);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const isPhone = usePhone();
  // A ref, not only state: two quick clicks on Save must not create two invoices.
  const savingRef = useRef(false);

  // Unsaved changes: what the form held when editing started, compared with what it holds now.
  const snapshot = JSON.stringify({ name, phone, email, group, issue, due, items, discount, notes });
  const [baseline, setBaseline] = useState<string | null>(null);
  useEffect(() => { setBaseline(editing ? snapshot : null); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  useUnsavedChanges("invoice", editing && baseline !== null && snapshot !== baseline);
  const leave = useLeave();

  const subtotal = sumItems(items);
  const total = Math.max(0, subtotal - discount);
  const payments = invoice ? data.payments.filter((p) => p.invoice_id === invoice.id) : [];
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const costs = invoice ? bookingCosts(data, invoice.id) : [];
  const agencyTotal = costs.reduce((s, c) => s + c.amount, 0);
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const dirty = !invoice || JSON.stringify([name, phone, email, group, issue, due || null, items, discount, notes]) !== JSON.stringify([invoice.customer_name, invoice.customer_phone, invoice.customer_email, invoice.group_name, invoice.issue_date, invoice.due_date, invoice.items, invoice.discount, invoice.notes]);
  const groupOptions = useMemo(() => Array.from(new Set([...ctx.groups, ...data.invoices.map((i) => i.group_name)].map((g) => g.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [ctx.groups, data.invoices]);

  const setItem = (idx: number, patch: Partial<InvoiceItem>) => { setItems(items.map((it, j) => (j === idx ? { ...it, ...patch } : it))); if (fieldErrs.items) setFieldErrs((e) => ({ ...e, items: undefined })); };
  const errProps = (key: keyof InvoiceFieldErrors, id: string) => (fieldErrs[key] ? { "aria-invalid": true as const, "aria-describedby": `${id}-err` } : {});
  const errLine = (key: keyof InvoiceFieldErrors, id: string) => fieldErrs[key] && <span id={`${id}-err`} className="text-xs font-semibold text-destructive">{fieldErrs[key]}</span>;

  async function save(): Promise<string | null> {
    // Same three checks as before, now also shown at the field they concern (decision D3), with focus moved there.
    const clean = items.filter((i) => i.description.trim()).map((i) => ({ description: i.description.trim(), qty: Math.max(0, num(i.qty)), unit_price: Math.max(0, num(i.unit_price)) }));
    const found: InvoiceFieldErrors = {
      ...(!name.trim() ? { name: t.acNeedName } : {}),
      ...(!clean.length ? { items: t.acNeedItem } : {}),
      ...(email.trim() && !EMAIL_RE.test(email.trim()) ? { email: t.acEmailBad } : {}),
    };
    setFieldErrs(found);
    const first = found.name ? "inv-name" : found.items ? "inv-item-0" : found.email ? "inv-email" : null;
    if (first) {
      toast.error(found.name ?? found.items ?? found.email ?? "");
      requestAnimationFrame(() => document.getElementById(first)?.focus());
      return null;
    }
    if (savingRef.current) return null;
    savingRef.current = true;
    setBusy(true);
    const row = { customer_name: name.trim(), customer_phone: phone.trim(), customer_email: email.trim(), group_name: group.trim(), issue_date: issue || today(), due_date: due || null, items: clean, discount: Math.max(0, num(discount)), notes: notes.trim(), ...(invoice ? {} : { enquiry_id: prefill?.enquiry_id ?? null }) };
    const sb = getSupabase();
    const res = invoice
      ? await sb.from("invoices").update(row).eq("id", invoice.id).select("id, number").single()
      : await sb.from("invoices").insert(row).select("id, number").single();
    savingRef.current = false;
    setBusy(false);
    if (res.error) { toast.error(fill(t.notSaved, { msg: res.error.message })); return null; }
    await reload();
    // A pay-by date before the invoice date is allowed (it may be intended), but said once more after saving.
    if (row.due_date && row.due_date < row.issue_date) toast.warning(t.acSavedDueWarn, { duration: 8000 });
    else toast.success(t.acSaved);
    setEditing(false);
    const saved = res.data as { id: string; number?: string | null };
    const id = String(saved.id);
    onSaved(String(saved.number || id), !invoice);
    return id;
  }

  /** Cancel or restore: the same single update as before; now asked first (cancel) and confirmed with a message. */
  async function setCancelled(cancelled: boolean): Promise<boolean> {
    if (!invoice) return false;
    const { error } = await getSupabase().from("invoices").update({ cancelled }).eq("id", invoice.id);
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return false; }
    await reload();
    if (cancelled) toast.success(fill(t.acCancelledToast, { n: invoice.number }), { duration: 10000, action: { label: t.uiUndo, onClick: () => { void setCancelled(false); } } });
    else toast.success(fill(t.acRestoredToast, { n: invoice.number }));
    return true;
  }
  async function remove() {
    if (!invoice) return false;
    const payIds = new Set(payments.map((p) => p.id));
    // Delete the invoice first; its files only go once that has worked (audit P1-2).
    const files = data.attachments.filter((a) => a.invoice_id === invoice.id || (a.invoice_payment_id && payIds.has(a.invoice_payment_id)));
    const { error } = await getSupabase().from("invoices").delete().eq("id", invoice.id);
    if (error) { toast.error(error.message); return false; } // the dialog stays open
    await removeStoredFiles(files);
    await reload();
    toast.success(t.acInvoiceDeleted);
    onClose();
    return true;
  }

  const waText = invoice ? (lang === "ur"
    ? `السلام علیکم ${invoice.customer_name}،\n\nکاروانِ حسنات ٹریول اینڈ ٹورز کی انوائس ${invoice.number}\nکل رقم: ${money(invoice.total)}\nادا شدہ: ${money(paid)}\nباقی: ${money(Math.max(0, invoice.total - paid))}\n\nجزاک اللہ خیر\n${business.phone}`
    : `Assalam-o-Alaikum ${invoice.customer_name},\n\nInvoice ${invoice.number} from Karwan-e-Hasnat Travel & Tours\nTotal: ${money(invoice.total)}\nPaid: ${money(paid)}\nBalance due: ${money(Math.max(0, invoice.total - paid))}\n\nJazakAllah khair\n${business.phone}`) : "";

  const canPay = !!invoice && !invoice.cancelled && invoice.total - paid > 0;
  const openPayForm = () => { setPayOpen(true); setTimeout(() => { document.getElementById("pay-form")?.scrollIntoView({ behavior: "smooth", block: "center" }); document.getElementById("pay-amount")?.focus({ preventScroll: true }); }, 50); };
  const reminder = invoice && dueStateOf(invoice, paid) && invoice.customer_phone ? remindLinks(invoice, paid, ctx, reload) : null;
  const dueBeforeIssue = !!due && !!issue && due < issue;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={() => leave(onClose)}><ArrowLeft className="rtl:-scale-x-100" /> {t.acBack}</Button>
        {invoice && (
          <div className="flex flex-wrap items-center gap-2">
            {canPay && <Button variant="navy" onClick={openPayForm}><Plus /> {t.acPayAdd}</Button>}
            {/* On a phone the reminder moves into More, so the header stays one row. */}
            {dueStateOf(invoice, paid) && !isPhone && <RemindButton invoice={invoice} paid={paid} ctx={ctx} reload={reload} />}
            <MoreMenu actions={[
              { label: t.acEditDetails, icon: <Pencil className="h-4 w-4" />, onSelect: () => setEditing(true), disabled: editing },
              { label: t.acPrint, icon: <Printer className="h-4 w-4" />, onSelect: () => printInvoice(invoice, payments, ctx.payment), disabled: dirty },
              ...(isPhone && reminder ? [
                { label: `${t.acRemindMenu} – ${t.uiMsgEnglish}`, icon: <BellRing className="h-4 w-4" />, onSelect: reminder.en },
                { label: `${t.acRemindMenu} – ${t.uiMsgUrdu}`, icon: <BellRing className="h-4 w-4" />, onSelect: reminder.ur },
              ] : []),
              ...(invoice.customer_phone ? [{ label: t.acWhatsApp, icon: <MessageCircle className="h-4 w-4" />, onSelect: () => { window.open(whatsappReplyUrl(invoice.customer_phone, waText), "_blank", "noopener"); } }] : []),
              invoice.cancelled
                ? { label: t.acUncancel, icon: <RotateCcw className="h-4 w-4" />, onSelect: () => void setCancelled(false), separatorBefore: true }
                : { label: t.acCancel, icon: <Ban className="h-4 w-4" />, onSelect: () => setConfirmingCancel(true), separatorBefore: true },
              { label: t.del, icon: <Trash2 className="h-4 w-4" />, onSelect: () => setConfirmingDelete(true), danger: true },
            ]} />
          </div>
        )}
      </div>

      {/* Cancelling takes the invoice out of sales, so it asks first (UX audit P1). Restore is in More. */}
      {invoice && (
        <ConfirmDialog open={confirmingCancel} onOpenChange={setConfirmingCancel}
          title={fill(t.acCancelTitle, { n: invoice.number })} body={t.acCancelBody}
          keepLabel={t.acCancelKeep} confirmLabel={t.acCancelYes} onConfirm={() => setCancelled(true)} />
      )}

      {/* D2: the one confirmation dialog. */}
      {invoice && (
        <ConfirmDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}
          title={fill(t.acDeleteInvTitle, { n: invoice.number })} body={t.acDeleteInvBody}
          keepLabel={invoice.cancelled ? t.acDeleteInvKeepCancelled : t.uiKeepIt} confirmLabel={t.acDeleteInvYes} onConfirm={() => remove()} />
      )}

      {invoice && !editing && (
        <Panel>
          <div className="grid gap-6 @2xl:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><bdi dir="ltr" className="font-mono text-sm text-muted-foreground">{invoice.number}</bdi><InvoiceStatus status={statusOf(invoice, paid)} due={dueStateOf(invoice, paid)} /></div>
              <h1 className="mt-1 font-display text-3xl">{invoice.customer_name}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{[invoice.customer_phone && <bdi key="p" dir="ltr">{invoice.customer_phone}</bdi>, invoice.customer_email && <bdi key="e" dir="ltr">{invoice.customer_email}</bdi>, invoice.group_name].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}{x}</span>)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t.acIssue}: {new Date(invoice.issue_date + "T00:00:00").toLocaleDateString(locale, DATE)}{invoice.due_date && <> · {t.acDueShort}: {new Date(invoice.due_date + "T00:00:00").toLocaleDateString(locale, DATE)}</>}</p>
              {invoice.due_date && invoice.due_date < invoice.issue_date && <p className="kh-warn mt-2 text-sm" role="note">{t.acDueBeforeIssue}</p>}
              {invoice.cancelled && <p className="mt-3 rounded-md bg-muted p-3 text-sm">{t.acCancelledNote}</p>}
              {/* Display only: money already received on a cancelled invoice stays visible (no refund rule is applied). */}
              {invoice.cancelled && paid > 0 && <p className="kh-warn mt-2 text-sm" role="note">{fill(t.acCancelledPaid, { amount: money(paid), receipts: payments.length === 1 ? t.acReceiptsOne : fill(t.acReceiptsMany, { n: payments.length }) })}</p>}
              <ul className="mt-4 divide-y divide-border rounded-md border border-border text-sm">
                {invoice.items.map((it, i) => <li key={i} className="flex justify-between gap-3 px-3 py-2"><span className="min-w-0"><bdi dir="auto">{it.description}</bdi> <span className="text-muted-foreground">× {it.qty}</span></span><Money n={it.qty * it.unit_price} /></li>)}
                {invoice.discount > 0 && <li className="flex justify-between gap-3 px-3 py-2 text-muted-foreground"><span>{t.acDiscount}</span><span>-<Money n={invoice.discount} /></span></li>}
              </ul>
              {invoice.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground" dir="auto">{invoice.notes}</p>}
              {invoice.last_reminded_at && <p className="mt-2 text-xs text-muted-foreground">{fill(t.acRemLast, { when: new Date(invoice.last_reminded_at).toLocaleString(locale, DATE_TIME) })}</p>}
              <Button variant="link" className="mt-2 h-auto px-0" onClick={() => setEditing(true)}><Pencil /> {t.acEditDetails}</Button>
            </div>
            <div className="space-y-2 self-start rounded-lg bg-muted/60 p-4 text-sm">
              <div className="flex justify-between gap-4"><span>{t.acTotal}</span><Money n={invoice.total} className="font-semibold" /></div>
              <div className="flex justify-between gap-4"><span>{t.acPaid}</span><Money n={paid} /></div>
              <div className="border-t border-border pt-2"><span className="block text-muted-foreground">{invoice.cancelled ? t.acBalanceCancelled : t.acBalance}</span><Money n={Math.max(0, invoice.total - paid)} className={`text-2xl font-extrabold ${invoice.cancelled ? "text-muted-foreground" : invoice.total - paid > 0 ? "text-destructive" : "text-success"}`} /></div>
              <span className="block h-2 overflow-hidden rounded-full bg-background" aria-hidden="true"><span className="block h-full rounded-full bg-success" style={{ width: `${Math.min(100, Math.round((paid / Math.max(1, invoice.total)) * 100))}%` }} /></span>
            </div>
          </div>
        </Panel>
      )}

      {editing && <>
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="kh-h1">{invoice ? <bdi dir="ltr">{invoice.number}</bdi> : t.acNew}</h1>
          {invoice ? <span className="flex flex-wrap gap-2"><InvoiceStatus status={statusOf(invoice, paid)} due={dueStateOf(invoice, paid)} /></span> : <span className="text-sm text-muted-foreground">{t.acNewNumber}</span>}
        </div>
        {invoice?.cancelled && <p className="mt-3 rounded-md bg-muted p-3 text-sm">{t.acCancelledNote}</p>}
        {invoice?.last_reminded_at && <p className="mt-2 text-xs text-muted-foreground">{fill(t.acRemLast, { when: new Date(invoice.last_reminded_at).toLocaleString(locale, DATE_TIME) })}</p>}
        <div className="mt-5 grid gap-4 @2xl:grid-cols-2">
          <Lbl label={t.acCustomer}><input id="inv-name" dir="auto" className="field" value={name} onChange={(e) => { setName(e.target.value); if (fieldErrs.name) setFieldErrs((x) => ({ ...x, name: undefined })); }} {...errProps("name", "inv-name")} />{errLine("name", "inv-name")}</Lbl>
          <Lbl label={t.acPhone}><input dir="ltr" inputMode="tel" className="field text-start" value={phone} onChange={(e) => setPhone(e.target.value)} /></Lbl>
          <Lbl label={t.acCustEmail}><input id="inv-email" type="email" dir="ltr" className="field text-start" value={email} onChange={(e) => { setEmail(e.target.value); if (fieldErrs.email) setFieldErrs((x) => ({ ...x, email: undefined })); }} {...errProps("email", "inv-email")} />{errLine("email", "inv-email")}</Lbl>
          <Lbl label={t.acGroup}><input dir="auto" list="invoice-groups" className="field" placeholder={t.acGroupPh} value={group} onChange={(e) => setGroup(e.target.value)} /><datalist id="invoice-groups">{groupOptions.map((g) => <option key={g} value={g} />)}</datalist></Lbl>
          <Lbl label={t.acIssue}><input type="date" dir="ltr" className="field text-start" value={issue} onChange={(e) => setIssue(e.target.value)} /></Lbl>
          <Lbl label={t.acDue}><input type="date" dir="ltr" className="field text-start" value={due} onChange={(e) => setDue(e.target.value)} aria-describedby={dueBeforeIssue ? "inv-due-warn" : undefined} />
            {dueBeforeIssue && <FieldWarning id="inv-due-warn">{t.acDueBeforeIssue}</FieldWarning>}</Lbl>
        </div>

        <h3 className="mt-6 font-display text-lg">{t.acItems}</h3>
        <div className="mt-2 space-y-3">
          {items.map((it, idx) => (
            <div key={idx} className="grid gap-2 rounded-md border border-border p-3 @xl:grid-cols-[1fr_5rem_9rem_8rem_auto] @xl:items-end">
              <Lbl label={t.acItemDesc}><input id={`inv-item-${idx}`} dir="auto" className="field" placeholder={t.acItemPh} value={it.description} onChange={(e) => setItem(idx, { description: e.target.value })} {...(idx === 0 ? errProps("items", "inv-items") : {})} />{idx === 0 && errLine("items", "inv-items")}</Lbl>
              <Lbl label={t.acQty}><input type="number" min={0} step="1" dir="ltr" className="field text-start" value={it.qty} onChange={(e) => setItem(idx, { qty: num(e.target.value) })} /></Lbl>
              <Lbl label={t.acPrice}><input type="number" min={0} step="100" dir="ltr" className="field text-start" value={it.unit_price} onChange={(e) => setItem(idx, { unit_price: num(e.target.value) })} /></Lbl>
              <div className="grid gap-1.5 text-sm font-semibold">{t.acLine}<span className="flex h-11 items-center font-normal"><Money n={it.qty * it.unit_price} /></span></div>
              <Button variant="ghost" size="sm" aria-label={t.acRemoveItem} disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== idx))}><X /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setItems([...items, { description: "", qty: 1, unit_price: 0 }])}><Plus /> {t.acAddItem}</Button>
        </div>

        <div className="mt-6 grid gap-4 @2xl:grid-cols-2">
          <Lbl label={t.acNotes}><textarea dir="auto" className="field min-h-24" placeholder={t.acNotesPh} value={notes} onChange={(e) => setNotes(e.target.value)} /></Lbl>
          <div className="space-y-2 self-end rounded-md bg-muted/60 p-4 text-sm">
            <div className="flex justify-between gap-4"><span>{t.acSubtotal}</span><Money n={subtotal} /></div>
            <div className="flex items-center justify-between gap-4"><span>{t.acDiscount}</span><input type="number" min={0} step="100" dir="ltr" aria-label={t.acDiscount} className="field h-9 w-36 py-0 text-end" value={discount} onChange={(e) => setDiscount(num(e.target.value))} /></div>
            <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-bold"><span>{t.acTotal}</span><Money n={total} /></div>
            {invoice && <>
              <div className="flex justify-between gap-4"><span>{t.acPaid}</span><Money n={paid} /></div>
              <div className="flex justify-between gap-4 font-semibold"><span>{invoice.cancelled ? t.acBalanceCancelled : t.acBalance}</span><Money n={Math.max(0, total - paid)} /></div>
            </>}
          </div>
        </div>
      </Panel>
      </>}

      {invoice ? (
        <>
          <PaymentsPanel invoice={invoice} payments={payments} attachments={data.attachments} reload={reload} locale={locale} formOpen={payOpen} setFormOpen={setPayOpen} />
          {/* Secondary sections stay folded until asked for; the heading row already shows the count and the total. */}
          <Collapsible title={t.acAgOnInvoice} storageKey="invoice-costs" summary={fill(t.acCostsSummaryN, { n: costs.length, amount: money(invoice.total - agencyTotal) })}>
            <p className="text-sm text-muted-foreground">{t.agOnInvoiceHelp}</p>
            {!costs.length ? <p className="mt-2 text-sm text-muted-foreground">{t.agOnInvoiceNone}</p> : (
              <ul className="mt-2 divide-y divide-border text-sm">
                {costs.map((c) => (
                  <li key={c.key} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="min-w-0"><strong>{c.agency || "—"}</strong>{c.description && <span className="text-muted-foreground"> · <bdi dir="auto">{c.description}</bdi></span>}</span>
                    <span className="flex items-center gap-2 text-muted-foreground">{new Date(c.date + "T00:00:00").toLocaleDateString(locale, DATE)} · <Money n={c.amount} className="font-semibold text-foreground" />{c.status && <BillStatusBadge status={c.status} />}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-sm font-semibold"><span>{t.acAgLeft}</span><Money n={invoice.total - agencyTotal} /></div>
          </Collapsible>
          <Collapsible title={t.acDocs} storageKey="invoice-docs" summary={fill(t.acDocsSummaryN, { n: attachmentsFor(data.attachments, { invoice_id: invoice.id }).length })}>
            <p className="text-sm text-muted-foreground">{t.acDocsHelp}</p>
            <Attachments owner={{ invoice_id: invoice.id }} all={data.attachments} reload={reload} />
          </Collapsible>
          {/* Phone: the main action stays in reach above the bottom bar. */}
          {canPay && isPhone && !editing && !payOpen && (
            <div className="kh-phone-action"><Button variant="navy" className="w-full" onClick={openPayForm}><Plus /> {t.acPayAdd}</Button></div>
          )}
        </>
      ) : <p className="text-sm text-muted-foreground">{t.acSaveFirst}</p>}

      {editing && (
        <div className="kh-stickybar sticky bottom-20 z-10 @2xl:bottom-4 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
          <span className="me-auto text-sm text-muted-foreground">{dirty ? t.unsaved : t.allSaved}</span>
          {invoice && <Button variant="ghost" disabled={busy} onClick={() => {
            setName(invoice.customer_name); setPhone(invoice.customer_phone); setEmail(invoice.customer_email); setGroup(invoice.group_name);
            setIssue(invoice.issue_date); setDue(invoice.due_date ?? ""); setItems(invoice.items); setDiscount(invoice.discount); setNotes(invoice.notes); setEditing(false);
          }}>{t.acStopEditing}</Button>}
          <Button variant="gold" disabled={!dirty || busy} onClick={() => void save()}>{busy ? t.acSaving : t.acSave}</Button>
        </div>
      )}
    </div>
  );
}

function PaymentsPanel({ invoice, payments, attachments, reload, locale, formOpen, setFormOpen }: { invoice: Invoice; payments: InvoicePayment[]; attachments: Attachment[]; reload: () => Promise<void>; locale: string; formOpen: boolean; setFormOpen: (v: boolean) => void }) {
  const { t } = useAdminI18n();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<PaymentFieldErrors>({});
  const [serverMsg, setServerMsg] = useState("");
  // A ref, not just state: two clicks in the same instant must not send two payments (audit P0-2).
  const saving = useRef(false);
  // One id per payment being entered. A retry of the same payment (after a double click, or a timeout where the
  // first attempt actually got saved) sends the same id, and the database returns the payment already saved
  // instead of saving it twice. The database only treats it as a retry if every detail matches.
  // A new id is made whenever a new payment starts: the form is opened, the invoice changes, or a payment is saved.
  const requestId = useRef(newRequestId());
  useEffect(() => { if (formOpen) requestId.current = newRequestId(); }, [formOpen, invoice.id]);
  const balanceLeft = Math.max(0, Math.round((invoice.total - payments.reduce((x, p) => x + p.amount, 0)) * 100) / 100);

  async function add() {
    if (saving.current) return;
    const check = checkInvoicePayment({ amountText: amount, date, balance: balanceLeft, cancelled: invoice.cancelled });
    setErrors(check.errors); setServerMsg("");
    if (!check.ok) { (check.errors.amount ? document.getElementById("pay-amount") : document.getElementById("pay-date"))?.focus(); return; }
    saving.current = true; setBusy(true);
    const { error, usedFallback } = await recordInvoicePayment(getSupabase() as unknown as PaymentClient, {
      invoiceId: invoice.id, amount: check.amount, paidOn: date, method, reference: ref.trim(), requestId: requestId.current,
    });
    saving.current = false; setBusy(false);
    if (error) {
      if (isRequestReused(error)) {
        // An earlier attempt from this form was saved with different details. Start a new id so that, if this
        // really is another payment, pressing the button again records it.
        requestId.current = newRequestId();
        setServerMsg(t.acPayEarlierSaved);
      } else if (isUnknownOutcome(error)) {
        // The answer was lost: the payment may or may not have been saved. Never claim it wasn't.
        // The id is kept, so with the database function a retry of the same payment can't save it twice.
        setServerMsg(usedFallback ? t.acPayUnknown : t.acPayUnknownSafe);
      } else {
        // The database refused it and saved nothing (it sees payments saved by someone else a moment ago).
        const field = fieldForServerError(error.message);
        if (field === "amount") { setErrors({ amount: "too_much" }); setServerMsg(error.message); document.getElementById("pay-amount")?.focus(); }
        else if (field === "invoice") setErrors({ invoice: "cancelled" });
        else setServerMsg(fill(t.acPayNotSaved, { msg: error.message }));
      }
      await reload();
      return;
    }
    requestId.current = newRequestId();
    setAmount(""); setRef(""); setErrors({}); setFormOpen(false);
    await reload();
    toast.success(t.acPayAdded);
  }
  async function remove(id: string) {
    // Delete the payment first; its proof files only go once that has worked (audit P1-2).
    const { error } = await getSupabase().from("invoice_payments").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    await removeStoredFiles(attachmentsFor(attachments, { invoice_payment_id: id }));
    await reload();
    toast.success(t.tiPayDeleted);
  }
  const amountError = errors.amount === "bad" ? t.acPayBadAmount
    : errors.amount === "too_much" ? (serverMsg || fill(t.acPayTooMuch, { amount: money(balanceLeft) })) : "";

  const received = payments.reduce((x, p) => x + p.amount, 0);
  return (
    <>
    {formOpen && (
      <Panel>
        <h2 className="kh-h2 text-[22px]">{t.acPayAdd}</h2>
        <div id="pay-form" className="mt-3 rounded-md border border-dashed border-border p-3">
          <div className="grid gap-3 @xl:grid-cols-2 @xl:items-start @4xl:grid-cols-[minmax(10.5rem,1fr)_minmax(10.5rem,1fr)_minmax(10rem,1fr)_minmax(12rem,1.6fr)]">
            <Lbl label={t.acPayDate}><input id="pay-date" type="date" dir="ltr" required className="field text-start" value={date} onChange={(e) => setDate(e.target.value)}
              aria-invalid={errors.date ? true : undefined} aria-describedby={errors.date ? "pay-date-err" : undefined} />
              {errors.date && <span id="pay-date-err" className="text-xs font-semibold text-destructive">{t.acPayNeedDate}</span>}</Lbl>
            <Lbl label={t.acPayAmount}><input id="pay-amount" type="text" inputMode="decimal" dir="ltr" className="field text-start" value={amount}
              onChange={(e) => { setAmount(e.target.value); if (errors.amount) setErrors((x) => ({ ...x, amount: undefined })); }}
              aria-invalid={amountError ? true : undefined} aria-describedby={amountError ? "pay-amount-hint pay-amount-err" : "pay-amount-hint"} />
              <span id="pay-amount-hint" className="text-xs font-normal text-muted-foreground">{fill(t.acPayUpTo, { amount: money(balanceLeft) })}</span>
              {amountError && <span id="pay-amount-err" className="text-xs font-semibold text-destructive">{amountError}</span>}</Lbl>
            <Lbl label={t.acPayMethod}><select className="field" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m} value={m}>{methodLabel(t, m)}</option>)}</select></Lbl>
            <Lbl label={t.acPayRef}><input dir="auto" className="field" placeholder={t.acPayRefPh} value={ref} onChange={(e) => setRef(e.target.value)} /></Lbl>
          </div>
          {(errors.invoice || serverMsg && !errors.amount) && (
            <p role="alert" className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{errors.invoice ? t.acPayCancelled : serverMsg}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {balanceLeft > 0 ? <Button variant="link" size="sm" className="h-auto whitespace-normal px-0 text-start" onClick={() => { setAmount(String(balanceLeft)); setErrors((x) => ({ ...x, amount: undefined })); }}>{fill(t.acPayFull, { amount: money(balanceLeft) })}</Button> : <span />}
            <span className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => { setFormOpen(false); setErrors({}); setServerMsg(""); }}>{t.close}</Button>
              <Button variant="navy" disabled={busy || invoice.cancelled} aria-busy={busy || undefined} onClick={() => void add()}><Plus /> {busy ? t.acSaving : t.acPayAdd}</Button>
            </span>
          </div>
        </div>
      </Panel>
    )}
    {/* Payment history: folded until asked for (the heading shows how many and how much). Record payment is the one
        button at the top of the invoice. */}
    <Collapsible title={t.acPayments} storageKey="invoice-payments" summary={payments.length ? fill(t.acPaySummaryN, { n: payments.length, amount: money(received) }) : t.acPayNone}>
      {!!payments.length && <p className="text-sm text-muted-foreground">{t.acReceiptHelp}</p>}
      {!payments.length ? <p className="text-sm text-muted-foreground">{t.acPayNone}</p> : (
        <ul className="mt-2 divide-y divide-border text-sm">
          {[...payments].sort((a, b) => (a.paid_on + a.created_at).localeCompare(b.paid_on + b.created_at)).map((p) => (
            <PaymentItem key={p.id} invoice={invoice} payment={p} payments={payments} attachments={attachments} reload={reload} onDelete={() => void remove(p.id)} />
          ))}
        </ul>
      )}
    </Collapsible>
    </>
  );
}

function toReceiptData(invoice: Invoice, p: InvoicePayment, payments: InvoicePayment[]): ReceiptData {
  return {
    receipt_number: p.receipt_number, paid_on: p.paid_on, amount: p.amount, method: p.method, reference: p.reference,
    customer_name: invoice.customer_name, customer_phone: invoice.customer_phone, invoice_number: invoice.number,
    group_name: invoice.group_name, invoice_total: invoice.total, paid_to_date: paidToDate(p, payments),
  };
}

/** One payment: amount and details, with everything you can do with its receipt in one menu. */
function PaymentItem({ invoice, payment: p, payments, attachments, reload, onDelete }: { invoice: Invoice; payment: InvoicePayment; payments: InvoicePayment[]; attachments: Attachment[]; reload: () => Promise<void>; onDelete: () => void }) {
  const { t, lang } = useAdminI18n();
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const [emailing, setEmailing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [to, setTo] = useState(invoice.customer_email);
  const [busy, setBusy] = useState(false);
  const r = toReceiptData(invoice, p, payments);
  const b = voucherBusiness();
  const wa = (l: "en" | "ur") => () => { window.open(whatsappReplyUrl(invoice.customer_phone, receiptMessage(r, b, l)), "_blank", "noopener"); };
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <span className="min-w-0">
          <Money n={p.amount} className="text-base font-bold" />
          <span className="block">{new Date(p.paid_on + "T00:00:00").toLocaleDateString(locale, DATE)} · {methodLabel(t, p.method)}{p.reference && <span className="text-muted-foreground"> · <bdi dir="auto">{p.reference}</bdi></span>}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{t.acReceipt} <bdi dir="ltr" className="font-mono">{p.receipt_number}</bdi><ProofBadge count={attachmentsFor(attachments, { invoice_payment_id: p.id }).length} /></span>
        </span>
        <MoreMenu label={t.acShareReceipt} actions={[
          { label: t.acPrintReceipt, icon: <Receipt className="h-4 w-4" />, onSelect: () => { if (!openPrintWindow(buildReceiptHtml(r, b, { forPrint: true }))) toast.error(t.acPopups); } },
          ...(invoice.customer_phone ? [
            { label: `${t.acReceiptWa} – ${t.uiMsgEnglish}`, icon: <MessageCircle className="h-4 w-4" />, onSelect: wa("en") },
            { label: `${t.acReceiptWa} – ${t.uiMsgUrdu}`, icon: <MessageCircle className="h-4 w-4" />, onSelect: wa("ur") },
          ] : []),
          { label: t.acReceiptEmail, icon: <Mail className="h-4 w-4" />, onSelect: () => setEmailing(true) },
          { label: t.acDeletePayment, icon: <Trash2 className="h-4 w-4" />, onSelect: () => setDeleting(true), danger: true, separatorBefore: true },
        ]} />
      </div>
      <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={t.acDeletePayTitle}
        body={fill(t.acDeletePayConfirm, { amount: money(p.amount), n: p.receipt_number })}
        confirmLabel={t.acDeletePayment} onConfirm={() => { onDelete(); }} />
      {emailing && (
        <span className="mt-2 flex flex-wrap items-center gap-2">
          <input type="email" dir="ltr" aria-label={t.acEmailTo} placeholder={t.acEmailTo} className="field h-10 w-64 py-0 text-start" value={to} onChange={(e) => setTo(e.target.value)} />
          <Button variant="navy" size="sm" className="h-10" disabled={busy} onClick={async () => {
            if (!EMAIL_RE.test(to.trim())) { toast.error(t.acEmailBad); return; }
            setBusy(true);
            const ok = await sendEmail({ to: to.trim(), subject: receiptSubject(r, b), html: buildReceiptHtml(r, b), text: receiptMessage(r, b, "en"), filename: `${r.receipt_number}.html` }, t);
            setBusy(false);
            if (ok) setEmailing(false);
          }}><Mail /> {busy ? t.acSending : t.acSend}</Button>
          <Button variant="ghost" size="sm" className="h-10" aria-label={t.close} onClick={() => setEmailing(false)}><X /></Button>
        </span>
      )}
      <Attachments owner={{ invoice_payment_id: p.id }} all={attachments} reload={reload} compact />
    </li>
  );
}

export function EmailVoucher({ payment, invoiceNumber, onSent }: { payment: AgencyPayment; invoiceNumber: string | null; onSent: () => Promise<void> }) {
  const { t } = useAdminI18n();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(payment.agency_email);
  const [busy, setBusy] = useState(false);
  if (!open) return <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setOpen(true)}><Mail /> {payment.emailed_at ? t.acEmailAgain : t.acEmailVoucher}</Button>;
  const v = toVoucherData(payment, invoiceNumber, to);
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-md border border-dashed border-border p-2">
      <Lbl label={t.acEmailTo} className="min-w-56 flex-1"><input type="email" dir="ltr" className="field h-9 py-0 text-start" value={to} onChange={(e) => setTo(e.target.value)} /></Lbl>
      <Button variant="navy" size="sm" className="h-9" disabled={busy} onClick={async () => {
        if (!EMAIL_RE.test(to.trim())) { toast.error(t.acEmailBad); return; }
        setBusy(true);
        const ok = await sendVoucher(payment.id, to.trim(), t);
        setBusy(false);
        if (ok) { setOpen(false); await onSent(); }
      }}><Mail /> {busy ? t.acSending : t.acSend}</Button>
      <Button asChild variant="ghost" size="sm" className="h-9"><a href={`mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(voucherSubject(v, voucherBusiness()))}&body=${encodeURIComponent(buildVoucherText(v, voucherBusiness()))}`}>{t.acEmailOpenApp}</a></Button>
      <Button variant="ghost" size="sm" className="h-9" aria-label={t.close} onClick={() => setOpen(false)}><X /></Button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Payment vouchers                                                    */
/* ------------------------------------------------------------------ */
export const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;

export function voucherBusiness(): VoucherBusiness {
  return {
    name: "Karwan-e-Hasnat Travel & Tours", nameUr: business.nameUr, address: business.office.en, phone: business.phone,
    whatsapp: business.whatsapp.join(", "), email: business.email, licence: business.licence, ntn: business.ntn,
    chiefExecutive: business.chiefExecutive.en, logoUrl: `${business.siteUrl}/apple-touch-icon.png`,
  };
}

function toVoucherData(a: AgencyPayment, invoiceNumber: string | null, email?: string): VoucherData {
  return {
    voucher_number: a.voucher_number, paid_on: a.paid_on, created_at: a.created_at, amount: a.amount, method: a.method,
    reference: a.reference, paid_from: a.paid_from, description: a.description, agency: a.agency, agency_contact: a.agency_contact,
    agency_phone: a.agency_phone, agency_email: email ?? a.agency_email, agency_address: a.agency_address, invoice_number: invoiceNumber,
  };
}

export function printVoucher(a: AgencyPayment, invoiceNumber: string | null) {
  const html = buildVoucherHtml(toVoucherData(a, invoiceNumber), voucherBusiness(), { forPrint: true });
  const w = window.open("", "_blank");
  if (!w) { toast.error("Please allow pop-ups to print the voucher."); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

/**
 * Real email sending from the admin (receipts, statements, vouchers through the send-email and send-voucher functions).
 * OFF at launch, by the owner's decision of 16 Nov: nothing is sent, the person is told so and can print, save a PDF
 * or use "Open in my email app". Set to true only when the owner approves email (I13).
 */
export const EMAIL_SENDING_ENABLED = false;

export async function sendEmail(msg: { to: string; subject: string; html: string; text: string; filename?: string }, t: AdminDict): Promise<boolean> {
  if (!EMAIL_SENDING_ENABLED) { toast.error(t.acEmailOff, { duration: 8000 }); return false; }
  const { error } = await getSupabase().functions.invoke("send-email", { body: { ...msg, fromName: "Karwan-e-Hasnat Travel & Tours", replyTo: business.email } });
  if (!error) { toast.success(fill(t.acEmailSent, { to: msg.to })); return true; }
  await showEmailError(error, t);
  return false;
}

export async function sendVoucher(id: string, to: string, t: AdminDict): Promise<boolean> {
  if (!EMAIL_SENDING_ENABLED) { toast.error(t.acEmailOff, { duration: 8000 }); return false; }
  const { error } = await getSupabase().functions.invoke("send-voucher", { body: { id, to, business: voucherBusiness() } });
  if (!error) { toast.success(fill(t.acEmailSent, { to })); return true; }
  await showEmailError(error, t);
  return false;
}

async function showEmailError(error: Error, t: AdminDict) {
  let code = "";
  let detail = error.message;
  if (error instanceof FunctionsHttpError) {
    const b = (await error.context.json().catch(() => ({}))) as { error?: string; detail?: string };
    code = b.error ?? ""; detail = b.detail ?? code ?? detail;
  }
  if (code === "not_configured" || error instanceof FunctionsRelayError || error instanceof FunctionsFetchError) toast.error(t.acEmailNotSetup, { duration: 8000 });
  else if (code === "bad_email") toast.error(t.acEmailBad);
  else toast.error(fill(t.acEmailFailed, { msg: detail }), { duration: 8000 });
  return false;
}

/* ------------------------------------------------------------------ */
/* Printable invoice (opens a new window; "Save as PDF" in the print   */
/* dialog gives a PDF)                                                 */
/* ------------------------------------------------------------------ */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const fmtDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/**
 * Signature line on the printed invoice ("Safdar Abbasi, Chief Executive", as drawn on the Printed invoice board).
 * PENDING the owner's confirmation (17 Nov): set to false to print the invoice without it. Nothing else depends on it.
 */
export const PRINT_INVOICE_SIGNATURE = true;

function printInvoice(inv: Invoice, payments: InvoicePayment[], pay: PaymentDetails) {
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const subtotal = sumItems(inv.items);
  const logoUrl = new URL(logo, window.location.origin).href;
  const rows = inv.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="n">${i.qty}</td><td class="n">${money(i.unit_price)}</td><td class="n">${money(i.qty * i.unit_price)}</td></tr>`).join("");
  const payRows = payments.length
    ? `<h3>Payments received</h3><table class="pay"><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th class="n">Amount</th></tr></thead><tbody>${[...payments].sort((a, b) => a.paid_on.localeCompare(b.paid_on)).map((p) => `<tr><td>${fmtDate(p.paid_on)}</td><td>${esc(p.method === "jazzcash" ? "JazzCash" : p.method === "easypaisa" ? "Easypaisa" : p.method[0]!.toUpperCase() + p.method.slice(1))}</td><td>${esc(p.reference)}</td><td class="n">${money(p.amount)}</td></tr>`).join("")}</tbody></table>`
    : "";
  const payLines = [
    pay.bankName && `Bank: ${esc(pay.bankName)}`, pay.accountTitle && `Account title: ${esc(pay.accountTitle)}`,
    pay.accountNumber && `Account no.: ${esc(pay.accountNumber)}`, pay.iban && `IBAN: ${esc(pay.iban)}`,
    pay.jazzCash && `JazzCash: ${esc(pay.jazzCash)}`, pay.easypaisa && `Easypaisa: ${esc(pay.easypaisa)}`,
  ].filter(Boolean) as string[];
  const howToPay = inv.cancelled ? "" : `<div class="howto"><h3>How to pay</h3>${payLines.length
    ? `<div>${payLines.join("<br>")}</div><div class="muted" style="margin-top:6px">Please send the payment slip on WhatsApp ${esc(business.whatsapp[0] ?? "")}.</div>`
    : `<div>Message us on WhatsApp ${esc(business.whatsapp[0] ?? "")} for payment details.</div>`}</div>`;
  const status = inv.cancelled ? "CANCELLED" : inv.total > 0 && paid >= inv.total ? "PAID" : paid > 0 ? "PARTLY PAID" : "UNPAID";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${esc(inv.number)} - ${esc(inv.customer_name)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700;800&family=Marcellus&display=swap">
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { font-family: Manrope, "Segoe UI", Arial, sans-serif; color: #14243F; margin: 0; font-size: 13px; line-height: 1.5; }
  .head { display: flex; justify-content: space-between; gap: 24px; border-bottom: 3px solid #0E2240; padding-bottom: 14px; }
  .brand { display: flex; gap: 14px; align-items: center; }
  .brand img { width: 76px; height: 76px; object-fit: contain; }
  .brand h1 { margin: 0; font-size: 20px; color: #0E2240; }
  .brand .ur { font-size: 15px; margin: 2px 0; direction: rtl; }
  .muted { color: #4A5568; font-size: 12px; }
  .title { text-align: right; }
  .title h2 { margin: 0; font-size: 26px; letter-spacing: 2px; color: #0E2240; }
  .badge { display: inline-block; margin-top: 6px; padding: 2px 10px; border: 1.5px solid currentColor; border-radius: 999px; font-weight: 700; font-size: 11px; letter-spacing: 1px; }
  .badge.PAID { color: #1D6B42; } .badge.UNPAID { color: #b42318; } .badge.PARTLY { color: #8A5A12; } .badge.CANCELLED { color: #4A5568; }
  .meta { display: flex; justify-content: space-between; gap: 24px; margin: 18px 0; }
  .meta h4 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #4A5568; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; background: #0E2240; color: #fff; padding: 8px 10px; font-size: 12px; }
  td { padding: 8px 10px; border-bottom: 1px solid #E4DCCB; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; }
  .totals { margin-left: auto; margin-top: 12px; width: 300px; }
  .totals div { display: flex; justify-content: space-between; padding: 4px 10px; }
  .totals div span:last-child { white-space: nowrap; padding-left: 12px; }
  .totals .grand { border-top: 2px solid #0E2240; font-weight: 700; font-size: 15px; margin-top: 4px; padding-top: 8px; }
  .totals .due { background: #FBF0D9; font-weight: 700; }
  h3 { margin: 22px 0 6px; font-size: 14px; color: #0E2240; }
  table.pay th { background: #EFE9DC; color: #0E2240; }
  .howto { margin-top: 18px; padding: 10px 12px; border: 1px solid #E4DCCB; border-radius: 6px; break-inside: avoid; }
  .howto h3 { margin: 0 0 4px; }
  .sign { margin-top: 36px; width: 260px; border-top: 1px solid #14243F; padding-top: 6px; font-size: 12px; break-inside: avoid; }
  .notes { margin-top: 18px; padding: 10px 12px; background: #F6F2E9; border-radius: 6px; white-space: pre-wrap; }
  .foot { margin-top: 28px; border-top: 1px solid #E4DCCB; padding-top: 10px; font-size: 11px; color: #4A5568; text-align: center; }
  .cancelled { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 90px; color: rgba(180,35,24,.12); transform: rotate(-20deg); font-weight: 800; }

  h1, h2, .title h2, .brand h1 { font-family: Marcellus, Georgia, "Times New Roman", serif; font-weight: 400; }
</style></head><body>
${inv.cancelled ? '<div class="cancelled">CANCELLED</div>' : ""}
<div class="head">
  <div class="brand"><img src="${esc(logoUrl)}" alt=""><div>
    <h1>Karwan-e-Hasnat Travel &amp; Tours</h1>
    <div class="ur">${esc(business.nameUr)}</div>
    <div class="muted">${esc(business.office.en)}</div>
    <div class="muted">Phone ${esc(business.phone)} · WhatsApp ${esc(business.whatsapp.join(", "))} · ${esc(business.email)}</div>
    <div class="muted">Govt. Licence ${esc(business.licence)}${business.ntn ? ` · NTN ${esc(business.ntn)}` : ""}</div>
  </div></div>
  <div class="title"><h2>INVOICE</h2><div><strong>${esc(inv.number)}</strong></div><span class="badge ${status.split(" ")[0]}">${status}</span></div>
</div>
<div class="meta">
  <div><h4>Bill to</h4><strong>${esc(inv.customer_name)}</strong>${inv.customer_phone ? `<div>${esc(inv.customer_phone)}</div>` : ""}${inv.customer_email ? `<div>${esc(inv.customer_email)}</div>` : ""}</div>
  <div style="text-align:right"><h4>Invoice date</h4>${fmtDate(inv.issue_date)}${inv.due_date ? `<h4 style="margin-top:8px">Pay by</h4>${fmtDate(inv.due_date)}` : ""}${inv.group_name.trim() ? `<h4 style="margin-top:8px">Departure group</h4>${esc(inv.group_name)}` : ""}</div>
</div>
<table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<div class="totals">
  <div><span>Subtotal</span><span>${money(subtotal)}</span></div>
  ${inv.discount ? `<div><span>Discount</span><span>- ${money(inv.discount)}</span></div>` : ""}
  <div class="grand"><span>Total</span><span>${money(inv.total)}</span></div>
  <div><span>Paid</span><span>${money(paid)}</span></div>
  <div class="due"><span>${inv.cancelled ? "Remaining balance – not payable (invoice cancelled)" : "Balance due"}</span><span>${money(Math.max(0, inv.total - paid))}</span></div>
</div>
${payRows}
${inv.notes ? `<div class="notes">${esc(inv.notes)}</div>` : ""}
${howToPay}
${PRINT_INVOICE_SIGNATURE ? `<div class="sign">${esc(business.chiefExecutive.en)}, Chief Executive<br><span class="muted">for Karwan-e-Hasnat Travel &amp; Tours</span></div>` : ""}
<div class="foot">Please pay only into accounts in the name of Karwan-e-Hasnat Travel &amp; Tours. To confirm payment details, call ${esc(business.phone)}.<br>JazakAllah khair for choosing Karwan-e-Hasnat.</div>
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 300); });</script>
</body></html>`;
  const w = window.open("", "_blank");
  if (!w) { toast.error("Please allow pop-ups to print the invoice."); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
