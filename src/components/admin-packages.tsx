import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { BadgeCheck, BedDouble, Calculator, Copy, FilePlus2, Hotel, MessageCircle, Pencil, Plane, Plus, RotateCcw, Save, Search, Ticket, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { whatsappReplyUrl } from "@/lib/reply-templates";
import {
  ROOM_TYPES, calculatePackage, emptyPackage, normalisePackageInputs,
  type HotelStay, type PackageInputs, type RateBasis, type RoomType,
} from "@/lib/package-pricing";
import { BillStatusBadge, type Accounts } from "@/components/admin-accounts";
import { createAgency, useLedgers } from "@/components/admin-agencies";
import { FilterChips, MoreMenu, PhoneFilters } from "@/components/admin-ui";
import type { AgencyKind, BillStatus } from "@/lib/agency-ledger";

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */
export type HotelRate = {
  id: string; city: "makkah" | "madinah"; name: string; distance: string; rate_basis: RateBasis;
  rates: Partial<Record<RoomType, number>>; notes: string;
};
export type PackageQuote = {
  id: string; quote_number: string; title: string; customer_name: string; customer_phone: string; travellers: number;
  inputs: PackageInputs; per_person_pkr: number; total_pkr: number; notes: string; created_at: string;
  status: "draft" | "approved"; approved_at: string | null; agency_id: string | null; invoice_id: string | null;
  ticket_mode: "none" | "agency" | "ticket"; ticket_id: string | null; approved_riyal: number | null;
};
export type TicketSale = {
  id: string; customer_name: string; customer_phone: string; tickets: number; purchase_date: string;
  flight_from: string; flight_to: string; travel_date: string | null; sell_price: number; total_sell: number;
  agency: string; buy_price: number; total_buy: number; notes: string; created_at: string;
  agency_id: string | null; invoice_id: string | null;
};
export type PackagesData = { hotels: HotelRate[]; quotes: PackageQuote[]; tickets: TicketSale[] };
/** What the builder hands to the invoice screen. */
export type QuoteToInvoice = { customer_name: string; customer_phone: string; description: string; qty: number; unit_price: number };

const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const today = () => new Date().toLocaleDateString("en-CA");
const pkr = (v: number) => `PKR ${Math.round(v).toLocaleString("en-PK")}`;
const sar = (v: number) => `SAR ${(Math.round(v * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export function usePackagesData() {
  const [data, setData] = useState<PackagesData | null>(null);
  const reload = useCallback(async () => {
    const sb = getSupabase();
    const [h, q, t] = await Promise.all([
      sb.from("hotels").select("*").order("name").limit(1000),
      sb.from("package_quotes").select("*").order("created_at", { ascending: false }).limit(1000),
      sb.from("tickets").select("*").order("purchase_date", { ascending: false }).limit(5000),
    ]);
    const err = h.error ?? q.error ?? t.error;
    if (err) { toast.error(err.message); setData({ hotels: [], quotes: [], tickets: [] }); return; }
    setData({
      hotels: (h.data ?? []).map((r) => ({ ...r, rates: Object.fromEntries(Object.entries(r.rates ?? {}).map(([k, v]) => [k, num(v)])) }) as HotelRate),
      quotes: (q.data ?? []).map((r) => ({ ...r, status: r.status === "approved" ? "approved" : "draft", ticket_mode: r.ticket_mode ?? "none", approved_riyal: r.approved_riyal == null ? null : num(r.approved_riyal), inputs: normalisePackageInputs(r.inputs), per_person_pkr: num(r.per_person_pkr), total_pkr: num(r.total_pkr) }) as PackageQuote),
      tickets: (t.data ?? []).map((r) => ({ ...r, sell_price: num(r.sell_price), total_sell: num(r.total_sell), buy_price: num(r.buy_price), total_buy: num(r.total_buy) }) as TicketSale),
    });
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { data, reload };
}

/* ------------------------------------------------------------------ */
/* Small UI helpers                                                    */
/* ------------------------------------------------------------------ */
function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-lg border border-border bg-card p-5 shadow-sm ${className}`}>{children}</div>;
}
function Lbl({ label, hint, children, className = "" }: { label: string; hint?: string | undefined; children: ReactNode; className?: string }) {
  return <label className={`grid content-start gap-1.5 text-sm font-semibold ${className}`}>{label}{children}{hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}</label>;
}
function NumberInput({ value, onChange, step = "1", label }: { value: number; onChange: (v: number) => void; step?: string; label?: string }) {
  return <input type="number" inputMode="decimal" min={0} step={step} dir="ltr" aria-label={label} className="field text-start" value={value === 0 ? "" : value} placeholder="0" onChange={(e) => onChange(num(e.target.value))} />;
}
function ArmedDelete({ onConfirm, label }: { onConfirm: () => void; label: string }) {
  const { t } = useAdminI18n();
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const tm = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(tm); }, [armed]);
  return armed
    ? <Button variant="destructive" size="sm" onClick={onConfirm}>{t.confirmDelete}</Button>
    : <Button variant="ghost" size="sm" onClick={() => setArmed(true)} aria-label={label}><Trash2 /> {label}</Button>;
}
const roomLabel = (t: AdminDict, r: RoomType) => ({ sharing: t.rt_sharing, quint: t.rt_quint, quad: t.rt_quad, triple: t.rt_triple, double: t.rt_double })[r];

/* ------------------------------------------------------------------ */
/* Package builder                                                     */
/* ------------------------------------------------------------------ */
/** Details passed in when "Make a quote" is pressed on an enquiry. */
export type QuotePrefill = { customer_name: string; customer_phone: string; travellers: number; title: string; key: number };
type BuilderView = "quotes" | "edit" | "hotels";

export function PackageBuilder({ data, accounts, reload, onInvoice, onOpenAgency, prefill }: { data: PackagesData | null; accounts: Accounts | null; reload: () => Promise<void>; onInvoice: (q: QuoteToInvoice) => void; onOpenAgency?: () => void; prefill?: QuotePrefill | null }) {
  const { t, lang } = useAdminI18n();
  const [inp, setInp] = useState<PackageInputs>(emptyPackage);
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [travellers, setTravellers] = useState(1);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<BuilderView | null>(null);
  const [msgLang, setMsgLang] = useState<"en" | "ur">(lang);
  const [approving, setApproving] = useState<string | null>(null);

  // Open on the quote list when there are quotes, otherwise straight on a new quote.
  useEffect(() => { if (data && view === null) setView(data.quotes.length ? "quotes" : "edit"); }, [data, view]);
  // "Make a quote" from an enquiry: start a new quote with the customer filled in.
  useEffect(() => {
    if (!prefill) return;
    setQuoteId(null); setCustomer(prefill.customer_name); setPhone(prefill.customer_phone);
    setTravellers(Math.max(1, prefill.travellers)); setTitle(prefill.title); setNotes(""); setView("edit");
  }, [prefill?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Start a new quote with the last riyal rate used, so it doesn't have to be typed every time.
  useEffect(() => {
    if (!data || quoteId || inp.riyal_rate) return;
    const last = data.quotes.find((q) => q.inputs.riyal_rate > 0);
    if (last) setInp((x) => ({ ...x, riyal_rate: last.inputs.riyal_rate, visa_sar: x.visa_sar || last.inputs.visa_sar }));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;
  const b = calculatePackage(inp, travellers);
  const setStay = (city: "makkah" | "madinah", patch: Partial<HotelStay>) => setInp((x) => ({ ...x, [city]: { ...x[city], ...patch } }));

  function pickHotel(city: "makkah" | "madinah", id: string) {
    const h = data!.hotels.find((x) => x.id === id);
    if (!h) { setStay(city, { hotel_id: null }); return; }
    const room = inp[city].room_type;
    setStay(city, { hotel_id: h.id, hotel_name: h.name, basis: h.rate_basis, rate_sar: h.rates[room] ?? 0 });
  }
  function pickRoom(city: "makkah" | "madinah", room: RoomType) {
    const h = data!.hotels.find((x) => x.id === inp[city].hotel_id);
    setStay(city, { room_type: room, ...(h ? { rate_sar: h.rates[room] ?? 0 } : {}) });
  }
  function pickTicket(id: string) {
    const tk = data!.tickets.find((x) => x.id === id);
    setInp((x) => ({ ...x, ticket_id: tk ? tk.id : null, ticket_pkr: tk ? tk.sell_price : x.ticket_pkr }));
  }

  function load(q: PackageQuote, asCopy = false) {
    setInp(q.inputs); setTitle(q.title); setCustomer(q.customer_name); setPhone(q.customer_phone);
    setTravellers(q.travellers); setNotes(q.notes); setQuoteId(asCopy ? null : q.id); setView("edit");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function reset() {
    const rate = inp.riyal_rate, visa = inp.visa_sar;
    setInp({ ...emptyPackage(), riyal_rate: rate, visa_sar: visa }); setQuoteId(null);
    setTitle(""); setCustomer(""); setPhone(""); setTravellers(1); setNotes(""); setView("edit");
  }

  async function save() {
    if (!hasHotels || b.perPersonPkr <= 0) { toast.error(t.pbNeedPrice); return; }
    setBusy(true);
    const row = { title: title.trim(), customer_name: customer.trim(), customer_phone: phone.trim(), travellers: Math.max(1, Math.floor(travellers) || 1), inputs: inp, per_person_pkr: b.perPersonPkr, total_pkr: b.totalPkr, notes: notes.trim() };
    const sb = getSupabase();
    const res = quoteId ? await sb.from("package_quotes").update(row).eq("id", quoteId).select("id, quote_number").single()
      : await sb.from("package_quotes").insert(row).select("id, quote_number").single();
    setBusy(false);
    if (res.error) { toast.error(fill(t.notSaved, { msg: res.error.message })); return; }
    setQuoteId(String((res.data as { id: string }).id));
    toast.success(fill(t.pbSaved, { n: (res.data as { quote_number: string }).quote_number }));
    await reload();
  }

  const hasHotels = b.makkahSar + b.madinahSar > 0;
  const summaryName = title.trim() || `${b.totalNights} ${t.pbDaysUmrah}`;
  const quoteText = buildQuoteMessage(msgLang, { title: summaryName, customer, travellers, inp, perPerson: b.perPersonPkr, total: b.totalPkr });
  const current = quoteId ? data.quotes.find((q) => q.id === quoteId) : null;
  const locked = current?.status === "approved";
  const dirty = !current || JSON.stringify([inp, title.trim(), customer.trim(), phone.trim(), travellers, notes.trim()]) !== JSON.stringify([current.inputs, current.title, current.customer_name, current.customer_phone, current.travellers, current.notes]);
  const approvingQuote = approving ? data.quotes.find((q) => q.id === approving) ?? null : null;
  function startApprove(q: PackageQuote) {
    if (q.id === quoteId && dirty) { toast.error(t.paNeedSaved); return; }
    setApproving(q.id);
    setTimeout(() => document.getElementById("approve-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  const stayCard = (city: "makkah" | "madinah") => {
    const s = inp[city];
    const hotels = data.hotels.filter((h) => h.city === city);
    const perNight = city === "makkah" ? b.makkahPerNightSar : b.madinahPerNightSar;
    const sub = city === "makkah" ? b.makkahSar : b.madinahSar;
    return (
      <Panel>
        <h3 className="flex items-center gap-2 font-display text-lg"><Hotel className="h-5 w-5 text-secondary" aria-hidden="true" /> {city === "makkah" ? t.pbMakkah : t.pbMadinah}</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Lbl label={t.pbHotel}>
            <select className="field" value={s.hotel_id ?? ""} onChange={(e) => pickHotel(city, e.target.value)}>
              <option value="">{t.pbHotelOther}</option>
              {hotels.map((h) => <option key={h.id} value={h.id}>{h.name}{h.distance ? ` · ${h.distance}` : ""}</option>)}
            </select>
          </Lbl>
          {!s.hotel_id
            ? <Lbl label={t.pbHotelName}><input dir="auto" className="field" value={s.hotel_name} onChange={(e) => setStay(city, { hotel_name: e.target.value })} /></Lbl>
            : <div />}
          <Lbl label={t.pbRoomType}>
            <select className="field" value={s.room_type} onChange={(e) => pickRoom(city, e.target.value as RoomType)}>
              {ROOM_TYPES.map((r) => <option key={r} value={r}>{roomLabel(t, r)}</option>)}
            </select>
          </Lbl>
          <Lbl label={t.pbRate}>
            <div className="flex gap-2">
              <NumberInput value={s.rate_sar} step="5" label={t.pbRate} onChange={(v) => setStay(city, { rate_sar: v })} />
              <select aria-label={t.pbBasis} className="field w-auto" value={s.basis} onChange={(e) => setStay(city, { basis: e.target.value as RateBasis })}>
                <option value="room">{t.pbPerRoom}</option><option value="person">{t.pbPerPerson}</option>
              </select>
            </div>
          </Lbl>
          <Lbl label={t.pbNights}><NumberInput value={s.nights} label={t.pbNights} onChange={(v) => setStay(city, { nights: Math.floor(v) })} /></Lbl>
          <div className="self-end rounded-md bg-muted/60 p-3 text-sm">
            <span className="block text-muted-foreground">{s.basis === "room" ? fill(t.pbPerPersonNote, { n: { sharing: 5, quint: 5, quad: 4, triple: 3, double: 2 }[s.room_type] }) : t.pbPerPersonNight}</span>
            <bdi dir="ltr" className="font-semibold">{sar(perNight)} × {s.nights} = {sar(sub)}</bdi>
          </div>
        </div>
      </Panel>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h2 className="font-display text-2xl">{t.pbTitle}</h2><p className="mt-1 text-sm text-muted-foreground">{t.pbHelp}</p></div>
        <Button variant="gold" onClick={reset}><Plus /> {t.pbNew}</Button>
      </div>

      <div role="tablist" aria-label={t.pbTitle} className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1 sm:inline-flex">
        {([["quotes", `${t.pbTabQuotes} (${data.quotes.length})`, <Copy key="i" className="h-4 w-4" />], ["edit", quoteId ? fill(t.pbTabEditing, { n: current?.quote_number ?? "" }) : t.pbTabNew, <Calculator key="i" className="h-4 w-4" />], ["hotels", `${t.pbHotelRates} (${data.hotels.length})`, <BedDouble key="i" className="h-4 w-4" />]] as const).map(([v, label, icon]) => (
          <button key={v} role="tab" type="button" aria-selected={view === v} onClick={() => setView(v)}
            className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-md px-4 text-sm font-semibold ${view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{icon}{label}</button>
        ))}
      </div>

      {approvingQuote && accounts && <ApprovePanel key={approvingQuote.id} quote={approvingQuote} data={data} accounts={accounts} reload={reload} onClose={() => setApproving(null)} />}

      {view === "hotels" && <HotelRates hotels={data.hotels} reload={reload} />}
      {view === "quotes" && <SavedQuotes quotes={data.quotes} accounts={accounts} activeId={quoteId} onLoad={load} reload={reload} onApprove={startApprove} />}

      {view === "edit" && <>
      {current && !locked && <p className="rounded-md border border-accent/50 bg-accent/10 px-4 py-2 text-sm">{fill(t.pbEditing, { n: current.quote_number })}</p>}
      {current && locked && accounts && <ApprovedSummary quote={current} accounts={accounts} reload={reload} onOpenAgency={onOpenAgency} />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Panel>
            <h3 className="font-display text-lg">{t.pbQuoteDetails}</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Lbl label={t.acCustomer}><input dir="auto" className="field" value={customer} onChange={(e) => setCustomer(e.target.value)} /></Lbl>
              <Lbl label={t.acPhone}><input dir="ltr" inputMode="tel" className="field text-start" value={phone} onChange={(e) => setPhone(e.target.value)} /></Lbl>
              <Lbl label={t.pbTravellers}><NumberInput value={travellers} label={t.pbTravellers} onChange={(v) => setTravellers(Math.max(1, Math.floor(v) || 1))} /></Lbl>
              <Lbl label={t.pbQuoteTitle}><input dir="auto" className="field" placeholder={t.pbQuoteTitlePh} value={title} onChange={(e) => setTitle(e.target.value)} /></Lbl>
            </div>
          </Panel>
          {stayCard("makkah")}
          {stayCard("madinah")}
          <Panel>
            <h3 className="flex items-center gap-2 font-display text-lg"><Plane className="h-5 w-5 text-secondary" aria-hidden="true" /> {t.pbVisaTicket}</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Lbl label={t.pbVisa}><NumberInput value={inp.visa_sar} step="5" label={t.pbVisa} onChange={(v) => setInp((x) => ({ ...x, visa_sar: v }))} /></Lbl>
              <Lbl label={t.pbRiyal} hint={t.pbRiyalHint}><NumberInput value={inp.riyal_rate} step="0.01" label={t.pbRiyal} onChange={(v) => setInp((x) => ({ ...x, riyal_rate: v }))} /></Lbl>
              <Lbl label={t.pbTicketFrom}>
                <select className="field" value={inp.ticket_id ?? ""} onChange={(e) => pickTicket(e.target.value)}>
                  <option value="">{t.pbTicketManual}</option>
                  {data.tickets.slice(0, 200).map((tk) => <option key={tk.id} value={tk.id}>{[tk.customer_name, [tk.flight_from, tk.flight_to].filter(Boolean).join(" → "), pkr(tk.sell_price)].filter(Boolean).join(" · ")}</option>)}
                </select>
              </Lbl>
              <Lbl label={t.pbTicket}><NumberInput value={inp.ticket_pkr} step="100" label={t.pbTicket} onChange={(v) => setInp((x) => ({ ...x, ticket_pkr: v, ticket_id: null }))} /></Lbl>
              <Lbl label={t.pbExtra} hint={t.pbExtraHint} className="sm:col-span-2"><NumberInput value={inp.extra_pkr} step="100" label={t.pbExtra} onChange={(v) => setInp((x) => ({ ...x, extra_pkr: v }))} /></Lbl>
            </div>
          </Panel>
          <Panel>
            <Lbl label={t.notesOpt}><textarea dir="auto" className="field min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} /></Lbl>
          </Panel>
        </div>

        {/* Live result */}
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="overflow-hidden rounded-xl bg-primary text-primary-foreground shadow-md">
            <div className="p-5">
              <p className="flex items-center gap-2 text-sm text-primary-foreground/70"><Calculator className="h-4 w-4" aria-hidden="true" /> {t.pbResult}</p>
              <p className="mt-2 text-sm text-primary-foreground/70">{t.pbPerPersonLabel}</p>
              {hasHotels ? <>
                <p className="text-3xl font-bold tabular-nums"><bdi dir="ltr">{pkr(b.perPersonPkr)}</bdi></p>
                <p className="mt-1 text-sm text-primary-foreground/80">{fill(t.pbTotalFor, { n: travellers })}: <bdi dir="ltr" className="font-semibold">{pkr(b.totalPkr)}</bdi></p>
              </> : <p className="mt-1 text-lg font-semibold text-primary-foreground/85">{t.pbEnterHotels}</p>}
            </div>
            <dl dir="ltr" className="space-y-1.5 border-t border-primary-foreground/15 bg-primary-foreground/5 p-5 text-sm tabular-nums">
              <Row label={t.pbMakkah} value={sar(b.makkahSar)} />
              <Row label={t.pbMadinah} value={sar(b.madinahSar)} />
              <Row label={t.pbVisaShort} value={sar(b.visaSar)} />
              <Row label={t.pbSubtotalSar} value={sar(b.subtotalSar)} strong />
              <Row label={`× ${inp.riyal_rate || 0} (${t.pbRiyalShort})`} value={pkr(b.subtotalPkr)} />
              <Row label={`+ ${t.pbTicketShort}`} value={pkr(b.ticketPkr)} />
              {b.extraPkr > 0 && <Row label={`+ ${t.pbExtraShort}`} value={pkr(b.extraPkr)} />}
              <div className="mt-2 flex justify-between border-t border-primary-foreground/20 pt-2 text-base font-bold"><span>= {t.pbPerPersonShort}</span><span>{hasHotels ? pkr(b.perPersonPkr) : "—"}</span></div>
            </dl>
            <p className="px-5 pb-4 pt-3 text-xs text-primary-foreground/60">{t.pbFormula}</p>
          </div>

          <div className="mt-4 grid gap-2">
            <Button variant="gold" disabled={busy || locked} onClick={() => void save()}><Save /> {busy ? t.acSaving : quoteId ? t.pbUpdate : t.pbSave}</Button>
            {current && !locked && <Button variant="navy" onClick={() => startApprove(current)}><BadgeCheck /> {t.paApprove}</Button>}
            <Button variant="outline" disabled={!hasHotels || locked} onClick={() => onInvoice({ customer_name: customer.trim(), customer_phone: phone.trim(), description: summaryName, qty: Math.max(1, travellers), unit_price: b.perPersonPkr })}><FilePlus2 /> {t.pbToInvoice}</Button>
            <div className="flex gap-2">
              <select aria-label={t.replyLanguage} className="field h-11 w-24" value={msgLang} onChange={(e) => setMsgLang(e.target.value as "en" | "ur")}><option value="en">EN</option><option value="ur">اردو</option></select>
              {phone.trim()
                ? (hasHotels ? <Button asChild variant="whatsapp" className="flex-1"><a href={whatsappReplyUrl(phone, quoteText)} target="_blank" rel="noreferrer"><MessageCircle /> {t.pbSendQuote}</a></Button>
                  : <Button variant="whatsapp" className="flex-1" disabled><MessageCircle /> {t.pbSendQuote}</Button>)
                : <Button variant="outline" className="flex-1" disabled={!hasHotels} onClick={() => { void navigator.clipboard?.writeText(quoteText).then(() => toast.success(t.pbCopied)); }}><Copy /> {t.pbCopyQuote}</Button>}
            </div>
          </div>
        </aside>
      </div>
      </>}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className={`flex justify-between gap-3 ${strong ? "border-t border-primary-foreground/15 pt-1.5 font-semibold" : "text-primary-foreground/85"}`}><span>{label}</span><span>{value}</span></div>;
}

const ROOM_UR: Record<RoomType, string> = { sharing: "شیئرنگ", quint: "پانچ بیڈ", quad: "چار بیڈ", triple: "تین بیڈ", double: "دو بیڈ" };
const ROOM_EN: Record<RoomType, string> = { sharing: "sharing", quint: "5-bed", quad: "4-bed", triple: "3-bed", double: "2-bed" };
export function buildQuoteMessage(lang: "en" | "ur", q: { title: string; customer: string; travellers: number; inp: PackageInputs; perPerson: number; total: number }) {
  const m = q.inp.makkah, d = q.inp.madinah;
  if (lang === "ur") {
    return [
      `السلام علیکم${q.customer ? ` ${q.customer}` : ""}،`, "",
      `کاروانِ حسنات ٹریول اینڈ ٹورز کی جانب سے آپ کے لیے عمرہ پیکج:`, `*${q.title}*`, "",
      m.nights ? `مکہ مکرمہ: ${m.hotel_name || "ہوٹل"} — ${m.nights} راتیں (${ROOM_UR[m.room_type]})` : "",
      d.nights ? `مدینہ منورہ: ${d.hotel_name || "ہوٹل"} — ${d.nights} راتیں (${ROOM_UR[d.room_type]})` : "",
      `ویزا${q.inp.ticket_pkr ? "، آنے جانے کا ٹکٹ" : ""} شامل`, "",
      `فی کس: ${pkr(q.perPerson)}`,
      q.travellers > 1 ? `${q.travellers} افراد کا کل: ${pkr(q.total)}` : "", "",
      "قیمتیں ہوٹل اور پرواز کی دستیابی سے مشروط ہیں۔ بکنگ کے لیے اسی نمبر پر رابطہ کریں۔", "",
      "جزاک اللہ خیر،", "کاروانِ حسنات ٹریول اینڈ ٹورز", "051-4853348",
    ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  }
  return [
    `Assalam-o-Alaikum${q.customer ? ` ${q.customer}` : ""},`, "",
    `Here is your Umrah package from Karwan-e-Hasnat Travel & Tours:`, `*${q.title}*`, "",
    m.nights ? `Makkah: ${m.hotel_name || "hotel"} — ${m.nights} nights (${ROOM_EN[m.room_type]} room)` : "",
    d.nights ? `Madinah: ${d.hotel_name || "hotel"} — ${d.nights} nights (${ROOM_EN[d.room_type]} room)` : "",
    `Visa${q.inp.ticket_pkr ? " and return ticket" : ""} included`, "",
    `Price per person: ${pkr(q.perPerson)}`,
    q.travellers > 1 ? `Total for ${q.travellers} people: ${pkr(q.total)}` : "", "",
    "Prices depend on hotel and flight availability at the time of booking. Reply here to book.", "",
    "JazakAllah khair,", "Karwan-e-Hasnat Travel & Tours", "051-4853348",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}

function SavedQuotes({ quotes, accounts, activeId, onLoad, reload, onApprove }: { quotes: PackageQuote[]; accounts: Accounts | null; activeId: string | null; onLoad: (q: PackageQuote, asCopy?: boolean) => void; reload: () => Promise<void>; onApprove: (q: PackageQuote) => void }) {
  const { t, lang } = useAdminI18n();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "draft" | "approved">("all");
  const [deleting, setDeleting] = useState<PackageQuote | null>(null);
  const q = query.trim().toLowerCase();
  const rows = quotes.filter((x) => status === "all" || x.status === status).filter((x) => !q || [x.quote_number, x.title, x.customer_name, x.customer_phone, x.inputs.makkah.hotel_name, x.inputs.madinah.hotel_name].some((v) => v.toLowerCase().includes(q)));
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  async function remove(id: string) {
    const { error } = await getSupabase().from("package_quotes").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    await reload();
  }
  return (
    <Panel className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <FilterChips label={t.filterLabel} value={status} onChange={setStatus} chips={[
          { value: "all", label: t.filterAll, count: quotes.length },
          { value: "draft", label: t.pbDraft, count: quotes.filter((x) => x.status === "draft").length, tone: "gold" },
          { value: "approved", label: t.paApproved, count: quotes.filter((x) => x.status === "approved").length, tone: "green" },
        ]} />
        <label className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" dir="auto" aria-label={t.pbSearchQuotes} placeholder={t.pbSearchQuotes} className="field ps-9" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {deleting && (
        <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span>{fill(t.pbDeleteConfirm, { n: deleting.quote_number })}</span>
          <span className="flex gap-2"><Button variant="destructive" size="sm" onClick={() => { void remove(deleting.id); setDeleting(null); }}>{t.confirmDelete}</Button><Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>{t.close}</Button></span>
        </div>
      )}
      {!rows.length ? <p className="p-5 text-muted-foreground">{t.pbNoQuotes}</p> : (
        <ul className="divide-y divide-border">
          {rows.map((x) => (
            <li key={x.id} className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm ${x.id === activeId ? "bg-accent/10" : ""}`}>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 font-semibold"><bdi dir="ltr" className="font-mono text-xs text-muted-foreground">{x.quote_number}</bdi> {x.title || `${x.inputs.makkah.nights + x.inputs.madinah.nights} ${t.pbDaysUmrah}`}
                  {x.status === "approved" && <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/12 px-2 py-0.5 text-[11px] font-bold text-success"><BadgeCheck className="h-3 w-3" aria-hidden="true" />{t.paApproved}{accounts && x.agency_id && <> · {accounts.agencies.find((a) => a.id === x.agency_id)?.name}</>}</span>}</span>
                <span className="block text-xs text-muted-foreground">
                  {new Date(x.created_at).toLocaleDateString(locale)}{x.customer_name && <> · {x.customer_name}</>} · {[x.inputs.makkah.hotel_name, x.inputs.madinah.hotel_name].filter(Boolean).join(" / ") || "—"} · {fill(t.pbPeople, { n: x.travellers })}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-end"><bdi dir="ltr" className="block font-semibold">{pkr(x.per_person_pkr)}</bdi><span className="block text-xs text-muted-foreground">{t.pbPerPersonShort}</span></span>
                <Button variant="outline" size="sm" onClick={() => onLoad(x)}><Pencil /> {t.pbOpen}</Button>
                {x.status === "draft" && <Button variant="navy" size="sm" onClick={() => onApprove(x)}><BadgeCheck /> {t.paApprove}</Button>}
                <MoreMenu size="icon" actions={[
                  { label: t.pbDuplicate, icon: <Copy className="h-4 w-4" />, onSelect: () => onLoad(x, true) },
                  ...(x.status === "draft" ? [{ label: t.del, icon: <Trash2 className="h-4 w-4" />, onSelect: () => setDeleting(x), danger: true }] : []),
                ]} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Hotel rate list                                                     */
/* ------------------------------------------------------------------ */
function HotelRates({ hotels, reload, onClose }: { hotels: HotelRate[]; reload: () => Promise<void>; onClose?: () => void }) {
  const { t } = useAdminI18n();
  const blank = { id: "", city: "makkah" as "makkah" | "madinah", name: "", distance: "", rate_basis: "room" as RateBasis, rates: {} as Partial<Record<RoomType, number>>, notes: "" };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!f.name.trim()) { toast.error(t.pbHotelNeedName); return; }
    setBusy(true);
    const row = { city: f.city, name: f.name.trim(), distance: f.distance.trim(), rate_basis: f.rate_basis, rates: Object.fromEntries(Object.entries(f.rates).filter(([, v]) => num(v) > 0)), notes: f.notes.trim() };
    const sb = getSupabase();
    const { error } = f.id ? await sb.from("hotels").update(row).eq("id", f.id) : await sb.from("hotels").insert(row);
    setBusy(false);
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return; }
    toast.success(t.pbHotelSaved); setF(blank); await reload();
  }
  async function remove(id: string) {
    const { error } = await getSupabase().from("hotels").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    if (f.id === id) setF(blank);
    await reload();
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="font-display text-xl">{t.pbHotelRates}</h3><p className="mt-1 text-sm text-muted-foreground">{t.pbHotelRatesHelp}</p></div>
        {onClose && <Button variant="ghost" size="sm" onClick={onClose}><X /> {t.close}</Button>}
      </div>

      <div className="mt-4 grid gap-4 rounded-md border border-dashed border-border p-4 md:grid-cols-4">
        <Lbl label={t.pbCity}><select className="field" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value as "makkah" | "madinah" })}><option value="makkah">{t.pbMakkah}</option><option value="madinah">{t.pbMadinah}</option></select></Lbl>
        <Lbl label={t.pbHotelName} className="md:col-span-2"><input dir="auto" className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Lbl>
        <Lbl label={t.pbDistance}><input dir="auto" className="field" placeholder={t.pbDistancePh} value={f.distance} onChange={(e) => setF({ ...f, distance: e.target.value })} /></Lbl>
        <Lbl label={t.pbBasis}><select className="field" value={f.rate_basis} onChange={(e) => setF({ ...f, rate_basis: e.target.value as RateBasis })}><option value="room">{t.pbPerRoom}</option><option value="person">{t.pbPerPerson}</option></select></Lbl>
        {ROOM_TYPES.map((r) => (
          <Lbl key={r} label={`${roomLabel(t, r)} (SAR)`}><NumberInput value={f.rates[r] ?? 0} step="5" label={roomLabel(t, r)} onChange={(v) => setF({ ...f, rates: { ...f.rates, [r]: v } })} /></Lbl>
        ))}
        <Lbl label={t.notesOpt} className="md:col-span-3"><input dir="auto" className="field" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Lbl>
        <div className="flex items-end gap-2">
          <Button variant="gold" disabled={busy} onClick={() => void save()} className="flex-1"><Save /> {f.id ? t.pbUpdate : t.pbHotelAdd}</Button>
          {f.id && <Button variant="ghost" onClick={() => setF(blank)} aria-label={t.close}><X /></Button>}
        </div>
      </div>

      {(["makkah", "madinah"] as const).map((city) => {
        const list = hotels.filter((h) => h.city === city);
        return (
          <div key={city} className="mt-5">
            <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{city === "makkah" ? t.pbMakkah : t.pbMadinah}</h4>
            {!list.length ? <p className="mt-2 text-sm text-muted-foreground">{t.pbNoHotels}</p> : (
              <div className="mt-2 overflow-x-auto rounded-md border border-border">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-muted/60 text-xs text-muted-foreground"><tr>
                    <th className="px-3 py-2 text-start">{t.pbHotel}</th>
                    {ROOM_TYPES.map((r) => <th key={r} className="px-3 py-2 text-end">{roomLabel(t, r)}</th>)}
                    <th className="px-3 py-2" />
                  </tr></thead>
                  <tbody className="divide-y divide-border">
                    {list.map((h) => (
                      <tr key={h.id}>
                        <td className="px-3 py-2"><span className="font-semibold">{h.name}</span><span className="block text-xs text-muted-foreground">{[h.distance, h.rate_basis === "room" ? t.pbPerRoom : t.pbPerPerson].filter(Boolean).join(" · ")}</span></td>
                        {ROOM_TYPES.map((r) => <td key={r} className="px-3 py-2 text-end tabular-nums">{h.rates[r] ? <bdi dir="ltr">{h.rates[r]}</bdi> : "—"}</td>)}
                        <td className="whitespace-nowrap px-3 py-2 text-end">
                          <Button variant="ghost" size="sm" onClick={() => setF({ id: h.id, city: h.city, name: h.name, distance: h.distance, rate_basis: h.rate_basis, rates: h.rates, notes: h.notes })}><Pencil /> {t.pbEdit}</Button>
                          <ArmedDelete label={t.del} onConfirm={() => void remove(h.id)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Tickets                                                             */
/* ------------------------------------------------------------------ */
type TicketSort = "newest" | "oldest" | "travel" | "profit";

export function TicketsTab({ data, accounts, reload }: { data: PackagesData | null; accounts: Accounts | null; reload: () => Promise<void> }) {
  const { t, lang } = useAdminI18n();
  const [editing, setEditing] = useState<TicketSale | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<TicketSort>("newest");
  const [chip, setChip] = useState<"all" | "soon" | "unpaid">("all");
  const [deleting, setDeleting] = useState<TicketSale | null>(null);
  useEffect(() => { if (editing) window.scrollTo({ top: 0, behavior: "smooth" }); }, [editing]);
  const ledgers = useLedgers(accounts);
  const billStatus = useMemo(() => {
    const m = new Map<string, BillStatus>();
    for (const l of ledgers) for (const s of l.bills) if (s.bill.ticket_id) m.set(s.bill.ticket_id, s.status);
    return m;
  }, [ledgers]);
  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const date = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString(locale) : "—");

  const q = query.trim().toLowerCase();
  const todayIso = today();
  const in14 = new Date(Date.now() + 14 * 86_400_000).toLocaleDateString("en-CA");
  const flyingSoon = (x: TicketSale) => !!x.travel_date && x.travel_date >= todayIso && x.travel_date <= in14;
  const agencyUnpaid = (x: TicketSale) => { const st = billStatus.get(x.id); return st === "unpaid" || st === "partly"; };
  const agencyName = (x: TicketSale) => accounts?.agencies.find((a) => a.id === x.agency_id)?.name ?? x.agency;
  const rows = data.tickets
    .filter((x) => chip === "all" || (chip === "soon" ? flyingSoon(x) : agencyUnpaid(x)))
    .filter((x) => (!from || x.purchase_date >= from) && (!to || x.purchase_date <= to))
    .filter((x) => !q || [x.customer_name, x.customer_phone, accounts?.agencies.find((a) => a.id === x.agency_id)?.name ?? x.agency, x.flight_from, x.flight_to, x.notes].some((v) => v.toLowerCase().includes(q)))
    .sort((a, b) => {
      switch (sort) {
        case "oldest": return (a.purchase_date + a.created_at).localeCompare(b.purchase_date + b.created_at);
        case "travel": return (a.travel_date ?? "9999").localeCompare(b.travel_date ?? "9999");
        case "profit": return (b.total_sell - b.total_buy) - (a.total_sell - a.total_buy);
        default: return (b.purchase_date + b.created_at).localeCompare(a.purchase_date + a.created_at);
      }
    });
  const sum = rows.reduce((s, x) => ({ n: s.n + x.tickets, sell: s.sell + x.total_sell, buy: s.buy + x.total_buy }), { n: 0, sell: 0, buy: 0 });

  async function remove(id: string) {
    const { error } = await getSupabase().from("tickets").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    await reload();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h2 className="font-display text-2xl">{t.tkTitle}</h2><p className="mt-1 text-sm text-muted-foreground">{t.tkHelp}</p></div>
        <Button variant={editing ? "outline" : "gold"} onClick={() => setEditing(editing ? null : "new")}>{editing ? <><X /> {t.close}</> : <><Plus /> {t.tkAdd}</>}</Button>
      </div>

      {editing && <TicketForm key={editing === "new" ? "new" : editing.id} ticket={editing === "new" ? null : editing} accounts={accounts} reload={reload} onDone={() => setEditing(null)} />}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[[t.tkCount, String(sum.n)], [t.tkTotalSell, pkr(sum.sell)], [t.tkTotalBuy, pkr(sum.buy)], [t.tkProfit, pkr(sum.sell - sum.buy)]].map(([label, value], i) => (
          <div key={label} className="rounded-lg border border-border bg-card p-4 shadow-sm">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className={`mt-0.5 text-lg font-bold tabular-nums ${i === 3 && sum.sell - sum.buy < 0 ? "text-destructive" : ""}`}><bdi dir="ltr">{value}</bdi></p>
          </div>
        ))}
      </div>

      <FilterChips label={t.filterLabel} value={chip} onChange={(v) => { setChip(v); if (v === "soon") setSort("travel"); }} chips={[
        { value: "all", label: t.filterAll, count: data.tickets.length },
        { value: "soon", label: t.tkFlyingSoon, count: data.tickets.filter(flyingSoon).length, tone: "gold" },
        { value: "unpaid", label: t.tkAgencyUnpaid, count: data.tickets.filter(agencyUnpaid).length, tone: "red" },
      ]} />

      <PhoneFilters active={!!(q || from || to || sort !== "newest")}>
        <div className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-sm md:grid-cols-[1fr_auto_auto_auto] md:items-end">
          <Lbl label={t.acAgSearch}><input type="search" dir="auto" className="field" placeholder={t.tkSearchPh} value={query} onChange={(e) => setQuery(e.target.value)} /></Lbl>
          <Lbl label={t.tkFrom}><input type="date" dir="ltr" className="field text-start" value={from} onChange={(e) => setFrom(e.target.value)} /></Lbl>
          <Lbl label={t.tkTo}><input type="date" dir="ltr" className="field text-start" value={to} onChange={(e) => setTo(e.target.value)} /></Lbl>
          <Lbl label={t.acAgSort}>
            <select className="field" value={sort} onChange={(e) => setSort(e.target.value as TicketSort)}>
              <option value="newest">{t.acSortNewest}</option><option value="oldest">{t.acSortOldest}</option>
              <option value="travel">{t.tkSortTravel}</option><option value="profit">{t.tkSortProfit}</option>
            </select>
          </Lbl>
        </div>
      </PhoneFilters>

      {deleting && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span>{fill(t.tkDeleteConfirm, { name: deleting.customer_name })}</span>
          <span className="flex gap-2"><Button variant="destructive" size="sm" onClick={() => { void remove(deleting.id); setDeleting(null); }}>{t.confirmDelete}</Button><Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>{t.close}</Button></span>
        </div>
      )}

      {!rows.length ? <Panel><p className="text-muted-foreground">{q || from || to || chip !== "all" ? t.acAgNoMatch : t.tkEmpty}</p></Panel> : <>
        {/* Computer: one table */}
        <div className="hidden overflow-x-auto rounded-xl border border-border bg-card shadow-sm md:block">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-start">{t.acCustomer}</th>
                <th className="px-3 py-3 text-start">{t.tkRoute}</th>
                <th className="px-3 py-3 text-start">{t.tkTravel}</th>
                <th className="px-3 py-3 text-end">{t.tkSellShort}</th>
                <th className="px-3 py-3 text-end">{t.tkBuyShort}</th>
                <th className="px-3 py-3 text-end">{t.tkProfit}</th>
                <th className="px-3 py-3 text-start">{t.tkAgency}</th>
                <th className="px-3 py-3"><span className="sr-only">{t.uiMore}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((x) => {
                const profit = x.total_sell - x.total_buy;
                const st = billStatus.get(x.id);
                return (
                  <tr key={x.id} className="align-top hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => setEditing(x)} className="cursor-pointer text-start font-semibold hover:underline">{x.customer_name}</button>
                      <span className="block text-xs text-muted-foreground">{fill(t.tkTicketsN, { n: x.tickets })}{x.customer_phone && <> · <bdi dir="ltr">{x.customer_phone}</bdi></>}</span>
                      {x.invoice_id && accounts && <span className="block text-xs text-muted-foreground">{fill(t.tkInBooking, { n: accounts.invoices.find((i) => i.id === x.invoice_id)?.number ?? "" })}</span>}
                    </td>
                    <td className="px-3 py-3"><bdi dir="auto">{x.flight_from || "?"} → {x.flight_to || "?"}</bdi></td>
                    <td className="whitespace-nowrap px-3 py-3">{date(x.travel_date)}{flyingSoon(x) && <span className="mt-0.5 block text-xs font-bold text-[#8a5a12]">{t.tkSoonLabel}</span>}<span className="block text-xs text-muted-foreground">{t.tkBought}: {date(x.purchase_date)}</span></td>
                    <td className="whitespace-nowrap px-3 py-3 text-end tabular-nums"><bdi dir="ltr" className="font-semibold">{pkr(x.total_sell)}</bdi><span className="block text-xs text-muted-foreground"><bdi dir="ltr">{x.tickets} × {pkr(x.sell_price)}</bdi></span></td>
                    <td className="whitespace-nowrap px-3 py-3 text-end tabular-nums"><bdi dir="ltr">{pkr(x.total_buy)}</bdi><span className="block text-xs text-muted-foreground"><bdi dir="ltr">{x.tickets} × {pkr(x.buy_price)}</bdi></span></td>
                    <td className={`whitespace-nowrap px-3 py-3 text-end font-semibold tabular-nums ${profit < 0 ? "text-destructive" : "text-success"}`}><bdi dir="ltr">{pkr(profit)}</bdi></td>
                    <td className="px-3 py-3">{agencyName(x) || <span className="text-xs font-semibold text-destructive">{t.tkNoAgencyShort}</span>}{st && <span className="mt-1 block"><BillStatusBadge status={st} /></span>}</td>
                    <td className="px-3 py-3 text-end"><MoreMenu size="icon" actions={[{ label: t.pbEdit, icon: <Pencil className="h-4 w-4" />, onSelect: () => setEditing(x) }, { label: t.del, icon: <Trash2 className="h-4 w-4" />, onSelect: () => setDeleting(x), danger: true }]} /></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-primary font-bold">
              <tr className="whitespace-nowrap"><td className="px-4 py-3" colSpan={3}>{fill(t.tkShown, { n: sum.n })}</td><td className="px-3 py-3 text-end"><bdi dir="ltr">{pkr(sum.sell)}</bdi></td><td className="px-3 py-3 text-end"><bdi dir="ltr">{pkr(sum.buy)}</bdi></td><td className="px-3 py-3 text-end text-success"><bdi dir="ltr">{pkr(sum.sell - sum.buy)}</bdi></td><td colSpan={2} /></tr>
            </tfoot>
          </table>
        </div>
        {/* Phone: short cards */}
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-sm md:hidden">
          {rows.map((x) => {
            const profit = x.total_sell - x.total_buy;
            const st = billStatus.get(x.id);
            return (
              <li key={x.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                <button type="button" onClick={() => setEditing(x)} className="min-w-0 flex-1 cursor-pointer text-start">
                  <span className="flex flex-wrap items-center gap-2 font-semibold">{x.customer_name}<span className="rounded-full bg-secondary/10 px-2 py-0.5 text-xs font-bold text-secondary">{fill(t.tkTicketsN, { n: x.tickets })}</span></span>
                  <span className="block text-xs text-muted-foreground"><bdi dir="auto">{x.flight_from || "?"} → {x.flight_to || "?"}</bdi> · {date(x.travel_date)}{flyingSoon(x) && <b className="text-[#8a5a12]"> · {t.tkSoonLabel}</b>}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"><span><bdi dir="ltr" className="font-semibold">{pkr(x.total_sell)}</bdi></span><span className={profit < 0 ? "text-destructive" : "text-success"}>{t.tkProfit} <bdi dir="ltr" className="font-semibold">{pkr(profit)}</bdi></span>{st && <BillStatusBadge status={st} />}</span>
                </button>
                <MoreMenu size="icon" actions={[{ label: t.pbEdit, icon: <Pencil className="h-4 w-4" />, onSelect: () => setEditing(x) }, { label: t.del, icon: <Trash2 className="h-4 w-4" />, onSelect: () => setDeleting(x), danger: true }]} />
              </li>
            );
          })}
        </ul>
      </>}
    </div>
  );
}

function TicketForm({ ticket, accounts, reload, onDone }: { ticket: TicketSale | null; accounts: Accounts | null; reload: () => Promise<void>; onDone: () => void }) {
  const { t } = useAdminI18n();
  const [f, setF] = useState({
    customer_name: ticket?.customer_name ?? "", customer_phone: ticket?.customer_phone ?? "", tickets: ticket?.tickets ?? 1,
    purchase_date: ticket?.purchase_date ?? today(), flight_from: ticket?.flight_from ?? "", flight_to: ticket?.flight_to ?? "",
    travel_date: ticket?.travel_date ?? "", sell_price: ticket?.sell_price ?? 0, agency_id: ticket?.agency_id ?? "", buy_price: ticket?.buy_price ?? 0, notes: ticket?.notes ?? "",
  });
  const [newAgency, setNewAgency] = useState({ name: "", kind: "ticketing" as AgencyKind });
  const agencies = [...(accounts?.agencies ?? [])].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "ticketing" ? -1 : 1));
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const totalSell = f.tickets * f.sell_price, totalBuy = f.tickets * f.buy_price;

  async function save() {
    if (!f.customer_name.trim()) { toast.error(t.acNeedName); return; }
    if (f.tickets < 1) { toast.error(t.tkNeedCount); return; }
    if (f.agency_id === "__new" && !newAgency.name.trim()) { toast.error(t.agNeedName); return; }
    setBusy(true);
    let agencyId: string | null = f.agency_id || null;
    if (agencyId === "__new") {
      agencyId = await createAgency({ name: newAgency.name, kind: newAgency.kind }, t);
      if (!agencyId) { setBusy(false); return; }
    }
    const agencyName = agencyId === null ? "" : (accounts?.agencies.find((a) => a.id === agencyId)?.name ?? newAgency.name.trim());
    const { agency_id: _ignored, ...rest } = f;
    const row = { ...rest, agency_id: agencyId, agency: agencyName, customer_name: f.customer_name.trim(), customer_phone: f.customer_phone.trim(), flight_from: f.flight_from.trim(), flight_to: f.flight_to.trim(), notes: f.notes.trim(), travel_date: f.travel_date || null, tickets: Math.floor(f.tickets) };
    const sb = getSupabase();
    const { error } = ticket ? await sb.from("tickets").update(row).eq("id", ticket.id) : await sb.from("tickets").insert(row);
    setBusy(false);
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return; }
    toast.success(t.tkSaved);
    await reload();
    onDone();
  }

  return (
    <Panel>
      <h3 className="font-display text-xl">{ticket ? t.tkEdit : t.tkAdd}</h3>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Lbl label={t.acCustomer}><input dir="auto" className="field" value={f.customer_name} onChange={(e) => set({ customer_name: e.target.value })} /></Lbl>
        <Lbl label={t.acPhone}><input dir="ltr" inputMode="tel" className="field text-start" value={f.customer_phone} onChange={(e) => set({ customer_phone: e.target.value })} /></Lbl>
        <Lbl label={t.tkNumber}><NumberInput value={f.tickets} label={t.tkNumber} onChange={(v) => set({ tickets: Math.max(0, Math.floor(v)) })} /></Lbl>
        <Lbl label={t.tkFlightFrom}><input dir="auto" className="field" placeholder={t.tkFromPh} value={f.flight_from} onChange={(e) => set({ flight_from: e.target.value })} /></Lbl>
        <Lbl label={t.tkFlightTo}><input dir="auto" className="field" placeholder={t.tkToPh} value={f.flight_to} onChange={(e) => set({ flight_to: e.target.value })} /></Lbl>
        <Lbl label={t.tkTravelDate}><input type="date" dir="ltr" className="field text-start" value={f.travel_date} onChange={(e) => set({ travel_date: e.target.value })} /></Lbl>
        <Lbl label={t.tkPurchaseDate}><input type="date" dir="ltr" className="field text-start" value={f.purchase_date} onChange={(e) => set({ purchase_date: e.target.value })} /></Lbl>
        <Lbl label={t.tkSellPrice}><NumberInput value={f.sell_price} step="100" label={t.tkSellPrice} onChange={(v) => set({ sell_price: v })} /></Lbl>
        <div className="self-end rounded-md bg-muted/60 p-3 text-sm"><span className="block text-muted-foreground">{t.tkTotalSellEach}</span><bdi dir="ltr" className="font-semibold">{f.tickets} × {pkr(f.sell_price)} = {pkr(totalSell)}</bdi></div>
        <Lbl label={t.tkSoldBy} hint={f.agency_id && f.agency_id !== "__new" ? t.tkOwedHint : undefined}>
          <select className="field" value={f.agency_id} onChange={(e) => set({ agency_id: e.target.value })}>
            <option value="">{t.tkAgencyNone}</option>
            {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}{a.kind === "package" ? ` (${t.agKindShort_package})` : ""}</option>)}
            <option value="__new">{t.tkAgencyNew}</option>
          </select>
        </Lbl>
        {f.agency_id === "__new" && (
          <div className="grid gap-2 rounded-md border border-dashed border-border p-3 md:col-span-2 sm:grid-cols-[1fr_auto]">
            <Lbl label={t.tkAgencyNewName}><input dir="auto" className="field" value={newAgency.name} onChange={(e) => setNewAgency({ ...newAgency, name: e.target.value })} /></Lbl>
            <Lbl label={t.agKind}><select className="field" value={newAgency.kind} onChange={(e) => setNewAgency({ ...newAgency, kind: e.target.value as AgencyKind })}><option value="ticketing">{t.agKind_ticketing}</option><option value="package">{t.agKind_package}</option></select></Lbl>
          </div>
        )}
        <Lbl label={t.tkBuyPrice}><NumberInput value={f.buy_price} step="100" label={t.tkBuyPrice} onChange={(v) => set({ buy_price: v })} /></Lbl>
        <div className="self-end rounded-md bg-muted/60 p-3 text-sm"><span className="block text-muted-foreground">{t.tkTotalBuyEach}</span><bdi dir="ltr" className="font-semibold">{f.tickets} × {pkr(f.buy_price)} = {pkr(totalBuy)}</bdi></div>
        <Lbl label={t.notesOpt} className="md:col-span-2"><input dir="auto" className="field" placeholder={t.tkNotesPh} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Lbl>
        <div className={`self-end rounded-md p-3 text-sm ${totalSell - totalBuy < 0 ? "bg-destructive/10" : "bg-success/10"}`}><span className="block text-muted-foreground">{t.tkProfit}</span><bdi dir="ltr" className="font-bold">{pkr(totalSell - totalBuy)}</bdi></div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>{t.close}</Button>
        <Button variant="gold" disabled={busy} onClick={() => void save()}><Save /> {busy ? t.acSaving : t.tkSave}</Button>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Customer approved a quote: record what we owe, create the invoice   */
/* ------------------------------------------------------------------ */
type TicketMode = "none" | "agency" | "ticket";

function ApprovePanel({ quote, data, accounts, reload, onClose }: { quote: PackageQuote; data: PackagesData; accounts: Accounts; reload: () => Promise<void>; onClose: () => void }) {
  const { t } = useAdminI18n();
  const inp = quote.inputs;
  const n = Math.max(1, quote.travellers);
  const packageAgencies = accounts.agencies.filter((a) => a.kind === "package");
  const [agencyId, setAgencyId] = useState(packageAgencies.length === 1 ? packageAgencies[0]!.id : "");
  const [riyal, setRiyal] = useState(inp.riyal_rate);
  const [mode, setMode] = useState<TicketMode>(inp.ticket_id ? "ticket" : inp.ticket_pkr > 0 ? "agency" : "none");
  const [ticketCost, setTicketCost] = useState(inp.ticket_pkr);
  const [ticketId, setTicketId] = useState(inp.ticket_id ?? "");
  const [makeInvoice, setMakeInvoice] = useState(true);
  const [group, setGroup] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);

  const b = calculatePackage({ ...inp, riyal_rate: riyal }, n);
  const hotelOwed = Math.round(b.subtotalSar * riyal * n);
  const ticketOwed = mode === "agency" ? Math.round(ticketCost * n) : 0;
  const sale = mode === "ticket" ? data.tickets.find((x) => x.id === ticketId) ?? null : null;
  const saleAgency = sale ? accounts.agencies.find((a) => a.id === sale.agency_id) ?? null : null;
  const agencyName = accounts.agencies.find((a) => a.id === agencyId)?.name ?? "";
  const title = quote.title || `${b.totalNights} ${t.pbDaysUmrah}`;
  const groupOptions = Array.from(new Set(accounts.invoices.map((i) => i.group_name.trim()).filter(Boolean))).sort();

  async function approve() {
    if (!agencyId && (hotelOwed > 0 || ticketOwed > 0)) { toast.error(t.paNeedAgency); return; }
    if (makeInvoice && !quote.customer_name.trim()) { toast.error(t.paNeedCustomer); return; }
    if (mode === "ticket" && !sale) { toast.error(t.paTicketPickNone); return; }
    setBusy(true);
    const stay = (label: string, h: HotelStay) => (h.nights ? `${label}: ${h.hotel_name || "hotel"} ${h.nights}N` : "");
    const desc = [quote.quote_number, quote.customer_name, stay("Makkah", inp.makkah), stay("Madinah", inp.madinah), "visa", `${n} person(s)`].filter(Boolean).join(" · ");
    const invoice = makeInvoice ? {
      customer_name: quote.customer_name.trim(), customer_phone: quote.customer_phone.trim(), group_name: group.trim(), due_date: due,
      items: [{ description: title, qty: n, unit_price: quote.per_person_pkr }], notes: `${t.paInvoiceNote} ${quote.quote_number}`,
    } : null;
    const { data: res, error } = await getSupabase().rpc("approve_quote", {
      p_quote_id: quote.id, p_agency_id: agencyId || null, p_riyal: riyal, p_hotel_amount: hotelOwed, p_hotel_desc: desc,
      p_ticket_mode: mode, p_ticket_amount: ticketOwed, p_ticket_id: mode === "ticket" ? ticketId || null : null, p_invoice: invoice,
    });
    setBusy(false);
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return; }
    const invNo = (res as { invoice_number?: string } | null)?.invoice_number;
    toast.success(invNo ? fill(t.paDoneInvoice, { n: invNo }) : t.paDone);
    await reload();
    onClose();
  }

  const M = ({ v }: { v: number }) => <bdi dir="ltr" className="font-semibold">{pkr(v)}</bdi>;
  return (
    <div id="approve-panel">
      <Panel className="border-2 border-success/40">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h3 className="flex items-center gap-2 font-display text-xl"><BadgeCheck className="h-5 w-5 text-success" aria-hidden="true" /> {t.paTitle}</h3>
            <p className="mt-1 text-sm text-muted-foreground"><bdi dir="ltr" className="font-mono">{quote.quote_number}</bdi> · {title}{quote.customer_name && <> · {quote.customer_name}</>} · {fill(t.pbPeople, { n })}</p>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.paHelp}</p></div>
          <Button variant="ghost" size="sm" onClick={onClose}><X /> {t.close}</Button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <Lbl label={t.paAgency} hint={!accounts.agencies.length ? t.agNeedAgencyFirst : undefined}>
            <select className="field" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
              <option value="">{t.agChoose}</option>
              {[...accounts.agencies].sort((a, c) => (a.kind === c.kind ? a.name.localeCompare(c.name) : a.kind === "package" ? -1 : 1)).map((a) => <option key={a.id} value={a.id}>{a.name}{a.kind === "ticketing" ? ` (${t.agKindShort_ticketing})` : ""}</option>)}
            </select>
          </Lbl>
          <Lbl label={t.paRiyal} hint={t.paRiyalHint}><NumberInput value={riyal} step="0.01" label={t.paRiyal} onChange={setRiyal} /></Lbl>
          <div className="self-end rounded-md bg-muted/60 p-3 text-sm">
            <span className="block text-muted-foreground">{t.paHotelOwed}</span>
            <M v={hotelOwed} />
            <span className="block text-xs text-muted-foreground"><bdi dir="ltr">{sar(b.subtotalSar)} × {riyal || 0} × {n}</bdi></span>
          </div>
        </div>

        <fieldset className="mt-5">
          <legend className="text-sm font-semibold">{t.paTicket}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {(["none", "agency", "ticket"] as const).map((m) => (
              <label key={m} className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${mode === m ? "border-secondary bg-secondary/5" : "border-border"}`}>
                <input type="radio" name="ticket-mode" className="mt-0.5" checked={mode === m} onChange={() => setMode(m)} />
                <span>{m === "none" ? t.paTicketNone : m === "agency" ? t.paTicketAgency : t.paTicketRecorded}</span>
              </label>
            ))}
          </div>
          {mode === "agency" && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Lbl label={t.paTicketCost} hint={t.paTicketCostHint}><NumberInput value={ticketCost} step="100" label={t.paTicketCost} onChange={setTicketCost} /></Lbl>
              <div className="self-end rounded-md bg-muted/60 p-3 text-sm"><span className="block text-muted-foreground">{fill(t.paOwedTo, { agency: agencyName || "…" })}</span><M v={ticketOwed} /> <bdi dir="ltr" className="text-xs text-muted-foreground">({pkr(ticketCost)} × {n})</bdi></div>
            </div>
          )}
          {mode === "ticket" && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Lbl label={t.paTicketPick}>
                <select className="field" value={ticketId} onChange={(e) => setTicketId(e.target.value)}>
                  <option value="">{t.paTicketPickNone}</option>
                  {data.tickets.slice(0, 300).map((x) => <option key={x.id} value={x.id}>{[x.customer_name, fill(t.tkTicketsN, { n: x.tickets }), [x.flight_from, x.flight_to].filter(Boolean).join(" → "), x.agency].filter(Boolean).join(" · ")}</option>)}
                </select>
              </Lbl>
              {sale && (
                <div className="self-end rounded-md bg-muted/60 p-3 text-sm">
                  {saleAgency
                    ? <><span className="block text-muted-foreground">{fill(t.paTicketOwedTo, { agency: saleAgency.name })}</span><M v={sale.total_buy} /></>
                    : <span className="font-semibold text-destructive">{t.paTicketNoAgency}</span>}
                </div>
              )}
            </div>
          )}
        </fieldset>

        <div className="mt-5 rounded-md border border-border p-4">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={makeInvoice} onChange={(e) => setMakeInvoice(e.target.checked)} /> {t.paInvoice}</label>
          {makeInvoice && <>
            <p className="mt-2 text-sm text-muted-foreground">{fill(t.paInvoiceLine, { title, n, price: pkr(quote.per_person_pkr), total: pkr(quote.per_person_pkr * n) })}</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Lbl label={t.acGroup}><input dir="auto" list="approve-groups" className="field" placeholder={t.acGroupPh} value={group} onChange={(e) => setGroup(e.target.value)} /><datalist id="approve-groups">{groupOptions.map((g) => <option key={g} value={g} />)}</datalist></Lbl>
              <Lbl label={t.acDue}><input type="date" dir="ltr" className="field text-start" value={due} onChange={(e) => setDue(e.target.value)} /></Lbl>
            </div>
          </>}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-primary p-4 text-primary-foreground">
          <span><span className="block text-sm text-primary-foreground/75">{t.paTotalOwed}</span><bdi dir="ltr" className="text-2xl font-bold">{pkr(hotelOwed + ticketOwed + (sale && saleAgency ? sale.total_buy : 0))}</bdi>
            {mode === "ticket" && sale && saleAgency && <span className="block text-xs text-primary-foreground/75">{fill(t.paSplit, { a: agencyName || "…", b: saleAgency.name })}</span>}</span>
          <Button variant="gold" disabled={busy} onClick={() => void approve()}><BadgeCheck /> {busy ? t.acSaving : t.paConfirm}</Button>
        </div>
      </Panel>
    </div>
  );
}

function ApprovedSummary({ quote, accounts, reload, onOpenAgency }: { quote: PackageQuote; accounts: Accounts; reload: () => Promise<void>; onOpenAgency?: (() => void) | undefined }) {
  const { t, lang } = useAdminI18n();
  const bills = accounts.bills.filter((b) => b.quote_id === quote.id);
  const billIds = new Set(bills.map((b) => b.id));
  const somePaid = accounts.allocations.some((a) => billIds.has(a.bill_id));
  const invoice = accounts.invoices.find((i) => i.id === quote.invoice_id) ?? null;
  const invPaid = invoice ? accounts.payments.filter((p) => p.invoice_id === invoice.id).reduce((s, p) => s + p.amount, 0) : 0;
  const [undoing, setUndoing] = useState(false);
  const [cancelInv, setCancelInv] = useState(!!invoice && !invoice.cancelled && invPaid === 0);
  const [busy, setBusy] = useState(false);
  const agency = (id: string) => accounts.agencies.find((a) => a.id === id)?.name ?? "";
  const locale = lang === "ur" ? "ur-PK" : "en-GB";

  async function undo() {
    setBusy(true);
    const sb = getSupabase();
    const del = await sb.from("agency_bills").delete().eq("quote_id", quote.id);
    if (del.error) { setBusy(false); toast.error(del.error.message); return; }
    const { error } = await sb.rpc("reset_quote_approval", { p_quote_id: quote.id, p_cancel_invoice: cancelInv });
    setBusy(false);
    if (error) { toast.error(error.message); await reload(); return; }
    toast.success(t.paUndone);
    await reload();
  }

  return (
    <div className="rounded-lg border-2 border-success/40 bg-success/5 p-4 text-sm">
      <p className="flex flex-wrap items-center gap-2 font-semibold"><BadgeCheck className="h-5 w-5 text-success" aria-hidden="true" /> {fill(t.paApprovedOn, { n: quote.quote_number, date: quote.approved_at ? new Date(quote.approved_at).toLocaleDateString(locale) : "" })}</p>
      <p className="mt-1 text-muted-foreground">{t.paLocked}</p>
      <ul className="mt-2 space-y-1">
        {bills.map((b) => <li key={b.id}>{fill(t.paOwedLine, { agency: agency(b.agency_id), amount: pkr(b.amount) })} <span className="text-muted-foreground">· <bdi dir="auto">{b.description}</bdi></span></li>)}
        {invoice && <li>{t.agInvoice}: <bdi dir="ltr" className="font-semibold">{invoice.number}</bdi>{invoice.cancelled && <> ({t.acSt_cancelled})</>}</li>}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {onOpenAgency && bills.length > 0 && <Button variant="outline" size="sm" onClick={onOpenAgency}>{t.paSeeAgency}</Button>}
        {!undoing ? <Button variant="ghost" size="sm" onClick={() => setUndoing(true)}><RotateCcw /> {t.paUndo}</Button> : (
          <span className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-background p-2">
            <span>{t.paUndoHelp}</span>
            {somePaid && <span className="font-semibold text-destructive">{t.paUndoPaid}</span>}
            {invoice && !invoice.cancelled && <label className="flex items-center gap-2"><input type="checkbox" checked={cancelInv} onChange={(e) => setCancelInv(e.target.checked)} /> {fill(t.paUndoCancelInv, { n: invoice.number })}</label>}
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => void undo()}>{t.paUndoConfirm}</Button>
            <Button variant="ghost" size="sm" onClick={() => setUndoing(false)}>{t.close}</Button>
          </span>
        )}
      </div>
    </div>
  );
}
