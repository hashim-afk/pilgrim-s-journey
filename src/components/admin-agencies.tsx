import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Building2, HandCoins, Mail, Pencil, Plane, Plus, Printer, Save, ScrollText, Search, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { buildStatementHtml, openPrintWindow, statementSubject, type StatementData } from "@/lib/documents";
import { agencyLedger, suggestAllocation, totalOwed, type Agency, type AgencyKind, type AgencyLedger, type BillSource } from "@/lib/agency-ledger";
import { Attachments, ProofBadge, attachmentsFor, removeStoredFiles } from "@/components/admin-attachments";
import { DATE, DATE_TIME } from "@/lib/admin-format";
import {
  ArmedDelete, BillStatusBadge, EMAIL_RE, EmailVoucher, Lbl, METHODS, Money, Panel, methodLabel, num, printVoucher, sendEmail, sendVoucher, today, voucherBusiness,
  money, type Accounts, type AgencyPayment, type Method,
} from "@/components/admin-accounts";

const r2 = (n: number) => Math.round(n * 100) / 100;
export const kindLabel = (t: AdminDict, k: AgencyKind) => (k === "ticketing" ? t.agKind_ticketing : t.agKind_package);
const kindShort = (t: AdminDict, k: AgencyKind) => (k === "ticketing" ? t.agKindShort_ticketing : t.agKindShort_package);
const sourceLabel = (t: AdminDict, s: BillSource) => ({ ticket: t.agSrc_ticket, package: t.agSrc_package, manual: t.agSrc_manual })[s];

function KindBadge({ kind }: { kind: AgencyKind }) {
  const { t } = useAdminI18n();
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${kind === "ticketing" ? "border-secondary/30 bg-secondary/10 text-secondary" : "border-accent/50 bg-accent/15 text-primary"}`}>
      {kind === "ticketing" ? <Plane className="h-3 w-3" aria-hidden="true" /> : <Building2 className="h-3 w-3" aria-hidden="true" />}{kindShort(t, kind)}
    </span>
  );
}

/** Save a new agency and return its id (used by the ticket form too). */
export async function createAgency(fields: { name: string; kind: AgencyKind; contact?: string; phone?: string; email?: string; address?: string; notes?: string }, t: AdminDict): Promise<string | null> {
  const { data, error } = await getSupabase().from("agencies").insert({ ...fields, name: fields.name.trim() }).select("id").single();
  if (error) { toast.error(error.code === "23505" ? t.agDuplicate : fill(t.notSaved, { msg: error.message })); return null; }
  return String((data as { id: string }).id);
}

export function useLedgers(data: Accounts | null): AgencyLedger[] {
  return useMemo(() => (data ? data.agencies.map((a) => agencyLedger(a, data.bills, data.agency, data.allocations)) : []), [data]);
}

/* ------------------------------------------------------------------ */
/* Agency tab                                                          */
/* ------------------------------------------------------------------ */
type View = { kind: "list" } | { kind: "agency"; id: string };

export function AgencyTab({ data, reload, addSignal = 0 }: { data: Accounts | null; reload: () => Promise<void>; addSignal?: number }) {
  const { t, lang } = useAdminI18n();
  const [view, setView] = useState<View>({ kind: "list" });
  const [mode, setMode] = useState<"agencies" | "payments">("agencies");
  const [paying, setPaying] = useState<string | null>(null); // agency id, or "" for "choose"
  const [addingAgency, setAddingAgency] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"" | AgencyKind>("");
  const [owingOnly, setOwingOnly] = useState(false);
  const ledgers = useLedgers(data);
  useEffect(() => { if (addSignal) { setView({ kind: "list" }); setPaying(""); } }, [addSignal]);

  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;

  if (view.kind === "agency") {
    const l = ledgers.find((x) => x.agency.id === view.id);
    if (l) return <AgencyDetail ledger={l} data={data} reload={reload} onBack={() => setView({ kind: "list" })} />;
  }

  const ym = today().slice(0, 7);
  const paidMonth = data.agency.filter((p) => p.paid_on.startsWith(ym)).reduce((s, p) => s + p.amount, 0);
  const q = query.trim().toLowerCase();
  const rows = ledgers
    .filter((l) => (!kind || l.agency.kind === kind) && (!owingOnly || l.balance > 0) && (!q || [l.agency.name, l.agency.contact, l.agency.phone, l.agency.email].some((v) => v.toLowerCase().includes(q))))
    .sort((a, b) => b.balance - a.balance || a.agency.name.localeCompare(b.agency.name));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h1 className="font-display text-2xl">{t.agTitle}</h1><p className="mt-1 text-sm text-muted-foreground">{t.agHelp}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => { setAddingAgency((v) => !v); setPaying(null); }} aria-expanded={addingAgency}><Plus /> {t.agAddAgency}</Button>
          <Button variant="gold" onClick={() => { setPaying(paying === null ? "" : null); setAddingAgency(false); }} aria-expanded={paying !== null}><HandCoins /> {t.agRecordPay}</Button>
        </div>
      </div>

      {addingAgency && <AgencyForm onCancel={() => setAddingAgency(false)} onSaved={async (id) => { setAddingAgency(false); await reload(); setView({ kind: "agency", id }); }} />}
      {paying !== null && <PaymentForm key={paying || "any"} data={data} ledgers={ledgers} agencyId={paying} reload={reload} onDone={() => setPaying(null)} />}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat icon={<Wallet className="h-5 w-5" />} label={t.agWeOwe} value={<Money n={totalOwed(ledgers)} />} strong />
        <Stat icon={<HandCoins className="h-5 w-5" />} label={t.agPaidMonth} value={<Money n={paidMonth} />} />
        <Stat icon={<Building2 className="h-5 w-5" />} label={t.agCount} value={String(ledgers.length)} />
      </div>

      <div role="tablist" className="inline-flex rounded-md border border-border bg-card p-1">
        {(["agencies", "payments"] as const).map((m) => (
          <button key={m} role="tab" type="button" aria-selected={mode === m} onClick={() => setMode(m)} className={`min-h-9 rounded px-4 text-sm font-semibold ${mode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{m === "agencies" ? t.agViewAgencies : t.agViewPayments}</button>
        ))}
      </div>

      {mode === "payments" ? <PaymentsList data={data} reload={reload} locale={lang === "ur" ? "ur-PK" : "en-GB"} /> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input type="search" dir="auto" className="field h-10 ps-9" placeholder={t.agSearchPh} aria-label={t.agSearchPh} value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <select className="field h-10 w-auto max-w-full py-0" aria-label={t.agKind} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="">{t.agKindAll}</option><option value="package">{t.agKind_package}</option><option value="ticketing">{t.agKind_ticketing}</option>
            </select>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={owingOnly} onChange={(e) => setOwingOnly(e.target.checked)} /> {t.agOnlyOwing}</label>
          </div>
          {!rows.length ? <Panel><p className="text-muted-foreground">{ledgers.length ? t.agNoMatch : t.agNone}</p></Panel> : <>
            {[{ key: "owe", title: t.agToPay, list: rows.filter((l) => l.balance > 0) }, { key: "settled", title: t.agSettled, list: rows.filter((l) => l.balance <= 0) }].filter((g) => g.list.length).map((g) => (
              <section key={g.key} className="space-y-2">
                <h2 className="px-1 font-display text-lg">{g.title} <span className="font-sans text-sm text-muted-foreground">({g.list.length})</span></h2>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {g.list.map((l) => {
                    const openBills = l.bills.filter((b) => b.balance > 0);
                    const oldest = openBills.reduce<string | null>((m, b) => (!m || b.bill.bill_date < m ? b.bill.bill_date : m), null);
                    const days = oldest ? Math.max(0, Math.round((Date.parse(today() + "T00:00:00Z") - Date.parse(oldest + "T00:00:00Z")) / 86_400_000)) : 0;
                    return (
                      <div key={l.agency.id} className="flex flex-col rounded-lg border border-border bg-card shadow-sm transition-[border-color,box-shadow] duration-200 hover:border-accent hover:shadow-md">
                        <button type="button" onClick={() => setView({ kind: "agency", id: l.agency.id })} className="flex-1 cursor-pointer p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-secondary">
                          <span className="flex items-start justify-between gap-2"><span className="min-w-0 font-semibold"><bdi dir="auto">{l.agency.name}</bdi></span><KindBadge kind={l.agency.kind} /></span>
                          {l.agency.contact && <span className="block truncate text-xs text-muted-foreground">{l.agency.contact}</span>}
                          <span className="mt-3 grid grid-cols-3 gap-2 text-xs">
                            <span><span className="block text-muted-foreground">{t.agOwed}</span><Money n={l.owed} className="font-semibold" /></span>
                            <span><span className="block text-muted-foreground">{t.agPaid}</span><Money n={l.paid} className="font-semibold" /></span>
                            <span><span className="block text-muted-foreground">{l.balance < 0 ? t.agAdvance : t.agBalance}</span><Money n={Math.abs(l.balance)} className={`font-bold ${l.balance > 0 ? "text-foreground" : "text-success"}`} /></span>
                          </span>
                          {openBills.length > 0 && <span className={`mt-2 block text-xs font-semibold ${days >= 14 ? "text-destructive" : "text-muted-foreground"}`}>{fill(t.agOpenBills, { n: openBills.length })} · {fill(t.agOldestDays, { n: days })}</span>}
                        </button>
                        {l.balance > 0 && (
                          <div className="border-t border-border p-3">
                            <Button variant="outline" size="sm" className="w-full" onClick={() => { setAddingAgency(false); setPaying(l.agency.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}><HandCoins /> {fill(t.agPayNamed, { amount: money(l.balance) })}</Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </>}
        </>
      )}
    </div>
  );
}

function Stat({ icon, label, value, strong }: { icon: React.ReactNode; label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-center gap-3 rounded-lg border bg-card p-3 shadow-sm sm:p-4 ${strong ? "border-accent" : "border-border"}`}>
      <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent/15 text-primary sm:flex" aria-hidden="true">{icon}</span>
      <span className="min-w-0"><span className="block text-sm text-muted-foreground">{label}</span><span className="block text-base font-bold tabular-nums sm:text-lg">{value}</span></span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit agency                                                   */
/* ------------------------------------------------------------------ */
function AgencyForm({ agency, onSaved, onCancel }: { agency?: Agency; onSaved: (id: string) => void | Promise<void>; onCancel: () => void }) {
  const { t } = useAdminI18n();
  const [f, setF] = useState({ name: agency?.name ?? "", kind: agency?.kind ?? ("package" as AgencyKind), contact: agency?.contact ?? "", phone: agency?.phone ?? "", email: agency?.email ?? "", address: agency?.address ?? "", notes: agency?.notes ?? "" });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  async function save() {
    if (!f.name.trim()) { toast.error(t.agNeedName); return; }
    if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) { toast.error(t.acEmailBad); return; }
    setBusy(true);
    const row = { name: f.name.trim(), kind: f.kind, contact: f.contact.trim(), phone: f.phone.trim(), email: f.email.trim(), address: f.address.trim(), notes: f.notes.trim() };
    let id: string | null = agency?.id ?? null;
    if (agency) {
      const { error } = await getSupabase().from("agencies").update(row).eq("id", agency.id);
      if (error) { setBusy(false); toast.error(error.code === "23505" ? t.agDuplicate : fill(t.notSaved, { msg: error.message })); return; }
    } else id = await createAgency(row, t);
    setBusy(false);
    if (!id) return;
    toast.success(t.agSaved);
    await onSaved(id);
  }

  return (
    <Panel>
      <h2 className="font-display text-xl">{agency ? t.agFormTitleEdit : t.agFormTitleNew}</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Lbl label={t.agName} className="md:col-span-2"><input dir="auto" className="field" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Lbl>
        <Lbl label={t.agKind}><select className="field" value={f.kind} onChange={(e) => set({ kind: e.target.value as AgencyKind })}><option value="package">{t.agKind_package}</option><option value="ticketing">{t.agKind_ticketing}</option></select></Lbl>
        <Lbl label={t.acAgContact}><input dir="auto" className="field" value={f.contact} onChange={(e) => set({ contact: e.target.value })} /></Lbl>
        <Lbl label={t.acAgPhone}><input dir="ltr" inputMode="tel" className="field text-start" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Lbl>
        <Lbl label={t.acAgEmail}><input type="email" dir="ltr" className="field text-start" value={f.email} onChange={(e) => set({ email: e.target.value })} /></Lbl>
        <Lbl label={t.acAgAddress} className="md:col-span-2"><input dir="auto" className="field" value={f.address} onChange={(e) => set({ address: e.target.value })} /></Lbl>
        <Lbl label={t.agNotes}><input dir="auto" className="field" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Lbl>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>{t.close}</Button>
        <Button variant="gold" disabled={busy} onClick={() => void save()}><Save /> {busy ? t.acSaving : t.agSave}</Button>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* One agency: amounts due, payments, statement                        */
/* ------------------------------------------------------------------ */
function AgencyDetail({ ledger, data, reload, onBack }: { ledger: AgencyLedger; data: Accounts; reload: () => Promise<void>; onBack: () => void }) {
  const { t, lang } = useAdminI18n();
  const a = ledger.agency;
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const date = (d: string) => new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString(locale, DATE);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [addingBill, setAddingBill] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [statementEmail, setStatementEmail] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const payments = data.agency.filter((p) => p.agency_id === a.id).sort((x, y) => (y.paid_on + y.created_at).localeCompare(x.paid_on + x.created_at));
  const invoiceNo = (id: string | null) => data.invoices.find((i) => i.id === id)?.number ?? "";
  const billDesc = (id: string) => data.bills.find((b) => b.id === id)?.description ?? "";
  const ledgers = useLedgers(data);

  async function removeAgency() {
    if (ledger.bills.length || payments.length) { toast.error(t.agCantDelete); return; }
    const { error } = await getSupabase().from("agencies").delete().eq("id", a.id);
    if (error) { toast.error(t.agCantDelete); return; }
    toast.success(t.agDeleted); await reload(); onBack();
  }
  async function removeBill(id: string) {
    const { error } = await getSupabase().from("agency_bills").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    await reload();
  }
  async function removePayment(p: AgencyPayment) {
    // Delete the payment first; its proof files only go once that has worked (audit P1-2).
    const { error } = await getSupabase().from("agency_payments").delete().eq("id", p.id);
    if (error) { toast.error(error.message); return; }
    await removeStoredFiles(attachmentsFor(data.attachments, { agency_payment_id: p.id }));
    await reload();
  }

  const statement = (): StatementData => statementFor(data, a, from, to, t);

  return (
    <div className="space-y-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}><ArrowLeft className="rtl:-scale-x-100" /> {t.agBack}</Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing((v) => !v)}><Pencil /> {t.agEdit}</Button>
          <ArmedDelete label={t.agDelete} onConfirm={() => void removeAgency()} />
        </div>
      </div>

      {editing ? <AgencyForm agency={a} onCancel={() => setEditing(false)} onSaved={async () => { setEditing(false); await reload(); }} /> : (
        <Panel>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-2xl"><bdi dir="auto">{a.name}</bdi></h1><KindBadge kind={a.kind} /></div>
              <p className="mt-1 text-sm text-muted-foreground">{kindLabel(t, a.kind)}</p>
              <p className="mt-1 text-sm">{[a.contact, a.phone && <bdi key="p" dir="ltr">{a.phone}</bdi>, a.email && <bdi key="e" dir="ltr">{a.email}</bdi>, a.address].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}{x}</span>)}</p>
              {a.notes && <p className="mt-1 text-xs text-muted-foreground">{a.notes}</p>}
            </div>
            <div className="grid grid-cols-3 gap-4 text-sm">
              <span><span className="block text-muted-foreground">{t.agOwed}</span><Money n={ledger.owed} className="text-base font-semibold" /></span>
              <span><span className="block text-muted-foreground">{t.agPaid}</span><Money n={ledger.paid} className="text-base font-semibold" /></span>
              <span><span className="block text-muted-foreground">{ledger.balance < 0 ? t.agAdvance : t.agBalance}</span><Money n={Math.abs(ledger.balance)} className={`text-lg font-bold ${ledger.balance > 0 ? "text-foreground" : "text-success"}`} /></span>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            <Button variant="gold" onClick={() => { setPaying((v) => !v); setAddingBill(false); }}><HandCoins /> {t.agRecordPay}</Button>
            <Button variant="outline" onClick={() => { setAddingBill((v) => !v); setPaying(false); }}><Plus /> {t.agAddBill}</Button>
          </div>
        </Panel>
      )}

      {paying && <PaymentForm data={data} ledgers={ledgers} agencyId={a.id} reload={reload} onDone={() => setPaying(false)} />}
      {addingBill && <ManualBillForm agencyId={a.id} data={data} reload={reload} onDone={() => setAddingBill(false)} />}

      <Panel className="p-0">
        <div className="border-b border-border p-4"><h2 className="font-display text-xl">{t.agBills}</h2><p className="mt-1 text-sm text-muted-foreground">{t.agBillsHelp}</p></div>
        {!ledger.bills.length ? <p className="p-5 text-muted-foreground">{t.agNoBills}</p> : (
          <ul className="divide-y divide-border">
            {[...ledger.bills].reverse().map((s) => (
              <li key={s.bill.id} className="grid gap-2 px-5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-semibold"><span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{sourceLabel(t, s.bill.source)}</span><bdi dir="auto">{s.bill.description || "—"}</bdi></span>
                  <span className="block text-xs text-muted-foreground">{date(s.bill.bill_date)}{s.bill.invoice_id && invoiceNo(s.bill.invoice_id) && <> · {t.agInvoice} <bdi dir="ltr">{invoiceNo(s.bill.invoice_id)}</bdi></>}{s.bill.source !== "manual" && <> · {t.agBillAuto}</>}</span>
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  <span className="text-end"><Money n={s.bill.amount} className="block font-semibold" />{s.status === "partly" && <span className="block text-xs text-muted-foreground">{t.agBalance}: <Money n={s.balance} /></span>}</span>
                  <BillStatusBadge status={s.status} />
                  {s.bill.source === "manual" && <ArmedDelete label={t.del} onConfirm={() => void removeBill(s.bill.id)} />}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel className="p-0">
        <div className="border-b border-border p-4"><h2 className="font-display text-xl">{t.agPayments}</h2></div>
        {!payments.length ? <p className="p-5 text-muted-foreground">{t.agNoPayments}</p> : (
          <ul className="divide-y divide-border">
            {payments.map((p) => {
              const allocs = data.allocations.filter((x) => x.payment_id === p.id);
              const tied = allocs.reduce((s, x) => s + x.amount, 0);
              return (
                <li key={p.id} className="px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 font-semibold"><bdi dir="ltr" className="font-mono text-xs text-muted-foreground">{p.voucher_number}</bdi><ProofBadge count={attachmentsFor(data.attachments, { agency_payment_id: p.id }).length} />{date(p.paid_on)} · {methodLabel(t, p.method)}{p.reference && <span className="font-normal text-muted-foreground"> · <bdi dir="auto">{p.reference}</bdi></span>}</span>
                      {allocs.length > 0 && <span className="block text-xs text-muted-foreground">{fill(t.agPaidFor, { list: allocs.map((x) => billDesc(x.bill_id)).filter(Boolean).join("; ") })}</span>}
                      {!p.legacy && p.amount - tied > 0.5 && <span className="block text-xs text-muted-foreground">{t.agAdvanceNote}</span>}
                      {p.legacy && <span className="block text-xs text-muted-foreground">{t.agLegacy}</span>}
                      {p.emailed_at && <span className="block text-xs text-success">{fill(t.acEmailedOn, { to: p.emailed_to ?? "", when: new Date(p.emailed_at).toLocaleString(locale, DATE_TIME) })}</span>}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <Money n={p.amount} className="font-semibold" />
                      <Button variant="outline" size="sm" onClick={() => printVoucher(p, invoiceNo(p.invoice_id) || null)}><Printer /> {t.acVoucher}</Button>
                      <ArmedDelete label={t.del} onConfirm={() => void removePayment(p)} />
                    </span>
                  </div>
                  <EmailVoucher payment={p} invoiceNumber={invoiceNo(p.invoice_id) || null} onSent={reload} />
                  <Attachments owner={{ agency_payment_id: p.id }} all={data.attachments} reload={reload} compact />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel>
        <h2 className="flex items-center gap-2 font-display text-xl"><ScrollText className="h-5 w-5 text-secondary" aria-hidden="true" /> {t.agStatement}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t.agStatementHelp}</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Lbl label={t.acAgFrom}><input type="date" dir="ltr" className="field text-start" value={from} onChange={(e) => setFrom(e.target.value)} /></Lbl>
          <Lbl label={t.acAgTo}><input type="date" dir="ltr" className="field text-start" value={to} onChange={(e) => setTo(e.target.value)} /></Lbl>
          <Button variant="outline" onClick={() => { if (!openPrintWindow(buildStatementHtml(statement(), voucherBusiness(), { forPrint: true }))) toast.error(t.acPopups); }}><Printer /> {t.agStatementPrint}</Button>
          {statementEmail === null
            ? <Button variant="outline" onClick={() => setStatementEmail(a.email)}><Mail /> {t.acStatementEmail}</Button>
            : <span className="flex flex-wrap items-center gap-1">
                <input type="email" dir="ltr" aria-label={t.acEmailTo} placeholder={t.acEmailTo} className="field h-11 w-56 text-start" value={statementEmail} onChange={(e) => setStatementEmail(e.target.value)} />
                <Button variant="navy" disabled={sending} onClick={async () => {
                  const addr = (statementEmail ?? "").trim();
                  if (!EMAIL_RE.test(addr)) { toast.error(t.acEmailBad); return; }
                  setSending(true);
                  const s = statement();
                  const ok = await sendEmail({ to: addr, subject: statementSubject(s, voucherBusiness()), html: buildStatementHtml(s, voucherBusiness()), text: "", filename: `Statement-${s.agency}.html` }, t);
                  setSending(false);
                  if (ok) setStatementEmail(null);
                }}><Mail /> {sending ? t.acSending : t.acSend}</Button>
                <Button variant="ghost" aria-label={t.close} onClick={() => setStatementEmail(null)}><X /></Button>
              </span>}
        </div>
      </Panel>
    </div>
  );
}

/** Statement of account for one agency: amounts due and payments (older "legacy" payments are left out). */
export function statementFor(data: Accounts, a: Agency, from: string, to: string, t?: AdminDict): StatementData {
  const bills = data.bills.filter((b) => b.agency_id === a.id);
  const pays = data.agency.filter((p) => p.agency_id === a.id && !p.legacy);
  const invoiceNo = (id: string | null) => data.invoices.find((i) => i.id === id)?.number ?? "";
  const inRange = (d: string) => (!from || d >= from) && (!to || d <= to);
  const before = (d: string) => !!from && d < from;
  const opening = r2(bills.filter((b) => before(b.bill_date)).reduce((s, b) => s + b.amount, 0) - pays.filter((p) => before(p.paid_on)).reduce((s, p) => s + p.amount, 0));
  const src = (s: BillSource) => (t ? sourceLabel(t, s) : s === "ticket" ? "Ticket sale" : s === "package" ? "Package" : "Other");
  return {
    agency: a.name, agency_contact: a.contact, agency_address: a.address, agency_email: a.email, agency_phone: a.phone, from, to, opening,
    entries: [
      ...bills.filter((b) => inRange(b.bill_date)).map((b) => ({ date: b.bill_date, kind: "bill" as const, ref: src(b.source), description: b.description, booking: invoiceNo(b.invoice_id), amount: b.amount })),
      ...pays.filter((p) => inRange(p.paid_on)).map((p) => ({ date: p.paid_on, kind: "payment" as const, ref: p.voucher_number, description: p.description || "Payment", booking: invoiceNo(p.invoice_id), amount: p.amount, method: p.method, reference: p.reference })),
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Add an amount due by hand                                           */
/* ------------------------------------------------------------------ */
function ManualBillForm({ agencyId, data, reload, onDone }: { agencyId: string; data: Accounts; reload: () => Promise<void>; onDone: () => void }) {
  const { t } = useAdminI18n();
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [invoiceId, setInvoiceId] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const n = num(amount);
    if (!desc.trim()) { toast.error(t.agNeedBillDesc); return; }
    if (n <= 0) { toast.error(t.acPayNeedAmount); return; }
    setBusy(true);
    const { error } = await getSupabase().from("agency_bills").insert({ agency_id: agencyId, source: "manual", description: desc.trim(), amount: n, bill_date: date || today(), invoice_id: invoiceId || null });
    setBusy(false);
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return; }
    toast.success(t.agBillSaved); await reload(); onDone();
  }
  return (
    <Panel>
      <h2 className="font-display text-xl">{t.agAddBill}</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-4">
        <Lbl label={t.agBillDesc} className="md:col-span-2"><input dir="auto" className="field" placeholder={t.agBillDescPh} value={desc} onChange={(e) => setDesc(e.target.value)} /></Lbl>
        <Lbl label={t.agBillAmount}><input type="number" min={0} step="100" dir="ltr" className="field text-start" value={amount} onChange={(e) => setAmount(e.target.value)} /></Lbl>
        <Lbl label={t.agBillDate}><input type="date" dir="ltr" className="field text-start" value={date} onChange={(e) => setDate(e.target.value)} /></Lbl>
        <Lbl label={t.acAgFor} className="md:col-span-2"><select className="field" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}><option value="">{t.acAgNotLinked}</option>{data.invoices.filter((i) => !i.cancelled).map((i) => <option key={i.id} value={i.id}>{i.number} · {i.customer_name}</option>)}</select></Lbl>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>{t.close}</Button>
        <Button variant="gold" disabled={busy} onClick={() => void save()}><Save /> {busy ? t.acSaving : t.agAddBill}</Button>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Record a payment to an agency                                       */
/* ------------------------------------------------------------------ */
function PaymentForm({ data, ledgers, agencyId, reload, onDone }: { data: Accounts; ledgers: AgencyLedger[]; agencyId: string; reload: () => Promise<void>; onDone: () => void }) {
  const { t, lang } = useAdminI18n();
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const [aid, setAid] = useState(agencyId);
  const ledger = ledgers.find((l) => l.agency.id === aid) ?? null;
  const openBills = useMemo(() => (ledger ? ledger.bills.filter((b) => b.balance > 0) : []), [ledger]);
  const [amount, setAmount] = useState("");
  const [alloc, setAlloc] = useState<Record<string, number>>({});
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<Method>("bank");
  const [reference, setReference] = useState("");
  const [paidFrom, setPaidFrom] = useState("");
  const [description, setDescription] = useState("");
  const [emailAfter, setEmailAfter] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setAlloc({}); setAmount(""); }, [aid]);
  const tied = r2(Object.values(alloc).reduce((s, v) => s + (v || 0), 0));
  const amt = num(amount);
  const autoDesc = openBills.filter((b) => (alloc[b.bill.id] ?? 0) > 0).map((b) => b.bill.description).filter(Boolean).join("; ");

  function onAmount(v: string) { setAmount(v); setAlloc(suggestAllocation(openBills, num(v))); }
  function toggle(id: string, on: boolean) {
    const s = openBills.find((b) => b.bill.id === id);
    const next = { ...alloc };
    if (on && s) next[id] = s.balance; else delete next[id];
    setAlloc(next);
    setAmount(String(r2(Object.values(next).reduce((x, v) => x + (v || 0), 0)) || ""));
  }

  async function save() {
    if (!ledger) { toast.error(t.paNeedAgency); return; }
    if (amt <= 0) { toast.error(t.acPayNeedAmount); return; }
    if (tied - amt > 0.5) { toast.error(t.agPayOver); return; }
    const a = ledger.agency;
    const tiedBills = openBills.filter((b) => (alloc[b.bill.id] ?? 0) > 0);
    const invoiceIds = Array.from(new Set(tiedBills.map((b) => b.bill.invoice_id).filter(Boolean)));
    setBusy(true);
    const sb = getSupabase();
    const { data: row, error } = await sb.from("agency_payments").insert({
      agency: a.name, agency_id: a.id, agency_contact: a.contact, agency_phone: a.phone, agency_email: a.email, agency_address: a.address,
      invoice_id: invoiceIds.length === 1 ? invoiceIds[0] : null, paid_on: date || today(), amount: amt, method,
      reference: reference.trim(), paid_from: paidFrom.trim(), description: (description.trim() || autoDesc).slice(0, 1000),
    }).select("id, voucher_number").single();
    if (error) { setBusy(false); toast.error(fill(t.notSaved, { msg: error.message })); return; }
    const pid = String((row as { id: string }).id);
    if (tiedBills.length) {
      const res = await sb.from("agency_payment_allocations").insert(tiedBills.map((b) => ({ payment_id: pid, bill_id: b.bill.id, amount: r2(alloc[b.bill.id] ?? 0) })));
      if (res.error) toast.error(fill(t.notSaved, { msg: res.error.message }));
    }
    toast.success(fill(t.agPaySaved, { n: (row as { voucher_number: string }).voucher_number }));
    if (a.email && emailAfter) await sendVoucher(pid, a.email, t);
    setBusy(false);
    await reload();
    onDone();
  }

  return (
    <Panel>
      <h2 className="font-display text-xl">{t.agPayTitle}</h2>
      {!data.agencies.length ? <p className="mt-2 text-sm text-muted-foreground">{t.agNeedAgencyFirst}</p> : <>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <Lbl label={t.agPayAgency}>
            <select className="field" value={aid} onChange={(e) => setAid(e.target.value)}>
              <option value="">{t.agChoose}</option>
              {ledgers.slice().sort((x, y) => x.agency.name.localeCompare(y.agency.name)).map((l) => <option key={l.agency.id} value={l.agency.id}>{l.agency.name} ({kindShort(t, l.agency.kind)})</option>)}
            </select>
          </Lbl>
          {ledger && <div className="self-end rounded-md bg-muted/60 p-3 text-sm"><span className="block text-muted-foreground">{t.agBalanceNow}</span><Money n={Math.max(0, ledger.balance)} className="font-bold" />{ledger.balance < 0 && <span className="block text-xs text-success">{t.agAdvance}: <Money n={-ledger.balance} /></span>}</div>}
          {ledger && !ledger.agency.email && <p className="self-end text-xs text-muted-foreground">{t.agNoEmail}</p>}
        </div>

        {ledger && (
          <div className="mt-5">
            <h4 className="font-semibold">{t.agPayBillsTitle}</h4>
            {!openBills.length ? <p className="mt-1 text-sm text-muted-foreground">{t.agPayNoOpen}</p> : <>
              <p className="mt-1 text-xs text-muted-foreground">{t.agPayBillsHelp}</p>
              <ul className="mt-2 divide-y divide-border rounded-md border border-border">
                {openBills.map((s) => {
                  const on = (alloc[s.bill.id] ?? 0) > 0;
                  return (
                    <li key={s.bill.id} className="grid gap-2 p-3 text-sm sm:grid-cols-[auto_1fr_10rem] sm:items-center">
                      <input type="checkbox" aria-label={s.bill.description} checked={on} onChange={(e) => toggle(s.bill.id, e.target.checked)} className="h-5 w-5" />
                      <span className="min-w-0"><span className="block font-semibold"><bdi dir="auto">{s.bill.description || sourceLabel(t, s.bill.source)}</bdi></span><span className="block text-xs text-muted-foreground">{sourceLabel(t, s.bill.source)} · {new Date(s.bill.bill_date + "T00:00:00").toLocaleDateString(locale, DATE)} · {t.agBalance}: <Money n={s.balance} /></span></span>
                      <input type="number" min={0} step="100" dir="ltr" aria-label={t.acPayAmount} className="field h-10 text-start" value={on ? alloc[s.bill.id] : ""} placeholder="0"
                        onChange={(e) => { const v = Math.min(num(e.target.value), s.balance); const next = { ...alloc, [s.bill.id]: v }; if (!v) delete next[s.bill.id]; setAlloc(next); setAmount(String(r2(Object.values(next).reduce((x, y) => x + y, 0)) || "")); }} />
                    </li>
                  );
                })}
              </ul>
              <Button variant="link" size="sm" className="mt-1 h-auto px-0" onClick={() => onAmount(String(r2(openBills.reduce((s, b) => s + b.balance, 0))))}>{fill(t.agPayAll, { n: `PKR ${Math.round(openBills.reduce((s, b) => s + b.balance, 0)).toLocaleString("en-PK")}` })}</Button>
            </>}
          </div>
        )}

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <Lbl label={t.acPayAmount}><input type="number" min={0} step="100" dir="ltr" className="field text-start" value={amount} onChange={(e) => onAmount(e.target.value)} /></Lbl>
          <Lbl label={t.acPayDate}><input type="date" dir="ltr" className="field text-start" value={date} onChange={(e) => setDate(e.target.value)} /></Lbl>
          <Lbl label={t.acPayMethod}><select className="field" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m} value={m}>{methodLabel(t, m)}</option>)}</select></Lbl>
          <Lbl label={method === "cheque" ? t.acChequeNo : t.acPayRef}><input dir="auto" className="field" placeholder={t.acPayRefPh} value={reference} onChange={(e) => setReference(e.target.value)} /></Lbl>
          <Lbl label={t.acAgPaidFrom}><input dir="auto" className="field" placeholder={t.acAgPaidFromPh} value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} /></Lbl>
          <Lbl label={t.acAgDesc}><input dir="auto" className="field" placeholder={autoDesc || t.acAgDescPh} value={description} onChange={(e) => setDescription(e.target.value)} /></Lbl>
        </div>
        {amt > 0 && amt - tied > 0.5 && <p className="mt-2 text-sm text-muted-foreground">{fill(t.agPayLeft, { n: `PKR ${Math.round(amt - tied).toLocaleString("en-PK")}` })}</p>}
        {tied - amt > 0.5 && <p className="mt-2 text-sm font-semibold text-destructive">{t.agPayOver}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={emailAfter} disabled={!ledger?.agency.email} onChange={(e) => setEmailAfter(e.target.checked)} /> {t.acAgEmailAfter}</label>
          <Button variant="ghost" onClick={onDone}>{t.close}</Button>
          <Button variant="gold" disabled={busy || !ledger} onClick={() => void save()}><Save /> {busy ? t.acSaving : t.acAgSave}</Button>
        </div>
      </>}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* All payments, with search and sorting                               */
/* ------------------------------------------------------------------ */
type SortKey = "newest" | "oldest" | "amountDesc" | "amountAsc" | "agency";

function PaymentsList({ data, reload, locale }: { data: Accounts; reload: () => Promise<void>; locale: string }) {
  const { t } = useAdminI18n();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("newest");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [agencyFilter, setAgencyFilter] = useState("");
  const invoiceOf = (id: string | null) => data.invoices.find((x) => x.id === id);
  const billDesc = (pid: string) => data.allocations.filter((a) => a.payment_id === pid).map((a) => data.bills.find((b) => b.id === a.bill_id)?.description ?? "").join(" ");

  const q = query.trim().toLowerCase();
  const rows = data.agency
    .filter((a) => {
      if (from && a.paid_on < from) return false;
      if (to && a.paid_on > to) return false;
      if (agencyFilter && a.agency_id !== agencyFilter) return false;
      if (!q) return true;
      const inv = invoiceOf(a.invoice_id);
      return [a.agency, a.voucher_number, a.description, a.reference, inv?.customer_name ?? "", inv?.number ?? "", billDesc(a.id)].some((v) => v.toLowerCase().includes(q));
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

  return (
    <Panel className="p-0">
      <div className="grid gap-3 border-b border-border p-4 md:grid-cols-[1fr_12rem_auto_auto_auto] md:items-end">
        <Lbl label={t.acAgSearch}><input type="search" dir="auto" className="field" placeholder={t.acAgSearchPh} value={query} onChange={(e) => setQuery(e.target.value)} /></Lbl>
        <Lbl label={t.acAgName}><select className="field" value={agencyFilter} onChange={(e) => setAgencyFilter(e.target.value)}><option value="">{t.acAgAll}</option>{data.agencies.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></Lbl>
        <Lbl label={t.acAgFrom}><input type="date" dir="ltr" className="field text-start" value={from} onChange={(e) => setFrom(e.target.value)} /></Lbl>
        <Lbl label={t.acAgTo}><input type="date" dir="ltr" className="field text-start" value={to} onChange={(e) => setTo(e.target.value)} /></Lbl>
        <Lbl label={t.acAgSort}>
          <select className="field" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="newest">{t.acSortNewest}</option><option value="oldest">{t.acSortOldest}</option>
            <option value="amountDesc">{t.acSortAmountDesc}</option><option value="amountAsc">{t.acSortAmountAsc}</option>
            <option value="agency">{t.acSortAgency}</option>
          </select>
        </Lbl>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3 text-sm">
        <span className="text-muted-foreground">{fill(t.acAgCount, { n: rows.length })} · <span className="font-semibold text-foreground"><Money n={shownTotal} /></span></span>
        {filtered && <Button variant="ghost" size="sm" onClick={() => { setQuery(""); setFrom(""); setTo(""); setAgencyFilter(""); }}><X /> {t.acAgClear}</Button>}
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
                    <span className="block text-xs text-muted-foreground">{new Date(a.paid_on + "T00:00:00").toLocaleDateString(locale, DATE)} · {methodLabel(t, a.method)}{a.reference && <> · <bdi dir="auto">{a.reference}</bdi></>}{inv && <> · <bdi dir="auto">{inv.number} · {inv.customer_name}</bdi></>}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Money n={a.amount} className="font-semibold" />
                    <Button variant="outline" size="sm" onClick={() => printVoucher(a, inv?.number ?? null)}><Printer /> {t.acVoucher}</Button>
                  </span>
                </div>
                <EmailVoucher payment={a} invoiceNumber={inv?.number ?? null} onSent={reload} />
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
