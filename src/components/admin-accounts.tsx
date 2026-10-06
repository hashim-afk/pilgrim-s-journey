import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlarmClock, ArrowLeft, Ban, Banknote, BellRing, Building2, FileText, HandCoins, Mail, MessageCircle, Plus, Printer, Receipt, RotateCcw, Save, ScrollText, Trash2, TrendingUp, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { business } from "@/lib/site-data";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { whatsappReplyUrl } from "@/lib/reply-templates";
import { buildVoucherHtml, buildVoucherText, voucherSubject, type VoucherBusiness, type VoucherData } from "@/lib/voucher";
import { buildReceiptHtml, buildStatementHtml, openPrintWindow, receiptMessage, receiptSubject, reminderMessage, statementSubject, type PaymentDetails, type ReceiptData, type StatementData } from "@/lib/documents";
import { Attachments, ProofBadge, attachmentsFor, removeStoredFiles, type Attachment } from "@/components/admin-attachments";
import logo from "@/assets/logo.png";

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
};
export type Accounts = { invoices: Invoice[]; payments: InvoicePayment[]; agency: AgencyPayment[]; attachments: Attachment[] };
/** Extra context from the website content: payment details for reminders and departure group names. */
export type AccountsCtx = { payment: PaymentDetails; groups: string[] };
export type InvoicePrefill = { enquiry_id: string | null; customer_name: string; customer_phone: string; description: string; qty: number; unit_price?: number };

const METHODS = ["cash", "bank", "jazzcash", "easypaisa", "cheque", "other"] as const;
type Method = (typeof METHODS)[number];
type PayStatus = "unpaid" | "partly" | "paid" | "cancelled";

const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time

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

export function useAccounts() {
  const [data, setData] = useState<Accounts | null>(null);
  const reload = useCallback(async () => {
    const sb = getSupabase();
    const [inv, pay, ag, att] = await Promise.all([
      sb.from("invoices").select("*").order("created_at", { ascending: false }).limit(2000),
      sb.from("invoice_payments").select("*").order("paid_on", { ascending: false }).limit(5000),
      sb.from("agency_payments").select("*").order("paid_on", { ascending: false }).limit(5000),
      sb.from("attachments").select("*").order("created_at", { ascending: true }).limit(10000),
    ]);
    const err = inv.error ?? pay.error ?? ag.error ?? att.error;
    if (err) { toast.error(err.message); setData({ invoices: [], payments: [], agency: [], attachments: [] }); return; }
    setData({
      invoices: (inv.data ?? []).map(normaliseInvoice),
      payments: (pay.data ?? []).map((p) => ({ ...p, amount: num(p.amount) }) as InvoicePayment),
      agency: (ag.data ?? []).map((p) => ({ ...p, amount: num(p.amount) }) as AgencyPayment),
      attachments: (att.data ?? []) as Attachment[],
    });
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { data, reload };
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
function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-lg border border-border bg-card p-5 shadow-sm ${className}`}>{children}</div>;
}
function Lbl({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`grid gap-1.5 text-sm font-semibold ${className}`}>{label}{children}</label>;
}
function Money({ n, className = "" }: { n: number; className?: string }) {
  return <bdi dir="ltr" className={`whitespace-nowrap ${className}`}>{money(n)}</bdi>;
}
function methodLabel(t: AdminDict, m: string) {
  const map: Record<string, string> = { cash: t.acM_cash, bank: t.acM_bank, jazzcash: t.acM_jazzcash, easypaisa: t.acM_easypaisa, cheque: t.acM_cheque, other: t.acM_other };
  return map[m] ?? m;
}
function StatusBadge({ status }: { status: PayStatus }) {
  const { t } = useAdminI18n();
  const map: Record<PayStatus, [string, string]> = {
    unpaid: [t.acSt_unpaid, "bg-destructive/10 text-destructive border-destructive/30"],
    partly: [t.acSt_partly, "bg-accent/15 text-primary border-accent/50"],
    paid: [t.acSt_paid, "bg-success/12 text-success border-success/30"],
    cancelled: [t.acSt_cancelled, "bg-muted text-muted-foreground border-border"],
  };
  const [label, cls] = map[status];
  return <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${cls}`}>{label}</span>;
}
function ArmedDelete({ onConfirm, label }: { onConfirm: () => void; label: string }) {
  const { t } = useAdminI18n();
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const tm = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(tm); }, [armed]);
  return armed
    ? <Button variant="destructive" size="sm" onClick={onConfirm}>{t.confirmDelete}</Button>
    : <Button variant="ghost" size="sm" onClick={() => setArmed(true)} aria-label={label}><Trash2 /> {label}</Button>;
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
  const agencyMonth = (data?.agency ?? []).filter((p) => p.paid_on.startsWith(ym)).reduce((s, p) => s + p.amount, 0);
  const agencyYear = (data?.agency ?? []).filter((p) => p.paid_on.startsWith(y)).reduce((s, p) => s + p.amount, 0);

  const card = (icon: ReactNode, label: string, value: number, onClick?: () => void, hint?: string) => (
    <button type="button" onClick={onClick} disabled={!onClick} title={hint} className={`flex flex-col items-start gap-2 rounded-lg border border-border bg-card p-4 text-start shadow-sm transition-[border-color,box-shadow] duration-200 enabled:cursor-pointer enabled:hover:border-accent enabled:hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary sm:flex-row sm:gap-3 md:p-5 ${hint ? "col-span-2 lg:col-span-1" : ""}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent/15 text-primary" aria-hidden="true">{icon}</span>
      <span className="min-w-0"><span className="block text-sm text-muted-foreground">{label}</span><span className={`mt-0.5 block text-lg font-bold tabular-nums sm:text-xl ${value < 0 ? "text-destructive" : ""}`}>{data ? <Money n={value} /> : "…"}</span>{hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}</span>
    </button>
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-display text-xl">{t.ovMoney}</h3><p className="text-xs text-muted-foreground">{t.ovMoneyNote}</p></div>
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-3">
        {card(<FileText className="h-5 w-5" />, t.ovSalesMonth, salesMonth, () => onOpen("invoices"))}
        {card(<TrendingUp className="h-5 w-5" />, t.ovSalesYear, salesYear, () => onOpen("invoices"))}
        {card(<Banknote className="h-5 w-5" />, t.ovReceivedMonth, receivedMonth, () => onOpen("invoices"))}
        {card(<Wallet className="h-5 w-5" />, t.ovOutstanding, outstanding, () => onOpen("invoices"))}
        {card(<Building2 className="h-5 w-5" />, t.ovAgencyMonth, agencyMonth, () => onOpen("agency"))}
        {card(<HandCoins className="h-5 w-5" />, t.ovProfitYear, salesYear - agencyYear, () => onOpen("reports"), t.ovProfitHint)}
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
    <div className="rounded-lg border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-display text-xl"><BellRing className="h-5 w-5 text-accent" /> {t.acRemTitle}</h3>
        <Button variant="link" size="sm" onClick={onOpen}>{t.acRemViewAll}</Button>
      </div>
      {!rows.length ? <p className="mt-2 text-sm text-muted-foreground">{t.acRemNone}</p> : (
        <ul className="mt-2 divide-y divide-border text-sm">
          {rows.slice(0, 8).map(({ i, paid, due }) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="min-w-0">
                <span className="block font-semibold">{i.customer_name} <bdi dir="ltr" className="font-mono text-xs font-normal text-muted-foreground">{i.number}</bdi></span>
                <span className={`block text-xs ${due === "overdue" ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
                  {fill(due === "overdue" ? t.acRemOverdue : t.acRemDue, { date: new Date(i.due_date + "T00:00:00").toLocaleDateString(locale) })} · {t.acBalance}: <Money n={i.total - paid} />
                  {i.last_reminded_at && <> · {fill(t.acRemLast, { when: new Date(i.last_reminded_at).toLocaleDateString(locale) })}</>}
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

function RemindButton({ invoice, paid, ctx, reload }: { invoice: Invoice; paid: number; ctx: AccountsCtx; reload: () => Promise<void> }) {
  const { t, lang } = useAdminI18n();
  const [msgLang, setMsgLang] = useState<"en" | "ur">(lang);
  if (!invoice.customer_phone) return <span className="text-xs text-muted-foreground">{t.acRemNoPhone}</span>;
  const text = reminderMessage({ customer_name: invoice.customer_name, invoice_number: invoice.number, total: invoice.total, paid, due_date: invoice.due_date }, ctx.payment, voucherBusiness(), msgLang);
  return (
    <span className="flex items-center gap-1">
      <select aria-label={t.replyLanguage} className="field h-9 w-auto py-0 text-xs" value={msgLang} onChange={(e) => setMsgLang(e.target.value as "en" | "ur")}>
        <option value="en">EN</option><option value="ur">اردو</option>
      </select>
      <Button asChild variant="whatsapp" size="sm"><a href={whatsappReplyUrl(invoice.customer_phone, text)} target="_blank" rel="noreferrer"
        onClick={() => { void getSupabase().from("invoices").update({ last_reminded_at: new Date().toISOString() }).eq("id", invoice.id).then(() => reload()); }}>
        <MessageCircle /> {t.acRemSend}</a></Button>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Invoices tab                                                        */
/* ------------------------------------------------------------------ */
export function InvoicesTab({ data, reload, prefill, clearPrefill, ctx, newSignal = 0 }: { data: Accounts | null; reload: () => Promise<void>; prefill: InvoicePrefill | null; clearPrefill: () => void; ctx: AccountsCtx; newSignal?: number }) {
  const { t, lang } = useAdminI18n();
  const [open, setOpen] = useState<string | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PayStatus | "all" | "owing" | "overdue" | "soon">("all");

  useEffect(() => { if (prefill) setOpen("new"); }, [prefill]);
  useEffect(() => { if (newSignal) setOpen("new"); }, [newSignal]);

  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;

  if (open) {
    const inv = open === "new" ? null : data.invoices.find((i) => i.id === open) ?? null;
    return (
      <InvoiceEditor
        key={open}
        invoice={inv}
        prefill={open === "new" ? prefill : null}
        data={data}
        ctx={ctx}
        reload={reload}
        onSaved={(id) => { clearPrefill(); setOpen(id); }}
        onClose={() => { clearPrefill(); setOpen(null); }}
      />
    );
  }

  const q = query.trim().toLowerCase();
  const rows = data.invoices
    .map((i) => { const paid = paidFor(i.id, data.payments); return { i, paid, status: statusOf(i, paid), due: dueStateOf(i, paid) }; })
    .filter(({ i }) => !q || [i.number, i.customer_name, i.customer_phone, i.group_name].some((v) => v.toLowerCase().includes(q)))
    .filter(({ status, due }) => filter === "all" || (filter === "owing" ? status === "unpaid" || status === "partly" : filter === "overdue" || filter === "soon" ? due === filter : status === filter));
  const locale = lang === "ur" ? "ur-PK" : "en-GB";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h2 className="font-display text-2xl">{t.acInvTitle}</h2><p className="mt-1 text-sm text-muted-foreground">{t.acInvHelp}</p></div>
        <Button variant="gold" onClick={() => setOpen("new")}><Plus /> {t.acNew}</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input type="search" dir="auto" className="field h-10 min-w-56 flex-1 py-0" placeholder={t.acSearch} aria-label={t.acSearch} value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="field h-10 w-auto py-0" aria-label={t.filterLabel} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">{t.acFilterAll}</option>
          <option value="owing">{t.acSt_unpaid} + {t.acSt_partly}</option>
          <option value="unpaid">{t.acSt_unpaid}</option><option value="partly">{t.acSt_partly}</option>
          <option value="overdue">{t.acFilterOverdue}</option><option value="soon">{t.acFilterSoon}</option>
          <option value="paid">{t.acSt_paid}</option><option value="cancelled">{t.acSt_cancelled}</option>
        </select>
      </div>
      {!rows.length ? <Panel><p className="text-muted-foreground">{t.acEmpty}</p></Panel> : (
        <Panel className="p-0">
          <ul className="divide-y divide-border">
            {rows.map(({ i, paid, status, due }) => (
              <li key={i.id}>
                <button type="button" onClick={() => setOpen(i.id)} className="grid w-full gap-2 px-5 py-3 text-start hover:bg-muted/60 sm:grid-cols-[1fr_auto] sm:items-center">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2"><bdi dir="ltr" className="font-mono text-sm font-bold">{i.number}</bdi><span className="truncate font-semibold">{i.customer_name}</span><StatusBadge status={status} />
                      {due === "overdue" && <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold text-destructive-foreground"><AlarmClock className="h-3 w-3" />{t.acFilterOverdue}</span>}
                      {due === "soon" && <span className="inline-flex items-center gap-1 rounded-full border border-accent/60 px-2 py-0.5 text-[11px] font-bold text-primary"><AlarmClock className="h-3 w-3" />{t.acFilterSoon}</span>}</span>
                    <span className="block text-xs text-muted-foreground">{new Date(i.issue_date + "T00:00:00").toLocaleDateString(locale)}{i.group_name && <> · {i.group_name}</>}{i.customer_phone && <> · <bdi dir="ltr">{i.customer_phone}</bdi></>}{i.due_date && !i.cancelled && <> · {fill(t.acRemDue, { date: new Date(i.due_date + "T00:00:00").toLocaleDateString(locale) })}</>}</span>
                  </span>
                  <span className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                    <span><span className="text-muted-foreground">{t.acTotal}: </span><Money n={i.total} className="font-semibold" /></span>
                    <span><span className="text-muted-foreground">{t.acPaid}: </span><Money n={paid} /></span>
                    {!i.cancelled && <span><span className="text-muted-foreground">{t.acBalance}: </span><Money n={Math.max(0, i.total - paid)} className={i.total - paid > 0 ? "font-semibold text-destructive" : ""} /></span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function InvoiceEditor({ invoice, prefill, data, ctx, reload, onSaved, onClose }: {
  invoice: Invoice | null; prefill: InvoicePrefill | null; data: Accounts; ctx: AccountsCtx; reload: () => Promise<void>; onSaved: (id: string) => void; onClose: () => void;
}) {
  const { t, lang } = useAdminI18n();
  const [name, setName] = useState(invoice?.customer_name ?? prefill?.customer_name ?? "");
  const [phone, setPhone] = useState(invoice?.customer_phone ?? prefill?.customer_phone ?? "");
  const [email, setEmail] = useState(invoice?.customer_email ?? "");
  const [group, setGroup] = useState(invoice?.group_name ?? "");
  const [issue, setIssue] = useState(invoice?.issue_date ?? today());
  const [due, setDue] = useState(invoice?.due_date ?? "");
  const [items, setItems] = useState<InvoiceItem[]>(invoice?.items.length ? invoice.items : [{ description: prefill?.description ?? "", qty: prefill?.qty ?? 1, unit_price: prefill?.unit_price ?? 0 }]);
  const [discount, setDiscount] = useState(invoice?.discount ?? 0);
  const [notes, setNotes] = useState(invoice?.notes ?? "");
  const [busy, setBusy] = useState(false);

  const subtotal = sumItems(items);
  const total = Math.max(0, subtotal - discount);
  const payments = invoice ? data.payments.filter((p) => p.invoice_id === invoice.id) : [];
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const agency = invoice ? data.agency.filter((p) => p.invoice_id === invoice.id) : [];
  const agencyTotal = agency.reduce((s, p) => s + p.amount, 0);
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const dirty = !invoice || JSON.stringify([name, phone, email, group, issue, due || null, items, discount, notes]) !== JSON.stringify([invoice.customer_name, invoice.customer_phone, invoice.customer_email, invoice.group_name, invoice.issue_date, invoice.due_date, invoice.items, invoice.discount, invoice.notes]);
  const groupOptions = useMemo(() => Array.from(new Set([...ctx.groups, ...data.invoices.map((i) => i.group_name)].map((g) => g.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [ctx.groups, data.invoices]);

  const setItem = (idx: number, patch: Partial<InvoiceItem>) => setItems(items.map((it, j) => (j === idx ? { ...it, ...patch } : it)));

  async function save(): Promise<string | null> {
    if (!name.trim()) { toast.error(t.acNeedName); return null; }
    const clean = items.filter((i) => i.description.trim()).map((i) => ({ description: i.description.trim(), qty: Math.max(0, num(i.qty)), unit_price: Math.max(0, num(i.unit_price)) }));
    if (!clean.length) { toast.error(t.acNeedItem); return null; }
    if (email.trim() && !EMAIL_RE.test(email.trim())) { toast.error(t.acEmailBad); return null; }
    setBusy(true);
    const row = { customer_name: name.trim(), customer_phone: phone.trim(), customer_email: email.trim(), group_name: group.trim(), issue_date: issue || today(), due_date: due || null, items: clean, discount: Math.max(0, num(discount)), notes: notes.trim(), ...(invoice ? {} : { enquiry_id: prefill?.enquiry_id ?? null }) };
    const sb = getSupabase();
    const res = invoice
      ? await sb.from("invoices").update(row).eq("id", invoice.id).select("id").single()
      : await sb.from("invoices").insert(row).select("id").single();
    setBusy(false);
    if (res.error) { toast.error(fill(t.notSaved, { msg: res.error.message })); return null; }
    await reload();
    toast.success(t.acSaved);
    const id = String((res.data as { id: string }).id);
    onSaved(id);
    return id;
  }

  async function setCancelled(cancelled: boolean) {
    if (!invoice) return;
    const { error } = await getSupabase().from("invoices").update({ cancelled }).eq("id", invoice.id);
    if (error) { toast.error(error.message); return; }
    await reload();
  }
  async function remove() {
    if (!invoice) return;
    const payIds = new Set(payments.map((p) => p.id));
    await removeStoredFiles(data.attachments.filter((a) => a.invoice_id === invoice.id || (a.invoice_payment_id && payIds.has(a.invoice_payment_id))));
    const { error } = await getSupabase().from("invoices").delete().eq("id", invoice.id);
    if (error) { toast.error(error.message); return; }
    await reload();
    toast.success(t.deleted);
    onClose();
  }

  const waText = invoice ? (lang === "ur"
    ? `السلام علیکم ${invoice.customer_name}،\n\nکاروانِ حسنات ٹریول اینڈ ٹورز کی انوائس ${invoice.number}\nکل رقم: ${money(invoice.total)}\nادا شدہ: ${money(paid)}\nباقی: ${money(Math.max(0, invoice.total - paid))}\n\nجزاک اللہ خیر\n${business.phone}`
    : `Assalam-o-Alaikum ${invoice.customer_name},\n\nInvoice ${invoice.number} from Karwan-e-Hasnat Travel & Tours\nTotal: ${money(invoice.total)}\nPaid: ${money(paid)}\nBalance due: ${money(Math.max(0, invoice.total - paid))}\n\nJazakAllah khair\n${business.phone}`) : "";

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={onClose}><ArrowLeft className="rtl:-scale-x-100" /> {t.acBack}</Button>
        {invoice && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={dirty} onClick={() => printInvoice(invoice, payments)}><Printer /> {t.acPrint}</Button>
            {invoice.customer_phone && <Button asChild variant="whatsapp"><a href={whatsappReplyUrl(invoice.customer_phone, waText)} target="_blank" rel="noreferrer"><MessageCircle /> {t.acWhatsApp}</a></Button>}
            {dueStateOf(invoice, paid) && <RemindButton invoice={invoice} paid={paid} ctx={ctx} reload={reload} />}
            {invoice.cancelled
              ? <Button variant="outline" onClick={() => void setCancelled(false)}><RotateCcw /> {t.acUncancel}</Button>
              : <Button variant="outline" onClick={() => void setCancelled(true)}><Ban /> {t.acCancel}</Button>}
            <ArmedDelete label={t.del} onConfirm={() => void remove()} />
          </div>
        )}
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl">{invoice ? <bdi dir="ltr">{invoice.number}</bdi> : t.acNew}</h2>
          {invoice ? <StatusBadge status={statusOf(invoice, paid)} /> : <span className="text-sm text-muted-foreground">{t.acNewNumber}</span>}
        </div>
        {invoice?.cancelled && <p className="mt-3 rounded-md bg-muted p-3 text-sm">{t.acCancelledNote}</p>}
        {invoice?.last_reminded_at && <p className="mt-2 text-xs text-muted-foreground">{fill(t.acRemLast, { when: new Date(invoice.last_reminded_at).toLocaleString(locale) })}</p>}
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <Lbl label={t.acCustomer}><input dir="auto" className="field" value={name} onChange={(e) => setName(e.target.value)} /></Lbl>
          <Lbl label={t.acPhone}><input dir="ltr" inputMode="tel" className="field text-start" value={phone} onChange={(e) => setPhone(e.target.value)} /></Lbl>
          <Lbl label={t.acCustEmail}><input type="email" dir="ltr" className="field text-start" value={email} onChange={(e) => setEmail(e.target.value)} /></Lbl>
          <Lbl label={t.acGroup}><input dir="auto" list="invoice-groups" className="field" placeholder={t.acGroupPh} value={group} onChange={(e) => setGroup(e.target.value)} /><datalist id="invoice-groups">{groupOptions.map((g) => <option key={g} value={g} />)}</datalist></Lbl>
          <Lbl label={t.acIssue}><input type="date" dir="ltr" className="field text-start" value={issue} onChange={(e) => setIssue(e.target.value)} /></Lbl>
          <Lbl label={t.acDue}><input type="date" dir="ltr" className="field text-start" value={due} onChange={(e) => setDue(e.target.value)} /></Lbl>
        </div>

        <h3 className="mt-6 font-display text-lg">{t.acItems}</h3>
        <div className="mt-2 space-y-3">
          {items.map((it, idx) => (
            <div key={idx} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_5rem_9rem_8rem_auto] sm:items-end">
              <Lbl label={t.acItemDesc}><input dir="auto" className="field" placeholder={t.acItemPh} value={it.description} onChange={(e) => setItem(idx, { description: e.target.value })} /></Lbl>
              <Lbl label={t.acQty}><input type="number" min={0} step="1" dir="ltr" className="field text-start" value={it.qty} onChange={(e) => setItem(idx, { qty: num(e.target.value) })} /></Lbl>
              <Lbl label={t.acPrice}><input type="number" min={0} step="100" dir="ltr" className="field text-start" value={it.unit_price} onChange={(e) => setItem(idx, { unit_price: num(e.target.value) })} /></Lbl>
              <div className="grid gap-1.5 text-sm font-semibold">{t.acLine}<span className="flex h-11 items-center font-normal"><Money n={it.qty * it.unit_price} /></span></div>
              <Button variant="ghost" size="sm" aria-label={t.acRemoveItem} disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== idx))}><X /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setItems([...items, { description: "", qty: 1, unit_price: 0 }])}><Plus /> {t.acAddItem}</Button>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <Lbl label={t.acNotes}><textarea dir="auto" className="field min-h-24" placeholder={t.acNotesPh} value={notes} onChange={(e) => setNotes(e.target.value)} /></Lbl>
          <div className="space-y-2 self-end rounded-md bg-muted/60 p-4 text-sm">
            <div className="flex justify-between gap-4"><span>{t.acSubtotal}</span><Money n={subtotal} /></div>
            <div className="flex items-center justify-between gap-4"><span>{t.acDiscount}</span><input type="number" min={0} step="100" dir="ltr" aria-label={t.acDiscount} className="field h-9 w-36 py-0 text-end" value={discount} onChange={(e) => setDiscount(num(e.target.value))} /></div>
            <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-bold"><span>{t.acTotal}</span><Money n={total} /></div>
            {invoice && <>
              <div className="flex justify-between gap-4"><span>{t.acPaid}</span><Money n={paid} /></div>
              <div className="flex justify-between gap-4 font-semibold"><span>{t.acBalance}</span><Money n={Math.max(0, total - paid)} /></div>
            </>}
          </div>
        </div>
      </Panel>

      {invoice ? (
        <>
          <PaymentsPanel invoice={invoice} payments={payments} attachments={data.attachments} reload={reload} locale={locale} />
          <Panel>
            <h3 className="font-display text-xl">{t.acAgOnInvoice}</h3>
            {!agency.length ? <p className="mt-2 text-sm text-muted-foreground">{t.acAgEmpty}</p> : (
              <ul className="mt-2 divide-y divide-border text-sm">
                {agency.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2"><span><strong>{a.agency}</strong>{a.description && <span className="text-muted-foreground"> · {a.description}</span>}</span><span className="text-muted-foreground">{new Date(a.paid_on + "T00:00:00").toLocaleDateString(locale)} · <Money n={a.amount} className="font-semibold text-foreground" /></span></li>)}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-sm font-semibold"><span>{t.acAgLeft}</span><Money n={invoice.total - agencyTotal} /></div>
          </Panel>
          <Panel>
            <h3 className="font-display text-xl">{t.acDocs}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{t.acDocsHelp}</p>
            <Attachments owner={{ invoice_id: invoice.id }} all={data.attachments} reload={reload} />
          </Panel>
        </>
      ) : <p className="text-sm text-muted-foreground">{t.acSaveFirst}</p>}

      <div className="sticky bottom-20 z-10 md:bottom-4 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
        <span className="me-auto text-sm text-muted-foreground">{dirty ? t.unsaved : t.allSaved}</span>
        <Button variant="gold" disabled={!dirty || busy} onClick={() => void save()}>{busy ? t.acSaving : t.acSave}</Button>
      </div>
    </div>
  );
}

function PaymentsPanel({ invoice, payments, attachments, reload, locale }: { invoice: Invoice; payments: InvoicePayment[]; attachments: Attachment[]; reload: () => Promise<void>; locale: string }) {
  const { t } = useAdminI18n();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    const n = num(amount);
    if (n <= 0) { toast.error(t.acPayNeedAmount); return; }
    setBusy(true);
    const { error } = await getSupabase().from("invoice_payments").insert({ invoice_id: invoice.id, paid_on: date || today(), amount: n, method, reference: ref.trim() });
    setBusy(false);
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return; }
    setAmount(""); setRef("");
    await reload();
    toast.success(t.acPayAdded);
  }
  async function remove(id: string) {
    await removeStoredFiles(attachmentsFor(attachments, { invoice_payment_id: id }));
    const { error } = await getSupabase().from("invoice_payments").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    await reload();
  }

  return (
    <Panel>
      <h3 className="font-display text-xl">{t.acPayments}</h3>
      {!!payments.length && <p className="mt-1 text-sm text-muted-foreground">{t.acReceiptHelp}</p>}
      {!payments.length ? <p className="mt-2 text-sm text-muted-foreground">{t.acPayNone}</p> : (
        <ul className="mt-2 divide-y divide-border text-sm">
          {[...payments].sort((a, b) => (a.paid_on + a.created_at).localeCompare(b.paid_on + b.created_at)).map((p) => (
            <li key={p.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2"><bdi dir="ltr" className="font-mono text-xs text-muted-foreground">{p.receipt_number}</bdi><ProofBadge count={attachmentsFor(attachments, { invoice_payment_id: p.id }).length} /></span>
                  <span className="block">{new Date(p.paid_on + "T00:00:00").toLocaleDateString(locale)} · {methodLabel(t, p.method)}{p.reference && <span className="text-muted-foreground"> · <bdi dir="auto">{p.reference}</bdi></span>}</span>
                </span>
                <span className="flex items-center gap-2"><Money n={p.amount} className="font-semibold" /><ArmedDelete label={t.del} onConfirm={() => void remove(p.id)} /></span>
              </div>
              <ReceiptActions invoice={invoice} payment={p} payments={payments} />
              <Attachments owner={{ invoice_payment_id: p.id }} all={attachments} reload={reload} compact />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 grid gap-3 rounded-md border border-dashed border-border p-3 sm:grid-cols-[9rem_10rem_10rem_1fr_auto] sm:items-end">
        <Lbl label={t.acPayDate}><input type="date" dir="ltr" className="field text-start" value={date} onChange={(e) => setDate(e.target.value)} /></Lbl>
        <Lbl label={t.acPayAmount}><input type="number" min={0} step="100" dir="ltr" className="field text-start" value={amount} onChange={(e) => setAmount(e.target.value)} /></Lbl>
        <Lbl label={t.acPayMethod}><select className="field" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m} value={m}>{methodLabel(t, m)}</option>)}</select></Lbl>
        <Lbl label={t.acPayRef}><input dir="auto" className="field" placeholder={t.acPayRefPh} value={ref} onChange={(e) => setRef(e.target.value)} /></Lbl>
        <Button variant="navy" disabled={busy} onClick={() => void add()}><Plus /> {t.acPayAdd}</Button>
      </div>
    </Panel>
  );
}

function toReceiptData(invoice: Invoice, p: InvoicePayment, payments: InvoicePayment[]): ReceiptData {
  return {
    receipt_number: p.receipt_number, paid_on: p.paid_on, amount: p.amount, method: p.method, reference: p.reference,
    customer_name: invoice.customer_name, customer_phone: invoice.customer_phone, invoice_number: invoice.number,
    group_name: invoice.group_name, invoice_total: invoice.total, paid_to_date: paidToDate(p, payments),
  };
}

function ReceiptActions({ invoice, payment, payments }: { invoice: Invoice; payment: InvoicePayment; payments: InvoicePayment[] }) {
  const { t, lang } = useAdminI18n();
  const [msgLang, setMsgLang] = useState<"en" | "ur">(lang);
  const [emailing, setEmailing] = useState(false);
  const [to, setTo] = useState(invoice.customer_email);
  const [busy, setBusy] = useState(false);
  const r = toReceiptData(invoice, payment, payments);
  const b = voucherBusiness();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" onClick={() => { if (!openPrintWindow(buildReceiptHtml(r, b, { forPrint: true }))) toast.error(t.acPopups); }}><Receipt /> {t.acReceipt}</Button>
      {invoice.customer_phone && (
        <span className="flex items-center gap-1">
          <select aria-label={t.replyLanguage} className="field h-9 w-auto py-0 text-xs" value={msgLang} onChange={(e) => setMsgLang(e.target.value as "en" | "ur")}><option value="en">EN</option><option value="ur">اردو</option></select>
          <Button asChild variant="whatsapp" size="sm"><a href={whatsappReplyUrl(invoice.customer_phone, receiptMessage(r, b, msgLang))} target="_blank" rel="noreferrer"><MessageCircle /> {t.acReceiptWa}</a></Button>
        </span>
      )}
      {!emailing ? <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setEmailing(true)}><Mail /> {t.acReceiptEmail}</Button> : (
        <span className="flex flex-wrap items-center gap-1">
          <input type="email" dir="ltr" aria-label={t.acEmailTo} placeholder={t.acEmailTo} className="field h-9 w-56 py-0 text-start" value={to} onChange={(e) => setTo(e.target.value)} />
          <Button variant="navy" size="sm" className="h-9" disabled={busy} onClick={async () => {
            if (!EMAIL_RE.test(to.trim())) { toast.error(t.acEmailBad); return; }
            setBusy(true);
            const ok = await sendEmail({ to: to.trim(), subject: receiptSubject(r, b), html: buildReceiptHtml(r, b), text: receiptMessage(r, b, "en"), filename: `${r.receipt_number}.html` }, t);
            setBusy(false);
            if (ok) setEmailing(false);
          }}><Mail /> {busy ? t.acSending : t.acSend}</Button>
          <Button variant="ghost" size="sm" className="h-9" aria-label={t.close} onClick={() => setEmailing(false)}><X /></Button>
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Agency payments tab                                                 */
/* ------------------------------------------------------------------ */
type AgencyDetails = { agency_contact: string; agency_phone: string; agency_email: string; agency_address: string };
const DETAIL_KEYS = ["agency_contact", "agency_phone", "agency_email", "agency_address"] as const;
type SortKey = "newest" | "oldest" | "amountDesc" | "amountAsc" | "agency";

/** For each agency (case-insensitive), the most recent non-empty value of each contact field. */
export function rememberedAgencyDetails(payments: AgencyPayment[]): Map<string, AgencyDetails> {
  const map = new Map<string, AgencyDetails>();
  const sorted = [...payments].sort((a, b) => (b.paid_on + b.created_at).localeCompare(a.paid_on + a.created_at));
  for (const p of sorted) {
    const key = p.agency.trim().toLowerCase();
    const cur = map.get(key) ?? { agency_contact: "", agency_phone: "", agency_email: "", agency_address: "" };
    for (const k of DETAIL_KEYS) if (!cur[k] && p[k]?.trim()) cur[k] = p[k].trim();
    map.set(key, cur);
  }
  return map;
}

export function AgencyTab({ data, reload, addSignal = 0 }: { data: Accounts | null; reload: () => Promise<void>; addSignal?: number }) {
  const { t, lang } = useAdminI18n();
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (addSignal) setAdding(true); }, [addSignal]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("newest");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [agencyFilter, setAgencyFilter] = useState("");
  const [statementEmail, setStatementEmail] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const agencyNames = useMemo(() => Array.from(new Set((data?.agency ?? []).map((a) => a.agency.trim()))).sort((a, b) => a.localeCompare(b)), [data]);

  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const invoiceOf = (id: string | null) => data.invoices.find((x) => x.id === id);

  const q = query.trim().toLowerCase();
  const rows = data.agency
    .filter((a) => {
      if (from && a.paid_on < from) return false;
      if (to && a.paid_on > to) return false;
      if (agencyFilter && a.agency.trim().toLowerCase() !== agencyFilter.toLowerCase()) return false;
      if (!q) return true;
      const inv = invoiceOf(a.invoice_id);
      return [a.agency, a.voucher_number, a.description, a.reference, inv?.customer_name ?? "", inv?.number ?? ""].some((v) => v.toLowerCase().includes(q));
    })
    .sort((a, b) => {
      switch (sort) {
        case "oldest": return (a.paid_on + a.created_at).localeCompare(b.paid_on + b.created_at);
        case "amountDesc": return b.amount - a.amount;
        case "amountAsc": return a.amount - b.amount;
        case "agency": return a.agency.localeCompare(b.agency) || b.paid_on.localeCompare(a.paid_on);
        default: return (b.paid_on + b.created_at).localeCompare(a.paid_on + a.created_at);
      }
    });
  const shownTotal = rows.reduce((s, a) => s + a.amount, 0);
  const filtered = !!(q || from || to || agencyFilter);

  function statement(): StatementData {
    const saved = rememberedAgencyDetails(data!.agency).get(agencyFilter.toLowerCase());
    const lines = data!.agency.filter((a) => a.agency.trim().toLowerCase() === agencyFilter.toLowerCase() && (!from || a.paid_on >= from) && (!to || a.paid_on <= to));
    return {
      agency: lines[0]?.agency.trim() ?? agencyFilter, agency_contact: saved?.agency_contact ?? "", agency_address: saved?.agency_address ?? "",
      agency_email: saved?.agency_email ?? "", agency_phone: saved?.agency_phone ?? "", from, to,
      lines: lines.map((a) => ({ paid_on: a.paid_on, voucher_number: a.voucher_number, method: a.method, reference: a.reference, description: a.description, booking: invoiceOf(a.invoice_id)?.number ?? "", amount: a.amount })),
    };
  }

  async function remove(id: string) {
    await removeStoredFiles(attachmentsFor(data!.attachments, { agency_payment_id: id }));
    const { error } = await getSupabase().from("agency_payments").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    await reload();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h2 className="font-display text-2xl">{t.acAgTitle}</h2><p className="mt-1 text-sm text-muted-foreground">{t.acAgHelp}</p></div>
        <Button variant={adding ? "outline" : "gold"} onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          {adding ? <><X /> {t.close}</> : <><Plus /> {t.acAgAdd}</>}
        </Button>
      </div>

      {adding && <AgencyPaymentForm data={data} reload={reload} onDone={() => setAdding(false)} />}

      <Panel className="p-0">
        <div className="grid gap-3 border-b border-border p-4 md:grid-cols-[1fr_12rem_auto_auto_auto] md:items-end">
          <Lbl label={t.acAgSearch}><input type="search" dir="auto" className="field" placeholder={t.acAgSearchPh} value={query} onChange={(e) => setQuery(e.target.value)} /></Lbl>
          <Lbl label={t.acAgName}><select className="field" value={agencyFilter} onChange={(e) => { setAgencyFilter(e.target.value); setStatementEmail(null); }}><option value="">{t.acAgAll}</option>{agencyNames.map((n) => <option key={n} value={n}>{n}</option>)}</select></Lbl>
          <Lbl label={t.acAgFrom}><input type="date" dir="ltr" className="field text-start" value={from} onChange={(e) => setFrom(e.target.value)} /></Lbl>
          <Lbl label={t.acAgTo}><input type="date" dir="ltr" className="field text-start" value={to} onChange={(e) => setTo(e.target.value)} /></Lbl>
          <Lbl label={t.acAgSort}>
            <select className="field" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              <option value="newest">{t.acSortNewest}</option>
              <option value="oldest">{t.acSortOldest}</option>
              <option value="amountDesc">{t.acSortAmountDesc}</option>
              <option value="amountAsc">{t.acSortAmountAsc}</option>
              <option value="agency">{t.acSortAgency}</option>
            </select>
          </Lbl>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3 text-sm">
          <span className="text-muted-foreground">{fill(t.acAgCount, { n: rows.length })} · <span className="font-semibold text-foreground"><Money n={shownTotal} /></span></span>
          <span className="flex flex-wrap items-center gap-2">
            {agencyFilter ? <>
              <Button variant="outline" size="sm" onClick={() => { if (!openPrintWindow(buildStatementHtml(statement(), voucherBusiness(), { forPrint: true }))) toast.error(t.acPopups); }}><ScrollText /> {t.acStatement}</Button>
              {statementEmail === null
                ? <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setStatementEmail(statement().agency_email)}><Mail /> {t.acStatementEmail}</Button>
                : <span className="flex flex-wrap items-center gap-1">
                    <input type="email" dir="ltr" aria-label={t.acEmailTo} placeholder={t.acEmailTo} className="field h-9 w-56 py-0 text-start" value={statementEmail} onChange={(e) => setStatementEmail(e.target.value)} />
                    <Button variant="navy" size="sm" className="h-9" disabled={sending} onClick={async () => {
                      const addr = (statementEmail ?? "").trim();
                      if (!EMAIL_RE.test(addr)) { toast.error(t.acEmailBad); return; }
                      setSending(true);
                      const s = statement();
                      const ok = await sendEmail({ to: addr, subject: statementSubject(s, voucherBusiness()), html: buildStatementHtml(s, voucherBusiness()), text: "", filename: `Statement-${s.agency}.html` }, t);
                      setSending(false);
                      if (ok) setStatementEmail(null);
                    }}><Mail /> {sending ? t.acSending : t.acSend}</Button>
                    <Button variant="ghost" size="sm" className="h-9" aria-label={t.close} onClick={() => setStatementEmail(null)}><X /></Button>
                  </span>}
            </> : <span className="text-xs text-muted-foreground">{t.acStatementHint}</span>}
            {filtered && <Button variant="ghost" size="sm" onClick={() => { setQuery(""); setFrom(""); setTo(""); setAgencyFilter(""); setStatementEmail(null); }}><X /> {t.acAgClear}</Button>}
          </span>
        </div>
        {!rows.length ? <p className="px-5 py-4 text-muted-foreground">{filtered ? t.acAgNoMatch : t.acAgEmpty}</p> : (
          <ul className="mt-2 divide-y divide-border">
            {rows.map((a) => {
              const inv = invoiceOf(a.invoice_id);
              return (
                <li key={a.id} className="px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block font-semibold"><bdi dir="ltr" className="font-mono text-xs text-muted-foreground">{a.voucher_number}</bdi> <ProofBadge count={attachmentsFor(data.attachments, { agency_payment_id: a.id }).length} /> {a.agency}{a.description && <span className="font-normal text-muted-foreground"> · {a.description}</span>}</span>
                      <span className="block text-xs text-muted-foreground">{new Date(a.paid_on + "T00:00:00").toLocaleDateString(locale)} · {methodLabel(t, a.method)}{a.reference && <> · <bdi dir="auto">{a.reference}</bdi></>}{inv && <> · <bdi dir="auto">{inv.number} · {inv.customer_name}</bdi></>}</span>
                      {a.emailed_at && <span className="block text-xs text-success">{fill(t.acEmailedOn, { to: a.emailed_to ?? "", when: new Date(a.emailed_at).toLocaleString(locale) })}</span>}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <Money n={a.amount} className="font-semibold" />
                      <Button variant="outline" size="sm" onClick={() => printVoucher(a, inv?.number ?? null)}><Printer /> {t.acVoucher}</Button>
                      <ArmedDelete label={t.del} onConfirm={() => void remove(a.id)} />
                    </span>
                  </div>
                  <EmailVoucher payment={a} invoiceNumber={inv?.number ?? null} onSent={reload} />
                  <Attachments owner={{ agency_payment_id: a.id }} all={data.attachments} reload={reload} compact />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function AgencyPaymentForm({ data, reload, onDone }: { data: Accounts; reload: () => Promise<void>; onDone: () => void }) {
  const { t } = useAdminI18n();
  const blank = { agency: "", agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", reference: "", paid_from: "", description: "", invoice_id: "" };
  const [f, setF] = useState(blank);
  const [auto, setAuto] = useState<Partial<AgencyDetails>>({});
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("bank");
  const [emailAfter, setEmailAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof blank>) => setF((x) => ({ ...x, ...patch }));

  const remembered = useMemo(() => rememberedAgencyDetails(data.agency), [data.agency]);
  const names = useMemo(() => Array.from(new Set(data.agency.map((a) => a.agency.trim()))).sort((a, b) => a.localeCompare(b)), [data.agency]);
  const known = remembered.get(f.agency.trim().toLowerCase());

  // When an agency we have paid before is chosen, fill its saved details.
  // Fields we filled automatically are replaced (or cleared) if the agency changes; anything typed by hand is kept.
  function chooseAgency(name: string) {
    const saved = remembered.get(name.trim().toLowerCase());
    const next: Partial<typeof blank> = { agency: name };
    const nextAuto: Partial<AgencyDetails> = {};
    for (const k of DETAIL_KEYS) {
      const current = f[k];
      const wasAuto = auto[k] !== undefined && current === auto[k];
      if (saved?.[k] && (!current || wasAuto)) { next[k] = saved[k]; nextAuto[k] = saved[k]; }
      else if (wasAuto) next[k] = "";
    }
    set(next);
    setAuto(nextAuto);
  }

  async function add() {
    const n = num(amount);
    if (!f.agency.trim()) { toast.error(t.acAgNeedName); return; }
    if (n <= 0) { toast.error(t.acPayNeedAmount); return; }
    const email = f.agency_email.trim();
    if (email && !EMAIL_RE.test(email)) { toast.error(t.acEmailBad); return; }
    setBusy(true);
    const { data: row, error } = await getSupabase().from("agency_payments").insert({
      agency: f.agency.trim(), agency_contact: f.agency_contact.trim(), agency_phone: f.agency_phone.trim(), agency_email: email,
      agency_address: f.agency_address.trim(), invoice_id: f.invoice_id || null, paid_on: date || today(), amount: n, method,
      reference: f.reference.trim(), paid_from: f.paid_from.trim(), description: f.description.trim(),
    }).select("id, voucher_number").single();
    if (error) { setBusy(false); toast.error(fill(t.notSaved, { msg: error.message })); return; }
    toast.success(`${t.acAgAdded} ${(row as { voucher_number: string }).voucher_number}`);
    if (email && emailAfter) await sendVoucher(String((row as { id: string }).id), email, t);
    setBusy(false);
    setF({ ...blank }); setAuto({}); setAmount("");
    await reload();
    onDone();
  }

  return (
    <Panel>
      <h3 className="font-display text-xl">{t.acAgAdd}</h3>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Lbl label={t.acAgName}>
          <input dir="auto" list="agency-names" autoComplete="off" className="field" placeholder={t.acAgNamePh} value={f.agency} onChange={(e) => chooseAgency(e.target.value)} />
          <datalist id="agency-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
          {known && Object.keys(auto).length > 0 && <span className="text-xs font-normal text-success">{t.acAgFilled}</span>}
        </Lbl>
        <Lbl label={t.acAgContact}><input dir="auto" className="field" value={f.agency_contact} onChange={(e) => set({ agency_contact: e.target.value })} /></Lbl>
        <Lbl label={t.acAgEmail}><input type="email" dir="ltr" className="field text-start" value={f.agency_email} onChange={(e) => set({ agency_email: e.target.value })} /></Lbl>
        <Lbl label={t.acAgPhone}><input dir="ltr" inputMode="tel" className="field text-start" value={f.agency_phone} onChange={(e) => set({ agency_phone: e.target.value })} /></Lbl>
        <Lbl label={t.acAgAddress} className="md:col-span-2"><input dir="auto" className="field" value={f.agency_address} onChange={(e) => set({ agency_address: e.target.value })} /></Lbl>
        <Lbl label={t.acPayDate}><input type="date" dir="ltr" className="field text-start" value={date} onChange={(e) => setDate(e.target.value)} /></Lbl>
        <Lbl label={t.acPayAmount}><input type="number" min={0} step="100" dir="ltr" className="field text-start" value={amount} onChange={(e) => setAmount(e.target.value)} /></Lbl>
        <Lbl label={t.acPayMethod}><select className="field" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m} value={m}>{methodLabel(t, m)}</option>)}</select></Lbl>
        <Lbl label={method === "cheque" ? t.acChequeNo : t.acPayRef}><input dir="auto" className="field" placeholder={t.acPayRefPh} value={f.reference} onChange={(e) => set({ reference: e.target.value })} /></Lbl>
        <Lbl label={t.acAgPaidFrom}><input dir="auto" className="field" placeholder={t.acAgPaidFromPh} value={f.paid_from} onChange={(e) => set({ paid_from: e.target.value })} /></Lbl>
        <Lbl label={t.acAgFor}><select className="field" value={f.invoice_id} onChange={(e) => set({ invoice_id: e.target.value })}><option value="">{t.acAgNotLinked}</option>{data.invoices.filter((i) => !i.cancelled).map((i) => <option key={i.id} value={i.id}>{i.number} · {i.customer_name}</option>)}</select></Lbl>
        <Lbl label={t.acAgDesc} className="md:col-span-3"><input dir="auto" className="field" placeholder={t.acAgDescPh} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Lbl>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={emailAfter} disabled={!f.agency_email.trim()} onChange={(e) => setEmailAfter(e.target.checked)} /> {t.acAgEmailAfter}</label>
        <Button variant="gold" disabled={busy} onClick={() => void add()}><Save /> {busy ? t.acSaving : t.acAgSave}</Button>
      </div>
    </Panel>
  );
}

function EmailVoucher({ payment, invoiceNumber, onSent }: { payment: AgencyPayment; invoiceNumber: string | null; onSent: () => Promise<void> }) {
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
const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;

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

function printVoucher(a: AgencyPayment, invoiceNumber: string | null) {
  const html = buildVoucherHtml(toVoucherData(a, invoiceNumber), voucherBusiness(), { forPrint: true });
  const w = window.open("", "_blank");
  if (!w) { toast.error("Please allow pop-ups to print the voucher."); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

async function sendEmail(msg: { to: string; subject: string; html: string; text: string; filename?: string }, t: AdminDict): Promise<boolean> {
  const { error } = await getSupabase().functions.invoke("send-email", { body: { ...msg, fromName: "Karwan-e-Hasnat Travel & Tours", replyTo: business.email } });
  if (!error) { toast.success(fill(t.acEmailSent, { to: msg.to })); return true; }
  await showEmailError(error, t);
  return false;
}

async function sendVoucher(id: string, to: string, t: AdminDict): Promise<boolean> {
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

function printInvoice(inv: Invoice, payments: InvoicePayment[]) {
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const subtotal = sumItems(inv.items);
  const logoUrl = new URL(logo, window.location.origin).href;
  const rows = inv.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="n">${i.qty}</td><td class="n">${money(i.unit_price)}</td><td class="n">${money(i.qty * i.unit_price)}</td></tr>`).join("");
  const payRows = payments.length
    ? `<h3>Payments received</h3><table class="pay"><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th class="n">Amount</th></tr></thead><tbody>${[...payments].sort((a, b) => a.paid_on.localeCompare(b.paid_on)).map((p) => `<tr><td>${fmtDate(p.paid_on)}</td><td>${esc(p.method === "jazzcash" ? "JazzCash" : p.method === "easypaisa" ? "Easypaisa" : p.method[0]!.toUpperCase() + p.method.slice(1))}</td><td>${esc(p.reference)}</td><td class="n">${money(p.amount)}</td></tr>`).join("")}</tbody></table>`
    : "";
  const status = inv.cancelled ? "CANCELLED" : inv.total > 0 && paid >= inv.total ? "PAID" : paid > 0 ? "PARTLY PAID" : "UNPAID";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${esc(inv.number)} - ${esc(inv.customer_name)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #1a2340; margin: 0; font-size: 13px; line-height: 1.5; }
  .head { display: flex; justify-content: space-between; gap: 24px; border-bottom: 3px solid #c8a24a; padding-bottom: 14px; }
  .brand { display: flex; gap: 14px; align-items: center; }
  .brand img { width: 76px; height: 76px; object-fit: contain; }
  .brand h1 { margin: 0; font-size: 20px; color: #13275a; }
  .brand .ur { font-size: 15px; margin: 2px 0; direction: rtl; }
  .muted { color: #5b6478; font-size: 12px; }
  .title { text-align: right; }
  .title h2 { margin: 0; font-size: 26px; letter-spacing: 2px; color: #13275a; }
  .badge { display: inline-block; margin-top: 6px; padding: 2px 10px; border: 1.5px solid currentColor; border-radius: 999px; font-weight: 700; font-size: 11px; letter-spacing: 1px; }
  .badge.PAID { color: #1d7a46; } .badge.UNPAID { color: #b42318; } .badge.PARTLY { color: #9a6b00; } .badge.CANCELLED { color: #667085; }
  .meta { display: flex; justify-content: space-between; gap: 24px; margin: 18px 0; }
  .meta h4 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #5b6478; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; background: #13275a; color: #fff; padding: 8px 10px; font-size: 12px; }
  td { padding: 8px 10px; border-bottom: 1px solid #e3e6ee; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; }
  .totals { margin-left: auto; margin-top: 12px; width: 300px; }
  .totals div { display: flex; justify-content: space-between; padding: 4px 10px; }
  .totals .grand { border-top: 2px solid #13275a; font-weight: 700; font-size: 15px; margin-top: 4px; padding-top: 8px; }
  .totals .due { background: #f6efe0; font-weight: 700; }
  h3 { margin: 22px 0 6px; font-size: 14px; color: #13275a; }
  table.pay th { background: #eef1f7; color: #13275a; }
  .notes { margin-top: 18px; padding: 10px 12px; background: #f6f7fa; border-radius: 6px; white-space: pre-wrap; }
  .foot { margin-top: 28px; border-top: 1px solid #e3e6ee; padding-top: 10px; font-size: 11px; color: #5b6478; text-align: center; }
  .cancelled { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 90px; color: rgba(180,35,24,.12); transform: rotate(-20deg); font-weight: 800; }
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
  <div><h4>Bill to</h4><strong>${esc(inv.customer_name)}</strong>${inv.customer_phone ? `<div>${esc(inv.customer_phone)}</div>` : ""}</div>
  <div style="text-align:right"><h4>Invoice date</h4>${fmtDate(inv.issue_date)}${inv.due_date ? `<h4 style="margin-top:8px">Pay by</h4>${fmtDate(inv.due_date)}` : ""}</div>
</div>
<table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<div class="totals">
  <div><span>Subtotal</span><span>${money(subtotal)}</span></div>
  ${inv.discount ? `<div><span>Discount</span><span>- ${money(inv.discount)}</span></div>` : ""}
  <div class="grand"><span>Total</span><span>${money(inv.total)}</span></div>
  <div><span>Paid</span><span>${money(paid)}</span></div>
  <div class="due"><span>Balance due</span><span>${money(Math.max(0, inv.total - paid))}</span></div>
</div>
${payRows}
${inv.notes ? `<div class="notes">${esc(inv.notes)}</div>` : ""}
<div class="foot">Please pay only into accounts in the name of Karwan-e-Hasnat Travel &amp; Tours. To confirm payment details, call ${esc(business.phone)}.<br>JazakAllah khair for choosing Karwan-e-Hasnat.</div>
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 300); });</script>
</body></html>`;
  const w = window.open("", "_blank");
  if (!w) { toast.error("Please allow pop-ups to print the invoice."); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
