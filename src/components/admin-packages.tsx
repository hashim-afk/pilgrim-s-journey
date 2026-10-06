import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { BedDouble, Calculator, Copy, FilePlus2, Hotel, MessageCircle, Pencil, Plane, Plus, Save, Search, Ticket, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { fill, useAdminI18n, type AdminDict } from "@/lib/admin-i18n";
import { whatsappReplyUrl } from "@/lib/reply-templates";
import {
  ROOM_TYPES, calculatePackage, emptyPackage, normalisePackageInputs,
  type HotelStay, type PackageInputs, type RateBasis, type RoomType,
} from "@/lib/package-pricing";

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
};
export type TicketSale = {
  id: string; customer_name: string; customer_phone: string; tickets: number; purchase_date: string;
  flight_from: string; flight_to: string; travel_date: string | null; sell_price: number; total_sell: number;
  agency: string; buy_price: number; total_buy: number; notes: string; created_at: string;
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
      quotes: (q.data ?? []).map((r) => ({ ...r, inputs: normalisePackageInputs(r.inputs), per_person_pkr: num(r.per_person_pkr), total_pkr: num(r.total_pkr) }) as PackageQuote),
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
function Lbl({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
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
export function PackageBuilder({ data, reload, onInvoice }: { data: PackagesData | null; reload: () => Promise<void>; onInvoice: (q: QuoteToInvoice) => void }) {
  const { t, lang } = useAdminI18n();
  const [inp, setInp] = useState<PackageInputs>(emptyPackage);
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [travellers, setTravellers] = useState(1);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [showHotels, setShowHotels] = useState(false);
  const [msgLang, setMsgLang] = useState<"en" | "ur">(lang);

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
    setTravellers(q.travellers); setNotes(q.notes); setQuoteId(asCopy ? null : q.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function reset() {
    const rate = inp.riyal_rate, visa = inp.visa_sar;
    setInp({ ...emptyPackage(), riyal_rate: rate, visa_sar: visa }); setQuoteId(null);
    setTitle(""); setCustomer(""); setPhone(""); setTravellers(1); setNotes("");
  }

  async function save() {
    if (b.perPersonPkr <= 0) { toast.error(t.pbNeedPrice); return; }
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

  const summaryName = title.trim() || `${b.totalNights} ${t.pbDaysUmrah}`;
  const quoteText = buildQuoteMessage(msgLang, { title: summaryName, customer, travellers, inp, perPerson: b.perPersonPkr, total: b.totalPkr });
  const current = quoteId ? data.quotes.find((q) => q.id === quoteId) : null;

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
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowHotels((v) => !v)} aria-expanded={showHotels}><BedDouble /> {t.pbHotelRates}</Button>
          <Button variant="outline" onClick={reset}><Plus /> {t.pbNew}</Button>
        </div>
      </div>

      {showHotels && <HotelRates hotels={data.hotels} reload={reload} onClose={() => setShowHotels(false)} />}

      {current && <p className="rounded-md border border-accent/50 bg-accent/10 px-4 py-2 text-sm">{fill(t.pbEditing, { n: current.quote_number })}</p>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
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
            <h3 className="font-display text-lg">{t.pbQuoteDetails}</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Lbl label={t.pbQuoteTitle} className="sm:col-span-2"><input dir="auto" className="field" placeholder={t.pbQuoteTitlePh} value={title} onChange={(e) => setTitle(e.target.value)} /></Lbl>
              <Lbl label={t.acCustomer}><input dir="auto" className="field" value={customer} onChange={(e) => setCustomer(e.target.value)} /></Lbl>
              <Lbl label={t.acPhone}><input dir="ltr" inputMode="tel" className="field text-start" value={phone} onChange={(e) => setPhone(e.target.value)} /></Lbl>
              <Lbl label={t.pbTravellers}><NumberInput value={travellers} label={t.pbTravellers} onChange={(v) => setTravellers(Math.max(1, Math.floor(v) || 1))} /></Lbl>
              <Lbl label={t.notesOpt} className="sm:col-span-2"><textarea dir="auto" className="field min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} /></Lbl>
            </div>
          </Panel>
        </div>

        {/* Live result */}
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="overflow-hidden rounded-xl bg-primary text-primary-foreground shadow-md">
            <div className="p-5">
              <p className="flex items-center gap-2 text-sm text-primary-foreground/70"><Calculator className="h-4 w-4" aria-hidden="true" /> {t.pbResult}</p>
              <p className="mt-2 text-sm text-primary-foreground/70">{t.pbPerPersonLabel}</p>
              <p className="text-3xl font-bold tabular-nums"><bdi dir="ltr">{pkr(b.perPersonPkr)}</bdi></p>
              <p className="mt-1 text-sm text-primary-foreground/80">{fill(t.pbTotalFor, { n: travellers })}: <bdi dir="ltr" className="font-semibold">{pkr(b.totalPkr)}</bdi></p>
            </div>
            <dl dir="ltr" className="space-y-1.5 border-t border-primary-foreground/15 bg-primary-foreground/5 p-5 text-sm tabular-nums">
              <Row label={t.pbMakkah} value={sar(b.makkahSar)} />
              <Row label={t.pbMadinah} value={sar(b.madinahSar)} />
              <Row label={t.pbVisaShort} value={sar(b.visaSar)} />
              <Row label={t.pbSubtotalSar} value={sar(b.subtotalSar)} strong />
              <Row label={`× ${inp.riyal_rate || 0} (${t.pbRiyalShort})`} value={pkr(b.subtotalPkr)} />
              <Row label={`+ ${t.pbTicketShort}`} value={pkr(b.ticketPkr)} />
              {b.extraPkr > 0 && <Row label={`+ ${t.pbExtraShort}`} value={pkr(b.extraPkr)} />}
              <div className="mt-2 flex justify-between border-t border-primary-foreground/20 pt-2 text-base font-bold"><span>= {t.pbPerPersonShort}</span><span>{pkr(b.perPersonPkr)}</span></div>
            </dl>
            <p className="px-5 pb-4 pt-3 text-xs text-primary-foreground/60">{t.pbFormula}</p>
          </div>

          <div className="mt-4 grid gap-2">
            <Button variant="gold" disabled={busy} onClick={() => void save()}><Save /> {busy ? t.acSaving : quoteId ? t.pbUpdate : t.pbSave}</Button>
            <Button variant="outline" disabled={b.perPersonPkr <= 0} onClick={() => onInvoice({ customer_name: customer.trim(), customer_phone: phone.trim(), description: summaryName, qty: Math.max(1, travellers), unit_price: b.perPersonPkr })}><FilePlus2 /> {t.pbToInvoice}</Button>
            <div className="flex gap-2">
              <select aria-label={t.replyLanguage} className="field h-11 w-24" value={msgLang} onChange={(e) => setMsgLang(e.target.value as "en" | "ur")}><option value="en">EN</option><option value="ur">اردو</option></select>
              {phone.trim()
                ? <Button asChild variant="whatsapp" className="flex-1"><a href={whatsappReplyUrl(phone, quoteText)} target="_blank" rel="noreferrer"><MessageCircle /> {t.pbSendQuote}</a></Button>
                : <Button variant="outline" className="flex-1" disabled={b.perPersonPkr <= 0} onClick={() => { void navigator.clipboard?.writeText(quoteText).then(() => toast.success(t.pbCopied)); }}><Copy /> {t.pbCopyQuote}</Button>}
            </div>
          </div>
        </aside>
      </div>

      <SavedQuotes quotes={data.quotes} activeId={quoteId} onLoad={load} reload={reload} />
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

function SavedQuotes({ quotes, activeId, onLoad, reload }: { quotes: PackageQuote[]; activeId: string | null; onLoad: (q: PackageQuote, asCopy?: boolean) => void; reload: () => Promise<void> }) {
  const { t, lang } = useAdminI18n();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const rows = quotes.filter((x) => !q || [x.quote_number, x.title, x.customer_name, x.customer_phone, x.inputs.makkah.hotel_name, x.inputs.madinah.hotel_name].some((v) => v.toLowerCase().includes(q)));
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  async function remove(id: string) {
    const { error } = await getSupabase().from("package_quotes").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    await reload();
  }
  return (
    <Panel className="p-0">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border p-4">
        <h3 className="font-display text-xl">{t.pbSavedQuotes}</h3>
        <label className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" dir="auto" aria-label={t.pbSearchQuotes} placeholder={t.pbSearchQuotes} className="field ps-9" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {!rows.length ? <p className="p-5 text-muted-foreground">{t.pbNoQuotes}</p> : (
        <ul className="divide-y divide-border">
          {rows.map((x) => (
            <li key={x.id} className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm ${x.id === activeId ? "bg-accent/10" : ""}`}>
              <span className="min-w-0">
                <span className="block font-semibold"><bdi dir="ltr" className="font-mono text-xs text-muted-foreground">{x.quote_number}</bdi> {x.title || `${x.inputs.makkah.nights + x.inputs.madinah.nights} ${t.pbDaysUmrah}`}</span>
                <span className="block text-xs text-muted-foreground">
                  {new Date(x.created_at).toLocaleDateString(locale)}{x.customer_name && <> · {x.customer_name}</>} · {[x.inputs.makkah.hotel_name, x.inputs.madinah.hotel_name].filter(Boolean).join(" / ") || "—"} · {fill(t.pbPeople, { n: x.travellers })}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-end"><bdi dir="ltr" className="block font-semibold">{pkr(x.per_person_pkr)}</bdi><span className="block text-xs text-muted-foreground">{t.pbPerPersonShort}</span></span>
                <Button variant="outline" size="sm" onClick={() => onLoad(x)}><Pencil /> {t.pbOpen}</Button>
                <Button variant="ghost" size="sm" onClick={() => onLoad(x, true)}><Copy /> {t.pbDuplicate}</Button>
                <ArmedDelete label={t.del} onConfirm={() => void remove(x.id)} />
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
function HotelRates({ hotels, reload, onClose }: { hotels: HotelRate[]; reload: () => Promise<void>; onClose: () => void }) {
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
        <Button variant="ghost" size="sm" onClick={onClose}><X /> {t.close}</Button>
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

export function TicketsTab({ data, reload }: { data: PackagesData | null; reload: () => Promise<void> }) {
  const { t, lang } = useAdminI18n();
  const [editing, setEditing] = useState<TicketSale | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<TicketSort>("newest");
  const agencies = useMemo(() => Array.from(new Set((data?.tickets ?? []).map((x) => x.agency.trim()).filter(Boolean))).sort(), [data]);
  if (!data) return <p className="text-muted-foreground">{t.loading}</p>;
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const date = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString(locale) : "—");

  const q = query.trim().toLowerCase();
  const rows = data.tickets
    .filter((x) => (!from || x.purchase_date >= from) && (!to || x.purchase_date <= to))
    .filter((x) => !q || [x.customer_name, x.customer_phone, x.agency, x.flight_from, x.flight_to, x.notes].some((v) => v.toLowerCase().includes(q)))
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

      {editing && <TicketForm key={editing === "new" ? "new" : editing.id} ticket={editing === "new" ? null : editing} agencies={agencies} reload={reload} onDone={() => setEditing(null)} />}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[[t.tkCount, String(sum.n)], [t.tkTotalSell, pkr(sum.sell)], [t.tkTotalBuy, pkr(sum.buy)], [t.tkProfit, pkr(sum.sell - sum.buy)]].map(([label, value], i) => (
          <div key={label} className="rounded-lg border border-border bg-card p-4 shadow-sm">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className={`mt-0.5 text-lg font-bold tabular-nums ${i === 3 && sum.sell - sum.buy < 0 ? "text-destructive" : ""}`}><bdi dir="ltr">{value}</bdi></p>
          </div>
        ))}
      </div>

      <Panel className="p-0">
        <div className="grid gap-3 border-b border-border p-4 md:grid-cols-[1fr_auto_auto_auto] md:items-end">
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
        {!rows.length ? <p className="p-5 text-muted-foreground">{q || from || to ? t.acAgNoMatch : t.tkEmpty}</p> : (
          <ul className="divide-y divide-border">
            {rows.map((x) => {
              const profit = x.total_sell - x.total_buy;
              return (
                <li key={x.id} className="grid gap-3 px-5 py-4 text-sm md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      <Ticket className="h-4 w-4 text-secondary" aria-hidden="true" /> {x.customer_name}
                      <span className="rounded-full bg-secondary/10 px-2 py-0.5 text-xs font-bold text-secondary">{fill(t.tkTicketsN, { n: x.tickets })}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {(x.flight_from || x.flight_to) && <><bdi dir="auto">{x.flight_from || "?"} → {x.flight_to || "?"}</bdi> · </>}
                      {t.tkTravel}: {date(x.travel_date)} · {t.tkBought}: {date(x.purchase_date)}
                      {x.customer_phone && <> · <bdi dir="ltr">{x.customer_phone}</bdi></>}
                    </p>
                    {x.agency && <p className="text-xs text-muted-foreground">{t.tkAgency}: {x.agency}</p>}
                  </div>
                  <dl className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                    <div><dt className="text-muted-foreground">{t.tkSellShort}</dt><dd><bdi dir="ltr" className="font-semibold">{pkr(x.total_sell)}</bdi></dd><dd className="text-muted-foreground"><bdi dir="ltr">{x.tickets} × {pkr(x.sell_price)}</bdi></dd></div>
                    <div><dt className="text-muted-foreground">{t.tkBuyShort}</dt><dd><bdi dir="ltr" className="font-semibold">{pkr(x.total_buy)}</bdi></dd><dd className="text-muted-foreground"><bdi dir="ltr">{x.tickets} × {pkr(x.buy_price)}</bdi></dd></div>
                    <div><dt className="text-muted-foreground">{t.tkProfit}</dt><dd><bdi dir="ltr" className={`font-semibold ${profit < 0 ? "text-destructive" : "text-success"}`}>{pkr(profit)}</bdi></dd></div>
                  </dl>
                  <div className="flex flex-wrap items-center gap-1 md:justify-end">
                    <Button variant="outline" size="sm" onClick={() => setEditing(x)}><Pencil /> {t.pbEdit}</Button>
                    <ArmedDelete label={t.del} onConfirm={() => void remove(x.id)} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function TicketForm({ ticket, agencies, reload, onDone }: { ticket: TicketSale | null; agencies: string[]; reload: () => Promise<void>; onDone: () => void }) {
  const { t } = useAdminI18n();
  const [f, setF] = useState({
    customer_name: ticket?.customer_name ?? "", customer_phone: ticket?.customer_phone ?? "", tickets: ticket?.tickets ?? 1,
    purchase_date: ticket?.purchase_date ?? today(), flight_from: ticket?.flight_from ?? "", flight_to: ticket?.flight_to ?? "",
    travel_date: ticket?.travel_date ?? "", sell_price: ticket?.sell_price ?? 0, agency: ticket?.agency ?? "", buy_price: ticket?.buy_price ?? 0, notes: ticket?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const totalSell = f.tickets * f.sell_price, totalBuy = f.tickets * f.buy_price;

  async function save() {
    if (!f.customer_name.trim()) { toast.error(t.acNeedName); return; }
    if (f.tickets < 1) { toast.error(t.tkNeedCount); return; }
    setBusy(true);
    const row = { ...f, customer_name: f.customer_name.trim(), customer_phone: f.customer_phone.trim(), flight_from: f.flight_from.trim(), flight_to: f.flight_to.trim(), agency: f.agency.trim(), notes: f.notes.trim(), travel_date: f.travel_date || null, tickets: Math.floor(f.tickets) };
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
        <Lbl label={t.tkSoldBy}><input dir="auto" list="ticket-agencies" className="field" placeholder={t.tkSoldByPh} value={f.agency} onChange={(e) => set({ agency: e.target.value })} /><datalist id="ticket-agencies">{agencies.map((a) => <option key={a} value={a} />)}</datalist></Lbl>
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
