import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, LogOut, MessageCircle, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { toast, Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GALLERY_BUCKET, getSupabase } from "@/lib/supabase";
import { defaultContent, mergeContent, type ContentKey, type SiteContent } from "@/lib/content";
import type { Departure, DepartureStatus, Localized } from "@/lib/site-data";
import logo from "@/assets/logo.png";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Admin | Karwan-e-Hasnat" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: AdminPage,
});

/* ------------------------------------------------------------------ */
/* Shell: login → admin check → dashboard                              */
/* ------------------------------------------------------------------ */
function AdminPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setIsAdmin(null); return; }
    getSupabase().rpc("is_admin").then(({ data, error }) => setIsAdmin(!error && data === true));
  }, [session]);

  return (
    <div dir="ltr" lang="en" className="min-h-screen bg-muted/40 font-sans text-foreground">
      <Toaster position="top-center" richColors />
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3">
            <img src={logo} alt="" className="h-10 w-10 object-contain" />
            <div className="leading-tight"><p className="font-display text-lg text-primary">Karwan-e-Hasnat</p><p className="text-xs text-muted-foreground">Website admin</p></div>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm"><Link to="/" target="_blank"><ExternalLink /> View site</Link></Button>
            {session && <Button variant="ghost" size="sm" onClick={() => getSupabase().auth.signOut()}><LogOut /> Sign out</Button>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        {!ready ? <p className="text-muted-foreground">Loading…</p>
          : !session ? <LoginForm />
          : isAdmin === null ? <p className="text-muted-foreground">Checking access…</p>
          : !isAdmin ? <Card><h1 className="font-display text-2xl">No admin access</h1><p className="mt-2 text-muted-foreground">You are signed in as {session.user.email}, but this account is not on the admin list.</p></Card>
          : <Dashboard />}
      </main>
    </div>
  );
}

function LoginForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true); setError("");
    const { error } = await getSupabase().auth.signInWithPassword({ email: String(data.get("email")).trim(), password: String(data.get("password")) });
    setBusy(false);
    if (error) setError(error.message === "Invalid login credentials" ? "That email and password don't match. Check them and try again." : error.message);
  }

  return (
    <Card className="mx-auto max-w-md">
      <h1 className="font-display text-2xl">Sign in</h1>
      <p className="mt-1 text-sm text-muted-foreground">Admin access for Karwan-e-Hasnat staff.</p>
      <form onSubmit={submit} className="mt-6 grid gap-4">
        <Field label="Email"><input id="admin-email" name="email" type="email" autoComplete="email" required className="field" /></Field>
        <Field label="Password"><input id="admin-password" name="password" type="password" autoComplete="current-password" required className="field" /></Field>
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" variant="navy" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */
function Dashboard() {
  const [content, setContent] = useState<SiteContent | null>(null);
  const [savedAt, setSavedAt] = useState<Partial<Record<ContentKey, string>>>({});

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().from("site_content").select("key,value,updated_at");
    if (error) { toast.error(`Could not load content: ${error.message}`); setContent(defaultContent); return; }
    setContent(mergeContent(data ?? []));
    setSavedAt(Object.fromEntries((data ?? []).map((r) => [r.key, r.updated_at])));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save<K extends ContentKey>(key: K, value: SiteContent[K]) {
    const { error } = await getSupabase().from("site_content").upsert({ key, value }, { onConflict: "key" });
    if (error) { toast.error(`Not saved: ${error.message}`); return false; }
    setContent((c) => (c ? { ...c, [key]: value } : c));
    setSavedAt((s) => ({ ...s, [key]: new Date().toISOString() }));
    toast.success("Saved. The website shows the change on the next page load.");
    return true;
  }

  if (!content) return <p className="text-muted-foreground">Loading content…</p>;

  const tabs: Array<[string, string]> = [["enquiries", "Enquiries"], ["packages", "Packages"], ["departures", "Departures"], ["estimator", "Prices & estimator"], ["payment", "Payment details"], ["gallery", "Gallery"]];
  const stamp = (key: ContentKey) => savedAt[key] ? `Last saved ${new Date(savedAt[key]!).toLocaleString()}` : "Showing the built-in defaults (never saved)";

  return (
    <Tabs defaultValue="enquiries">
      <TabsList className="mb-6 flex h-auto w-full flex-wrap justify-start gap-1 bg-background p-1">
        {tabs.map(([v, label]) => <TabsTrigger key={v} value={v} className="min-h-10">{label}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="enquiries"><Enquiries /></TabsContent>
      <TabsContent value="packages"><PackagesEditor value={content.packages} note={stamp("packages")} onSave={(v) => save("packages", v)} /></TabsContent>
      <TabsContent value="departures"><DeparturesEditor value={content.departures} note={stamp("departures")} onSave={(v) => save("departures", v)} /></TabsContent>
      <TabsContent value="estimator"><EstimatorEditor value={content.estimator} note={stamp("estimator")} onSave={(v) => save("estimator", v)} /></TabsContent>
      <TabsContent value="payment"><PaymentEditor value={content.payment} note={stamp("payment")} onSave={(v) => save("payment", v)} /></TabsContent>
      <TabsContent value="gallery"><GalleryEditor value={content.gallery} note={stamp("gallery")} onSave={(v) => save("gallery", v)} /></TabsContent>
    </Tabs>
  );
}

/* ------------------------------------------------------------------ */
/* Enquiries                                                           */
/* ------------------------------------------------------------------ */
type Enquiry = { id: string; created_at: string; name: string; phone: string; package: string | null; travellers: number | null; preferred_month: string | null; message: string | null; language: string | null; status: string; admin_note: string | null };
const ENQUIRY_STATUSES = ["new", "contacted", "booked", "closed"] as const;

function waNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("92")) return digits;
  if (digits.startsWith("0")) return `92${digits.slice(1)}`;
  return digits;
}

function Enquiries() {
  const [rows, setRows] = useState<Enquiry[] | null>(null);
  const [filter, setFilter] = useState<string>("open");

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().from("enquiries").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) { toast.error(error.message); setRows([]); return; }
    setRows(data as Enquiry[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function update(id: string, patch: Partial<Enquiry>) {
    const { error } = await getSupabase().from("enquiries").update(patch).eq("id", id);
    if (error) { toast.error(error.message); return; }
    setRows((r) => r?.map((x) => (x.id === id ? { ...x, ...patch } : x)) ?? r);
  }
  async function remove(id: string) {
    const { error } = await getSupabase().from("enquiries").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    setRows((r) => r?.filter((x) => x.id !== id) ?? r);
    toast.success("Enquiry deleted.");
  }

  if (!rows) return <p className="text-muted-foreground">Loading enquiries…</p>;
  const visible = rows.filter((r) => filter === "all" || (filter === "open" ? r.status === "new" || r.status === "contacted" : r.status === filter));
  const counts = Object.fromEntries(ENQUIRY_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-display text-2xl">Enquiries</h2><p className="text-sm text-muted-foreground">Every message sent from the website's contact form. New: {counts["new"]}, contacted: {counts["contacted"]}, booked: {counts["booked"]}.</p></div>
        <div className="flex items-center gap-2">
          <select aria-label="Filter enquiries" className="field h-10 py-0" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="open">Open (new + contacted)</option><option value="all">All</option>
            {ENQUIRY_STATUSES.map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>)}
          </select>
          <Button variant="outline" size="sm" onClick={() => void load()}><RefreshCw /> Refresh</Button>
        </div>
      </div>
      {!visible.length ? <Card><p className="text-muted-foreground">No enquiries here yet. They appear as soon as someone sends the contact form.</p></Card> : visible.map((r) => (
        <Card key={r.id} className={r.status === "new" ? "border-accent" : ""}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold">{r.name} <span className="font-normal text-muted-foreground">· {r.phone}</span></p>
              <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}{r.language === "ur" ? " · sent in Urdu" : ""}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Status" className="field h-9 w-auto py-0 text-sm" value={r.status} onChange={(e) => void update(r.id, { status: e.target.value })}>
                {ENQUIRY_STATUSES.map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>)}
              </select>
              <Button asChild variant="whatsapp" size="sm"><a href={`https://wa.me/${waNumber(r.phone)}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>
              <ConfirmDelete onConfirm={() => void remove(r.id)} />
            </div>
          </div>
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
            <div><dt className="inline text-muted-foreground">Package: </dt><dd className="inline">{r.package || "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Travellers: </dt><dd className="inline">{r.travellers ?? "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Month: </dt><dd className="inline">{r.preferred_month || "—"}</dd></div>
          </dl>
          {r.message && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{r.message}</p>}
          <NoteField initial={r.admin_note ?? ""} onSave={(admin_note) => update(r.id, { admin_note: admin_note || null })} />
        </Card>
      ))}
    </div>
  );
}

function NoteField({ initial, onSave }: { initial: string; onSave: (v: string) => Promise<void> }) {
  const [v, setV] = useState(initial);
  return (
    <div className="mt-3 flex gap-2">
      <input aria-label="Private note" className="field h-9 py-0 text-sm" placeholder="Private note (only visible here)" value={v} onChange={(e) => setV(e.target.value)} />
      <Button variant="outline" size="sm" disabled={v === initial} onClick={() => void onSave(v.trim())}>Save note</Button>
    </div>
  );
}

function ConfirmDelete({ onConfirm, label = "Delete" }: { onConfirm: () => void; label?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); }, [armed]);
  return armed
    ? <Button variant="destructive" size="sm" onClick={onConfirm}>Click again to confirm</Button>
    : <Button variant="ghost" size="sm" onClick={() => setArmed(true)} aria-label={label}><Trash2 /> {label}</Button>;
}

/* ------------------------------------------------------------------ */
/* Packages                                                            */
/* ------------------------------------------------------------------ */
function PackagesEditor({ value, note, onSave }: EditorProps<SiteContent["packages"]>) {
  const [items, setItems] = useDraft(value);
  const set = (i: number, patch: Patch<SiteContent["packages"][number]>) => setItems(items.map((p, j) => (j === i ? applyPatch(p, patch) : p)));

  return (
    <EditorFrame title="Packages" help="Change names, prices and what each package includes. Write each feature on its own line, in the same order in English and Urdu." note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}>
      {items.map((p, i) => (
        <Card key={p.id}>
          <h3 className="font-display text-xl">{p.name.en || p.id}</h3>
          <div className="mt-4 grid gap-4">
            <Bilingual label="Name" value={p.name} onChange={(name) => set(i, { name })} />
            <Bilingual label="Duration" value={p.duration} onChange={(duration) => set(i, { duration })} />
            <Bilingual label="Price (e.g. PKR 3,25,000 per person, or Price on enquiry)" value={p.price} onChange={(price) => set(i, { price })} />
            <Bilingual label="Badge (optional, e.g. Most requested)" value={p.badge ?? { en: "", ur: "" }} onChange={(badge) => set(i, { badge: badge.en || badge.ur ? badge : undefined })} />
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={!!p.featured} onChange={(e) => set(i, { featured: e.target.checked })} /> Highlight this package</label>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Features — English (one per line)"><textarea className="field min-h-32" value={p.features.map((f) => f.en).join("\n")} onChange={(e) => set(i, { features: linesToFeatures(e.target.value, p.features.map((f) => f.ur).join("\n")) })} /></Field>
              <Field label="Features — Urdu (one per line)"><textarea dir="rtl" className="field min-h-32 font-urdu" value={p.features.map((f) => f.ur).join("\n")} onChange={(e) => set(i, { features: linesToFeatures(p.features.map((f) => f.en).join("\n"), e.target.value) })} /></Field>
            </div>
          </div>
        </Card>
      ))}
    </EditorFrame>
  );
}

function linesToFeatures(en: string, ur: string): Localized[] {
  const a = en.split("\n"), b = ur.split("\n");
  const n = Math.max(a.length, b.length);
  return Array.from({ length: n }, (_, i) => ({ en: a[i] ?? "", ur: b[i] ?? "" }));
}

/* ------------------------------------------------------------------ */
/* Departures                                                          */
/* ------------------------------------------------------------------ */
const STATUSES: DepartureStatus[] = ["Booking open", "Few seats left", "Full", "Dates to be announced"];
const blankDeparture = (): Departure => ({
  name: { en: "New group", ur: "" }, season: { en: "", ur: "" }, approxMonth: { en: "", ur: "" },
  durations: [15, 21], departureCity: { en: "Islamabad or Lahore", ur: "اسلام آباد یا لاہور" }, status: "Dates to be announced",
});

function DeparturesEditor({ value, note, onSave }: EditorProps<Departure[]>) {
  const [items, setItems] = useDraft(value);
  const set = (i: number, patch: Patch<Departure>) => setItems(items.map((d, j) => (j === i ? applyPatch(d, patch) : d)));
  const move = (i: number, by: number) => { const j = i + by; if (j < 0 || j >= items.length) return; const next = [...items]; [next[i], next[j]] = [next[j]!, next[i]!]; setItems(next); };

  return (
    <EditorFrame title="Upcoming departures" help="The first three groups appear on the Home page. Fill in the exact date and seats only once they are confirmed; leave them empty to show the approximate month." note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      extra={<Button variant="outline" onClick={() => setItems([...items, blankDeparture()])}><Plus /> Add group</Button>}>
      {!items.length && <Card><p className="text-muted-foreground">No groups listed. Visitors will see a "dates coming soon" message.</p></Card>}
      {items.map((d, i) => (
        <Card key={i}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl">{i + 1}. {d.name.en || "Untitled group"}</h3>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><ArrowUp /></Button>
              <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Move down"><ArrowDown /></Button>
              <ConfirmDelete label="Remove" onConfirm={() => setItems(items.filter((_, j) => j !== i))} />
            </div>
          </div>
          <div className="mt-4 grid gap-4">
            <Bilingual label="Group name" value={d.name} onChange={(name) => set(i, { name })} />
            <Bilingual label="Approximate month" value={d.approxMonth} onChange={(approxMonth) => set(i, { approxMonth })} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Status"><select className="field" value={d.status} onChange={(e) => set(i, { status: e.target.value as DepartureStatus })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></Field>
              <Field label="Exact date (optional)"><input className="field" placeholder="e.g. 14 December 2026" value={d.exactDate ?? ""} onChange={(e) => set(i, { exactDate: e.target.value || undefined })} /></Field>
              <Field label="Seats left (optional)"><input className="field" type="number" min={0} value={d.seatsLeft ?? ""} onChange={(e) => set(i, { seatsLeft: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)) })} /></Field>
              <Field label="Durations in days"><input className="field" placeholder="15, 21" value={d.durations.join(", ")} onChange={(e) => set(i, { durations: e.target.value.split(",").map((x) => Number(x.trim())).filter((x) => x > 0) })} /></Field>
            </div>
            <Bilingual label="Departure city" value={d.departureCity} onChange={(departureCity) => set(i, { departureCity })} />
            <Bilingual label="Season (optional)" value={d.season} onChange={(season) => set(i, { season })} />
            <Bilingual label="Note (optional)" value={d.note ?? { en: "", ur: "" }} onChange={(n) => set(i, { note: n.en || n.ur ? n : undefined })} />
          </div>
        </Card>
      ))}
    </EditorFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Estimator                                                           */
/* ------------------------------------------------------------------ */
function EstimatorEditor({ value, note, onSave }: EditorProps<SiteContent["estimator"]>) {
  const [est, setEst] = useDraft(value);
  type Group = "baseRates" | "hotelMultiplier" | "roomMultiplier" | "seasonMultiplier";
  const setIn = (group: Group, key: string, raw: string) => {
    const n = raw === "" ? null : Number(raw);
    setEst({ ...est, [group]: { ...est[group], [key]: n === null || Number.isFinite(n) ? n : null } });
  };
  const num = (group: Group, key: string, label: string, hint?: string) => (
    <Field label={label} hint={hint}><input className="field" type="number" min={0} step="any" value={(est[group] as Record<string, number | null>)[key] ?? ""} onChange={(e) => setIn(group, key, e.target.value)} /></Field>
  );

  return (
    <EditorFrame title="Prices & cost estimator" help="Base rates are the price per person for a double room in a close hotel in a normal season. Adjustments multiply that price: 1 = same, 0.9 = 10% cheaper, 1.25 = 25% more. If any value a visitor needs is empty, they are asked to request a quote on WhatsApp instead of seeing a number." note={note} dirty={est !== value} onSave={() => onSave(est)} onReset={() => setEst(value)}>
      <Card><h3 className="font-display text-xl">Base rate per person ({est.currency})</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("baseRates", "standard", "Standard Umrah (15 days)")}{num("baseRates", "extended", "Extended Umrah (21 days)")}{num("baseRates", "family", "Family or private group")}
      </div></Card>
      <Card><h3 className="font-display text-xl">Hotel distance</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("hotelMultiplier", "close", "Close (under 5 min)", "Usually 1")}{num("hotelMultiplier", "walking", "Walking (10–15 min)")}{num("hotelMultiplier", "shuttle", "Shuttle bus")}
      </div></Card>
      <Card><h3 className="font-display text-xl">Room sharing</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("roomMultiplier", "double", "Double", "Usually 1")}{num("roomMultiplier", "triple", "Triple")}{num("roomMultiplier", "quad", "Quad")}
      </div></Card>
      <Card><h3 className="font-display text-xl">Season</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("seasonMultiplier", "normal", "Normal", "Usually 1")}{num("seasonMultiplier", "ramadan", "Ramadan")}{num("seasonMultiplier", "winter", "Winter holidays")}
      </div></Card>
      <Card><div className="grid gap-4 sm:grid-cols-2">
        <Field label="Currency"><input className="field" value={est.currency} onChange={(e) => setEst({ ...est, currency: e.target.value })} /></Field>
        <Field label="Range shown around the estimate" hint="0.08 shows ±8%"><input className="field" type="number" min={0} max={0.5} step="0.01" value={est.rangeSpread} onChange={(e) => setEst({ ...est, rangeSpread: Math.min(0.5, Math.max(0, Number(e.target.value) || 0)) })} /></Field>
      </div></Card>
    </EditorFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Payment                                                             */
/* ------------------------------------------------------------------ */
const PAYMENT_FIELDS: Array<[keyof Omit<SiteContent["payment"], "instalmentNote">, string]> = [
  ["bankName", "Bank name"], ["accountTitle", "Account title"], ["accountNumber", "Account number"], ["iban", "IBAN"], ["jazzCash", "JazzCash number"], ["easypaisa", "Easypaisa number"],
];

function PaymentEditor({ value, note, onSave }: EditorProps<SiteContent["payment"]>) {
  const [pay, setPay] = useDraft(value);
  return (
    <EditorFrame title="Payment details" help="Only enter verified accounts in the agency's name. Empty fields are hidden; if every field is empty, visitors are asked to request details on WhatsApp." note={note} dirty={pay !== value} onSave={() => onSave(pay)} onReset={() => setPay(value)}>
      <Card><div className="grid gap-4 sm:grid-cols-2">
        {PAYMENT_FIELDS.map(([key, label]) => <Field key={key} label={label}><input className="field" value={pay[key]} onChange={(e) => setPay({ ...pay, [key]: e.target.value })} /></Field>)}
      </div></Card>
      <Card><Bilingual label="Instalment note (optional)" value={pay.instalmentNote} onChange={(instalmentNote) => setPay({ ...pay, instalmentNote })} /></Card>
    </EditorFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Gallery                                                             */
/* ------------------------------------------------------------------ */
function GalleryEditor({ value, note, onSave }: EditorProps<SiteContent["gallery"]>) {
  const [items, setItems] = useDraft(value);
  const [uploading, setUploading] = useState(false);
  const set = (i: number, patch: Partial<SiteContent["gallery"][number]>) => setItems(items.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    const supabase = getSupabase();
    const added: SiteContent["gallery"] = [];
    for (const file of Array.from(files)) {
      if (file.size > 8 * 1024 * 1024) { toast.error(`${file.name} is larger than 8 MB.`); continue; }
      const safe = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(-60);
      const path = `${Date.now()}-${safe}`;
      const { error } = await supabase.storage.from(GALLERY_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (error) { toast.error(`${file.name}: ${error.message}`); continue; }
      const { data } = supabase.storage.from(GALLERY_BUCKET).getPublicUrl(path);
      added.push({ src: data.publicUrl, caption: { en: "", ur: "" }, season: "" });
    }
    setUploading(false);
    if (added.length) { setItems([...items, ...added]); toast.success(`${added.length} photo(s) uploaded. Add captions, then press Save to publish.`); }
  }

  async function removeAt(i: number) {
    const item = items[i];
    if (!item) return;
    const marker = `/storage/v1/object/public/${GALLERY_BUCKET}/`;
    const idx = item.src.indexOf(marker);
    if (idx >= 0) await getSupabase().storage.from(GALLERY_BUCKET).remove([decodeURIComponent(item.src.slice(idx + marker.length))]);
    setItems(items.filter((_, j) => j !== i));
  }
  const move = (i: number, by: number) => { const j = i + by; if (j < 0 || j >= items.length) return; const next = [...items]; [next[i], next[j]] = [next[j]!, next[i]!]; setItems(next); };

  return (
    <EditorFrame title="Gallery" help="Upload real photos from your own groups only (JPG, PNG or WebP, up to 8 MB each). New photos appear on the site after you press Save." note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      extra={<label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-5 text-sm font-medium shadow-sm hover:bg-accent"><ImagePlus className="h-4 w-4" /> {uploading ? "Uploading…" : "Upload photos"}<input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={uploading} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} /></label>}>
      {!items.length && <Card><p className="text-muted-foreground">No photos yet. Visitors see a "coming soon" message with your Facebook link.</p></Card>}
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((g, i) => (
          <Card key={g.src} className="flex gap-4">
            <img src={g.src} alt="" className="h-28 w-28 shrink-0 rounded-md object-cover" />
            <div className="grid min-w-0 flex-1 gap-2">
              <input className="field h-9 py-0 text-sm" placeholder="Caption (English)" value={g.caption.en} onChange={(e) => set(i, { caption: { ...g.caption, en: e.target.value } })} />
              <input dir="rtl" className="field h-9 py-0 text-sm font-urdu" placeholder="کیپشن (اردو)" value={g.caption.ur} onChange={(e) => set(i, { caption: { ...g.caption, ur: e.target.value } })} />
              <input className="field h-9 py-0 text-sm" placeholder="Season, e.g. Ramadan 2026" value={g.season} onChange={(e) => set(i, { season: e.target.value })} />
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move earlier"><ArrowUp /></Button>
                <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Move later"><ArrowDown /></Button>
                <ConfirmDelete label="Remove" onConfirm={() => void removeAt(i)} />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </EditorFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */
/** Partial update where `undefined` means "remove this optional field". */
type Patch<T> = { [K in keyof T]?: T[K] | undefined };
function applyPatch<T extends object>(base: T, patch: Patch<T>): T {
  const out = { ...base, ...patch } as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as T;
}

type EditorProps<T> = { value: T; note: string; onSave: (v: T) => Promise<boolean> };

/** Local editable copy that resets when the saved value changes. */
function useDraft<T>(value: T): [T, (v: T) => void] {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return [draft, setDraft];
}

function EditorFrame({ title, help, note, dirty, onSave, onReset, extra, children }: { title: string; help: string; note: string; dirty: boolean; onSave: () => Promise<boolean>; onReset: () => void; extra?: ReactNode; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h2 className="font-display text-2xl">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{help}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></div>
        {extra}
      </div>
      {children}
      <div className="sticky bottom-4 z-10 flex items-center justify-end gap-2 rounded-lg border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
        <span className="me-auto text-sm text-muted-foreground">{dirty ? "You have unsaved changes." : "All changes saved."}</span>
        <Button variant="ghost" disabled={!dirty || busy} onClick={onReset}>Undo changes</Button>
        <Button variant="gold" disabled={!dirty || busy} onClick={async () => { setBusy(true); await onSave(); setBusy(false); }}><Save /> {busy ? "Saving…" : "Save & publish"}</Button>
      </div>
    </div>
  );
}

function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-lg border border-border bg-background p-5 shadow-sm ${className}`}>{children}</div>;
}

function Field({ label, hint, children }: { label: string; hint?: string | undefined; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-semibold">{label}{children}{hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}</label>;
}

function Bilingual({ label, value, onChange }: { label: string; value: Localized; onChange: (v: Localized) => void }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Field label={`${label} — English`}><input className="field" value={value.en} onChange={(e) => onChange({ ...value, en: e.target.value })} /></Field>
      <Field label={`${label} — Urdu`}><input dir="rtl" className="field font-urdu" value={value.ur} onChange={(e) => onChange({ ...value, ur: e.target.value })} /></Field>
    </div>
  );
}
