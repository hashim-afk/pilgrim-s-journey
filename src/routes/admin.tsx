import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  ArrowDown, ArrowUp, CalendarDays, CheckCircle2, CircleAlert, ExternalLink, FileText, History, ImagePlus, Inbox, LogOut,
  MessageCircle, Plus, RefreshCw, Save, Trash2, Users, X,
} from "lucide-react";
import { toast, Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GALLERY_BUCKET, getSupabase } from "@/lib/supabase";
import { defaultContent, mergeContent, type ContentKey, type SiteContent } from "@/lib/content";
import type { Departure, DepartureStatus, Localized } from "@/lib/site-data";
import { ADMIN_LANG_KEY, AdminI18nContext, adminDicts, fill, useAdminI18n, type AdminDict, type AdminLang } from "@/lib/admin-i18n";
import { ImageReadError, MAX_INPUT_BYTES, prepareImage } from "@/lib/image-resize";
import { buildReply, REPLY_KINDS, whatsappReplyUrl, type ReplyKind, type ReplyLang } from "@/lib/reply-templates";
import { AgencyTab, InvoicesTab, MoneyOverview, useAccounts, type Accounts, type AccountsCtx, type InvoicePrefill } from "@/components/admin-accounts";
import { ProfitReport } from "@/components/admin-reports";
import logo from "@/assets/logo.png";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Admin | Karwan-e-Hasnat" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: AdminPage,
});

type TabId = "overview" | "enquiries" | "invoices" | "agency" | "reports" | ContentKey;

/* ------------------------------------------------------------------ */
/* Shell: language → login → admin check → dashboard                   */
/* ------------------------------------------------------------------ */
function AdminPage() {
  const [lang, setLangState] = useState<AdminLang>("en");
  useEffect(() => {
    try { if (localStorage.getItem(ADMIN_LANG_KEY) === "ur") setLangState("ur"); } catch { /* ignore */ }
  }, []);
  const setLang = (l: AdminLang) => {
    setLangState(l);
    try { localStorage.setItem(ADMIN_LANG_KEY, l); } catch { /* ignore */ }
  };
  const i18n = useMemo(() => ({ lang, t: adminDicts[lang], setLang }), [lang]);

  return (
    <AdminI18nContext.Provider value={i18n}>
      <AdminShell />
    </AdminI18nContext.Provider>
  );
}

function AdminShell() {
  const { t, lang, setLang } = useAdminI18n();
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

  const ur = lang === "ur";
  return (
    <div dir={ur ? "rtl" : "ltr"} lang={lang} className={`min-h-screen bg-muted/40 text-foreground ${ur ? "font-urdu leading-loose" : "font-sans"}`}>
      <Toaster position="top-center" richColors dir={ur ? "rtl" : "ltr"} />
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2">
          <div className="flex items-center gap-3">
            <img src={logo} alt="" className="h-10 w-10 object-contain" />
            <div className="leading-tight"><p className="font-display text-lg text-primary">Karwan-e-Hasnat</p><p className="text-xs text-muted-foreground">{t.appSubtitle}</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Language" className="inline-flex rounded-md border border-border bg-card p-1">
              <button type="button" lang="en" aria-pressed={!ur} onClick={() => setLang("en")} className={`min-h-8 rounded px-3 font-sans text-sm font-semibold ${!ur ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>English</button>
              <button type="button" lang="ur" aria-pressed={ur} onClick={() => setLang("ur")} className={`min-h-8 rounded px-3 font-urdu text-sm ${ur ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>اردو</button>
            </div>
            <Button asChild variant="outline" size="sm"><Link to="/" target="_blank"><ExternalLink /> {t.viewSite}</Link></Button>
            {session && <Button variant="ghost" size="sm" onClick={() => getSupabase().auth.signOut()}><LogOut className="rtl:-scale-x-100" /> {t.signOut}</Button>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        {!ready ? <p className="text-muted-foreground">{t.loading}</p>
          : !session ? <LoginForm />
          : isAdmin === null ? <p className="text-muted-foreground">{t.checkingAccess}</p>
          : !isAdmin ? <Card><h1 className="font-display text-2xl">{t.noAccessTitle}</h1><p className="mt-2 text-muted-foreground">{fill(t.noAccessText, { email: session.user.email ?? "" })}</p></Card>
          : <Dashboard />}
      </main>
    </div>
  );
}

function LoginForm() {
  const { t } = useAdminI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true); setError("");
    const { error } = await getSupabase().auth.signInWithPassword({ email: String(data.get("email")).trim(), password: String(data.get("password")) });
    setBusy(false);
    if (error) setError(error.message === "Invalid login credentials" ? t.badLogin : error.message);
  }

  return (
    <Card className="mx-auto max-w-md">
      <h1 className="font-display text-2xl">{t.signIn}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t.signInSub}</p>
      <form onSubmit={submit} className="mt-6 grid gap-4">
        <Field label={t.email}><input id="admin-email" name="email" type="email" dir="ltr" autoComplete="email" required className="field text-start" /></Field>
        <Field label={t.password}><input id="admin-password" name="password" type="password" dir="ltr" autoComplete="current-password" required className="field text-start" /></Field>
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" variant="navy" disabled={busy}>{busy ? t.signingIn : t.signIn}</Button>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */
type Enquiry = { id: string; created_at: string; name: string; phone: string; package: string | null; travellers: number | null; preferred_month: string | null; message: string | null; language: string | null; status: string; admin_note: string | null };
const ENQUIRY_STATUSES = ["new", "contacted", "booked", "closed"] as const;

function Dashboard() {
  const { t, lang } = useAdminI18n();
  const [tab, setTab] = useState<TabId>("overview");
  const [content, setContent] = useState<SiteContent | null>(null);
  const [savedAt, setSavedAt] = useState<Partial<Record<ContentKey, string>>>({});
  const [enquiries, setEnquiries] = useState<Enquiry[] | null>(null);
  const { data: accounts, reload: reloadAccounts } = useAccounts();
  const [prefill, setPrefill] = useState<InvoicePrefill | null>(null);

  const loadContent = useCallback(async () => {
    const { data, error } = await getSupabase().from("site_content").select("key,value,updated_at");
    if (error) { toast.error(fill(t.loadContentError, { msg: error.message })); setContent(defaultContent); return; }
    setContent(mergeContent(data ?? []));
    setSavedAt(Object.fromEntries((data ?? []).map((r) => [r.key, r.updated_at])));
  }, [t]);

  const loadEnquiries = useCallback(async () => {
    const { data, error } = await getSupabase().from("enquiries").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) { toast.error(error.message); setEnquiries([]); return; }
    setEnquiries(data as Enquiry[]);
  }, []);

  useEffect(() => { void loadContent(); void loadEnquiries(); }, [loadContent, loadEnquiries]);

  async function save<K extends ContentKey>(key: K, value: SiteContent[K]) {
    const { error } = await getSupabase().from("site_content").upsert({ key, value }, { onConflict: "key" });
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return false; }
    setContent((c) => (c ? { ...c, [key]: value } : c));
    setSavedAt((s) => ({ ...s, [key]: new Date().toISOString() }));
    toast.success(t.saved);
    return true;
  }

  if (!content) return <p className="text-muted-foreground">{t.loading}</p>;

  const tabs: Array<[TabId, string]> = [["overview", t.tabOverview], ["enquiries", t.tabEnquiries], ["invoices", t.tabInvoices], ["agency", t.tabAgency], ["reports", t.tabProfit], ["packages", t.tabPackages], ["departures", t.tabDepartures], ["estimator", t.tabEstimator], ["payment", t.tabPayment], ["gallery", t.tabGallery]];
  const locale = lang === "ur" ? "ur-PK" : "en-GB";
  const stamp = (key: ContentKey) => savedAt[key] ? fill(t.lastSaved, { when: new Date(savedAt[key]!).toLocaleString(locale) }) : t.neverSaved;
  const newCount = enquiries?.filter((e) => e.status === "new").length ?? 0;
  const ctx: AccountsCtx = {
    payment: { bankName: content.payment.bankName, accountTitle: content.payment.accountTitle, accountNumber: content.payment.accountNumber, iban: content.payment.iban, jazzCash: content.payment.jazzCash, easypaisa: content.payment.easypaisa },
    groups: content.departures.map((d) => d.name.en).filter(Boolean),
  };

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as TabId)} dir={lang === "ur" ? "rtl" : "ltr"}>
      <TabsList className="mb-6 flex h-auto w-full flex-wrap justify-start gap-1 bg-background p-1">
        {tabs.map(([v, label]) => (
          <TabsTrigger key={v} value={v} className="min-h-10 gap-2">
            {label}{v === "enquiries" && newCount > 0 && <span className="rounded-full bg-accent px-2 text-xs font-bold text-accent-foreground">{newCount}</span>}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="overview"><Overview content={content} enquiries={enquiries} accounts={accounts} reloadAccounts={reloadAccounts} ctx={ctx} go={setTab} /></TabsContent>
      <TabsContent value="enquiries"><Enquiries rows={enquiries} setRows={setEnquiries} reload={loadEnquiries} packages={content.packages}
        onInvoice={(e) => { setPrefill({ enquiry_id: e.id, customer_name: e.name, customer_phone: e.phone, description: e.package && e.package !== "Not sure yet" ? `${e.package}${e.preferred_month ? ` (${e.preferred_month})` : ""}` : "", qty: e.travellers && e.travellers > 0 ? e.travellers : 1 }); setTab("invoices"); }} /></TabsContent>
      <TabsContent value="invoices"><InvoicesTab data={accounts} reload={reloadAccounts} prefill={prefill} clearPrefill={() => setPrefill(null)} ctx={ctx} /></TabsContent>
      <TabsContent value="agency"><AgencyTab data={accounts} reload={reloadAccounts} /></TabsContent>
      <TabsContent value="reports"><ProfitReport data={accounts} /></TabsContent>
      <TabsContent value="packages"><PackagesEditor value={content.packages} note={stamp("packages")} onSave={(v) => save("packages", v)} /></TabsContent>
      <TabsContent value="departures"><DeparturesEditor value={content.departures} note={stamp("departures")} onSave={(v) => save("departures", v)} /></TabsContent>
      <TabsContent value="estimator"><EstimatorEditor value={content.estimator} note={stamp("estimator")} onSave={(v) => save("estimator", v)} /></TabsContent>
      <TabsContent value="payment"><PaymentEditor value={content.payment} note={stamp("payment")} onSave={(v) => save("payment", v)} /></TabsContent>
      <TabsContent value="gallery"><GalleryEditor value={content.gallery} note={stamp("gallery")} onSave={(v) => save("gallery", v)} /></TabsContent>
    </Tabs>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Overview                                                         */
/* ------------------------------------------------------------------ */
function Overview({ content, enquiries, accounts, reloadAccounts, ctx, go }: { content: SiteContent; enquiries: Enquiry[] | null; accounts: Accounts | null; reloadAccounts: () => Promise<void>; ctx: AccountsCtx; go: (t: TabId) => void }) {
  const { t, lang } = useAdminI18n();
  const l = (v: Localized) => (lang === "ur" ? v.ur || v.en : v.en);
  const count = (s: string) => enquiries?.filter((e) => e.status === s).length ?? 0;
  const next = content.departures.find((d) => d.status !== "Full");

  const todos: Array<{ text: string; tab: TabId }> = [];
  if (content.packages.some((p) => /enquiry/i.test(p.price.en) || !p.price.en.trim())) todos.push({ text: t.todoPrices, tab: "packages" });
  if (Object.values(content.estimator.baseRates ?? {}).some((v) => typeof v !== "number")) todos.push({ text: t.todoRates, tab: "estimator" });
  const p = content.payment;
  if (![p.bankName, p.accountNumber, p.iban, p.jazzCash, p.easypaisa].some((v) => String(v ?? "").trim())) todos.push({ text: t.todoPayment, tab: "payment" });
  if (!content.gallery.length) todos.push({ text: t.todoGallery, tab: "gallery" });
  const undated = content.departures.filter((d) => !d.exactDate && d.status !== "Full").length;
  if (undated) todos.push({ text: fill(t.todoDates, { n: undated }), tab: "departures" });

  const stat = (icon: ReactNode, label: string, value: ReactNode, onClick?: () => void) => (
    <button type="button" onClick={onClick} disabled={!onClick} className="flex items-start gap-3 rounded-lg border border-border bg-background p-5 text-start shadow-sm enabled:hover:border-accent">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary/10 text-secondary">{icon}</span>
      <span className="min-w-0"><span className="block text-sm text-muted-foreground">{label}</span><span className="mt-1 block text-2xl font-bold">{value}</span></span>
    </button>
  );

  return (
    <div className="space-y-6">
      <h2 className="font-display text-2xl">{t.ovTitle}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stat(<Inbox className="h-5 w-5" />, t.ovNew, enquiries ? count("new") : "…", () => go("enquiries"))}
        {stat(<MessageCircle className="h-5 w-5" />, t.ovOpen, enquiries ? count("new") + count("contacted") : "…", () => go("enquiries"))}
        {stat(<Users className="h-5 w-5" />, t.ovBooked, enquiries ? count("booked") : "…")}
        {stat(<CalendarDays className="h-5 w-5" />, t.ovNext,
          next ? <span className="text-base font-semibold">{l(next.name)}<span className="block text-sm font-normal text-muted-foreground">{next.exactDate || fill(t.ovApprox, { month: l(next.approxMonth) })}{typeof next.seatsLeft === "number" ? ` · ${fill(t.ovSeats, { n: next.seatsLeft })}` : ""}</span></span>
            : <span className="text-base font-normal text-muted-foreground">{t.ovNoDeparture}</span>,
          () => go("departures"))}
      </div>

      <MoneyOverview data={accounts} onOpen={go} ctx={ctx} reload={reloadAccounts} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between gap-2"><h3 className="font-display text-xl">{t.ovLatest}</h3><Button variant="link" size="sm" onClick={() => go("enquiries")}>{t.ovViewAll}</Button></div>
          {!enquiries ? <p className="mt-3 text-muted-foreground">{t.loading}</p>
            : !enquiries.length ? <p className="mt-3 text-muted-foreground">{t.ovNoEnquiries}</p>
            : <ul className="mt-3 divide-y divide-border">{enquiries.slice(0, 5).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0"><span className="block truncate font-semibold">{e.name}</span><span className="block truncate text-xs text-muted-foreground">{e.package || "—"} · {new Date(e.created_at).toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB")}</span></span>
                  <StatusPill status={e.status} />
                </li>))}</ul>}
        </Card>
        <Card>
          <h3 className="font-display text-xl">{t.ovTodo}</h3>
          {!todos.length ? <p className="mt-3 flex items-center gap-2 text-success"><CheckCircle2 className="h-5 w-5" /> {t.ovAllDone}</p>
            : <ul className="mt-3 divide-y divide-border">{todos.map((td) => (
                <li key={td.text} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="flex min-w-0 items-start gap-2"><CircleAlert className="mt-1 h-4 w-4 shrink-0 text-accent" /><span>{td.text}</span></span>
                  <Button variant="outline" size="sm" onClick={() => go(td.tab)}>{t.fixThis}</Button>
                </li>))}</ul>}
        </Card>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const { t } = useAdminI18n();
  const styles: Record<string, string> = {
    new: "bg-accent/15 text-primary border-accent/50",
    contacted: "bg-secondary/10 text-primary border-secondary/30",
    booked: "bg-success/12 text-success border-success/30",
    closed: "bg-muted text-muted-foreground border-border",
  };
  const label = t[`st_${status}` as keyof AdminDict] ?? status;
  return <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${styles[status] ?? styles["closed"]}`}>{label}</span>;
}

/* ------------------------------------------------------------------ */
/* Enquiries (2. ready-made WhatsApp replies)                          */
/* ------------------------------------------------------------------ */
function Enquiries({ rows, setRows, reload, packages, onInvoice }: { rows: Enquiry[] | null; setRows: (fn: (r: Enquiry[] | null) => Enquiry[] | null) => void; reload: () => Promise<void>; packages: SiteContent["packages"]; onInvoice: (e: Enquiry) => void }) {
  const { t, lang } = useAdminI18n();
  const [filter, setFilter] = useState<string>("open");

  async function update(id: string, patch: Partial<Enquiry>) {
    const { error } = await getSupabase().from("enquiries").update(patch).eq("id", id);
    if (error) { toast.error(error.message); return; }
    setRows((r) => r?.map((x) => (x.id === id ? { ...x, ...patch } : x)) ?? r);
  }
  async function remove(id: string) {
    const { error } = await getSupabase().from("enquiries").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    setRows((r) => r?.filter((x) => x.id !== id) ?? r);
    toast.success(t.deleted);
  }

  if (!rows) return <p className="text-muted-foreground">{t.loading}</p>;
  const visible = rows.filter((r) => filter === "all" || (filter === "open" ? r.status === "new" || r.status === "contacted" : r.status === filter));
  const counts = Object.fromEntries(ENQUIRY_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]));
  const statusLabel = (s: string) => t[`st_${s}` as keyof AdminDict] ?? s;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-display text-2xl">{t.enqTitle}</h2><p className="text-sm text-muted-foreground">{t.enqHelp} {fill(t.enqCounts, { new: counts["new"] ?? 0, contacted: counts["contacted"] ?? 0, booked: counts["booked"] ?? 0 })}</p></div>
        <div className="flex items-center gap-2">
          <select aria-label={t.filterLabel} className="field h-10 py-0" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="open">{t.filterOpen}</option><option value="all">{t.filterAll}</option>
            {ENQUIRY_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
          <Button variant="outline" size="sm" onClick={() => void reload()}><RefreshCw /> {t.refresh}</Button>
        </div>
      </div>
      {!visible.length ? <Card><p className="text-muted-foreground">{t.enqEmpty}</p></Card> : visible.map((r) => (
        <Card key={r.id} className={r.status === "new" ? "border-accent" : ""}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold">{r.name} <span className="font-normal text-muted-foreground">· <bdi dir="ltr">{r.phone}</bdi></span></p>
              <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString(lang === "ur" ? "ur-PK" : "en-GB")}{r.language === "ur" ? ` · ${t.sentInUrdu}` : ""}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label={t.statusLabel} className="field h-9 w-auto py-0 text-sm" value={r.status} onChange={(e) => void update(r.id, { status: e.target.value })}>
                {ENQUIRY_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
              <Button variant="outline" size="sm" onClick={() => onInvoice(r)}><FileText /> {t.acFromEnquiry}</Button>
              <ConfirmDelete onConfirm={() => void remove(r.id)} />
            </div>
          </div>
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
            <div><dt className="inline text-muted-foreground">{t.package}: </dt><dd className="inline">{r.package || "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">{t.travellers}: </dt><dd className="inline">{r.travellers ?? "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">{t.month}: </dt><dd className="inline">{r.preferred_month || "—"}</dd></div>
          </dl>
          {r.message && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted p-3 text-sm" dir="auto">{r.message}</p>}
          <ReplyBar enquiry={r} packages={packages} onSent={() => { if (r.status === "new") void update(r.id, { status: "contacted" }); }} />
          <NoteField initial={r.admin_note ?? ""} onSave={(admin_note) => update(r.id, { admin_note: admin_note || null })} />
        </Card>
      ))}
    </div>
  );
}

function ReplyBar({ enquiry, packages, onSent }: { enquiry: Enquiry; packages: SiteContent["packages"]; onSent: () => void }) {
  const { t } = useAdminI18n();
  const [kind, setKind] = useState<ReplyKind>("thanks");
  const [replyLang, setReplyLang] = useState<ReplyLang>(enquiry.language === "ur" ? "ur" : "en");
  const text = buildReply(kind, replyLang, enquiry, packages);

  return (
    <div className="mt-4 rounded-md border border-border bg-muted/50 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-48 flex-1 gap-1 text-xs font-semibold">{t.replyTemplate}
          <select className="field h-9 py-0 text-sm font-normal" value={kind} onChange={(e) => setKind(e.target.value as ReplyKind)}>
            {REPLY_KINDS.map((k) => <option key={k} value={k}>{t[`tpl_${k}` as keyof AdminDict]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">{t.replyLanguage}
          <select className="field h-9 w-auto py-0 text-sm font-normal" value={replyLang} onChange={(e) => setReplyLang(e.target.value as ReplyLang)}>
            <option value="en">English</option><option value="ur">اردو</option>
          </select>
        </label>
        <Button asChild variant="whatsapp" size="sm" className="h-9"><a href={whatsappReplyUrl(enquiry.phone, text)} target="_blank" rel="noreferrer" onClick={onSent}><MessageCircle /> {t.openWhatsApp}</a></Button>
      </div>
      {text && <p dir={replyLang === "ur" ? "rtl" : "ltr"} className={`mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-background p-3 text-sm ${replyLang === "ur" ? "font-urdu leading-loose" : "font-sans"}`}>{text}</p>}
    </div>
  );
}

function NoteField({ initial, onSave }: { initial: string; onSave: (v: string) => Promise<void> }) {
  const { t } = useAdminI18n();
  const [v, setV] = useState(initial);
  return (
    <div className="mt-3 flex gap-2">
      <input aria-label={t.notePh} dir="auto" className="field h-9 py-0 text-sm" placeholder={t.notePh} value={v} onChange={(e) => setV(e.target.value)} />
      <Button variant="outline" size="sm" disabled={v === initial} onClick={() => void onSave(v.trim())}>{t.saveNote}</Button>
    </div>
  );
}

function ConfirmDelete({ onConfirm, label }: { onConfirm: () => void; label?: string }) {
  const { t } = useAdminI18n();
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const tm = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(tm); }, [armed]);
  const text = label ?? t.del;
  return armed
    ? <Button variant="destructive" size="sm" onClick={onConfirm}>{t.confirmDelete}</Button>
    : <Button variant="ghost" size="sm" onClick={() => setArmed(true)} aria-label={text}><Trash2 /> {text}</Button>;
}

/* ------------------------------------------------------------------ */
/* Packages                                                            */
/* ------------------------------------------------------------------ */
function PackagesEditor({ value, note, onSave }: EditorProps<SiteContent["packages"]>) {
  const { t } = useAdminI18n();
  const [items, setItems] = useDraft(value);
  const set = (i: number, patch: Patch<SiteContent["packages"][number]>) => setItems(items.map((p, j) => (j === i ? applyPatch(p, patch) : p)));

  return (
    <EditorFrame contentKey="packages" title={t.pkTitle} help={t.pkHelp} note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      onRestore={(v) => setItems(Array.isArray(v) ? (v as SiteContent["packages"]) : items)}>
      {items.map((p, i) => (
        <Card key={p.id}>
          <h3 className="font-display text-xl">{p.name.en || p.id}</h3>
          <div className="mt-4 grid gap-4">
            <Bilingual label={t.fName} value={p.name} onChange={(name) => set(i, { name })} />
            <Bilingual label={t.fDuration} value={p.duration} onChange={(duration) => set(i, { duration })} />
            <Bilingual label={t.fPrice} value={p.price} onChange={(price) => set(i, { price })} />
            <Bilingual label={t.fBadge} value={p.badge ?? { en: "", ur: "" }} onChange={(badge) => set(i, { badge: badge.en || badge.ur ? badge : undefined })} />
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={!!p.featured} onChange={(e) => set(i, { featured: e.target.checked })} /> {t.fFeatured}</label>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t.fFeaturesEn}><textarea dir="ltr" className="field min-h-32 font-sans" value={p.features.map((f) => f.en).join("\n")} onChange={(e) => set(i, { features: linesToFeatures(e.target.value, p.features.map((f) => f.ur).join("\n")) })} /></Field>
              <Field label={t.fFeaturesUr}><textarea dir="rtl" className="field min-h-32 font-urdu" value={p.features.map((f) => f.ur).join("\n")} onChange={(e) => set(i, { features: linesToFeatures(p.features.map((f) => f.en).join("\n"), e.target.value) })} /></Field>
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
const STATUSES: Array<[DepartureStatus, keyof AdminDict]> = [["Booking open", "ds_open"], ["Few seats left", "ds_few"], ["Full", "ds_full"], ["Dates to be announced", "ds_tba"]];
const blankDeparture = (): Departure => ({
  name: { en: "New group", ur: "نیا گروپ" }, season: { en: "", ur: "" }, approxMonth: { en: "", ur: "" },
  durations: [15, 21], departureCity: { en: "Islamabad or Lahore", ur: "اسلام آباد یا لاہور" }, status: "Dates to be announced",
});

function DeparturesEditor({ value, note, onSave }: EditorProps<Departure[]>) {
  const { t, lang } = useAdminI18n();
  const [items, setItems] = useDraft(value);
  const set = (i: number, patch: Patch<Departure>) => setItems(items.map((d, j) => (j === i ? applyPatch(d, patch) : d)));
  const move = (i: number, by: number) => { const j = i + by; if (j < 0 || j >= items.length) return; const next = [...items]; [next[i], next[j]] = [next[j]!, next[i]!]; setItems(next); };

  return (
    <EditorFrame contentKey="departures" title={t.depTitle} help={t.depHelp} note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      onRestore={(v) => setItems(Array.isArray(v) ? (v as Departure[]) : items)}
      extra={<Button variant="outline" onClick={() => setItems([...items, blankDeparture()])}><Plus /> {t.addGroup}</Button>}>
      {!items.length && <Card><p className="text-muted-foreground">{t.noGroups}</p></Card>}
      {items.map((d, i) => (
        <Card key={i}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl">{i + 1}. {(lang === "ur" ? d.name.ur || d.name.en : d.name.en) || t.untitled}</h3>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp}><ArrowUp /></Button>
              <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t.moveDown}><ArrowDown /></Button>
              <ConfirmDelete label={t.remove} onConfirm={() => setItems(items.filter((_, j) => j !== i))} />
            </div>
          </div>
          <div className="mt-4 grid gap-4">
            <Bilingual label={t.fGroupName} value={d.name} onChange={(name) => set(i, { name })} />
            <Bilingual label={t.fApprox} value={d.approxMonth} onChange={(approxMonth) => set(i, { approxMonth })} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label={t.fStatus}><select className="field" value={d.status} onChange={(e) => set(i, { status: e.target.value as DepartureStatus })}>{STATUSES.map(([s, k]) => <option key={s} value={s}>{t[k]}</option>)}</select></Field>
              <Field label={t.fExact}><input dir="ltr" className="field text-start" placeholder={t.fExactPh} value={d.exactDate ?? ""} onChange={(e) => set(i, { exactDate: e.target.value || undefined })} /></Field>
              <Field label={t.fSeats}><input className="field" type="number" min={0} value={d.seatsLeft ?? ""} onChange={(e) => set(i, { seatsLeft: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)) })} /></Field>
              <Field label={t.fDurations}><input dir="ltr" className="field text-start" placeholder="15, 21" value={d.durations.join(", ")} onChange={(e) => set(i, { durations: e.target.value.split(",").map((x) => Number(x.trim())).filter((x) => x > 0) })} /></Field>
            </div>
            <Bilingual label={t.fCity} value={d.departureCity} onChange={(departureCity) => set(i, { departureCity })} />
            <Bilingual label={t.fSeason} value={d.season} onChange={(season) => set(i, { season })} />
            <Bilingual label={t.fNote} value={d.note ?? { en: "", ur: "" }} onChange={(n) => set(i, { note: n.en || n.ur ? n : undefined })} />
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
  const { t } = useAdminI18n();
  const [est, setEst] = useDraft(value);
  type Group = "baseRates" | "hotelMultiplier" | "roomMultiplier" | "seasonMultiplier";
  const setIn = (group: Group, key: string, raw: string) => {
    const n = raw === "" ? null : Number(raw);
    setEst({ ...est, [group]: { ...est[group], [key]: n === null || Number.isFinite(n) ? n : null } });
  };
  const num = (group: Group, key: string, label: string, hint?: string) => (
    <Field label={label} hint={hint}><input dir="ltr" className="field text-start" type="number" min={0} step="any" value={(est[group] as Record<string, number | null>)[key] ?? ""} onChange={(e) => setIn(group, key, e.target.value)} /></Field>
  );

  return (
    <EditorFrame contentKey="estimator" title={t.estTitle} help={t.estHelp} note={note} dirty={est !== value} onSave={() => onSave(est)} onReset={() => setEst(value)}
      onRestore={(v) => setEst({ ...value, ...(v as object) } as SiteContent["estimator"])}>
      <Card><h3 className="font-display text-xl">{fill(t.estBase, { cur: est.currency })}</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("baseRates", "standard", t.estStandard)}{num("baseRates", "extended", t.estExtended)}{num("baseRates", "family", t.estFamily)}
      </div></Card>
      <Card><h3 className="font-display text-xl">{t.estHotel}</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("hotelMultiplier", "close", t.estClose, t.usually1)}{num("hotelMultiplier", "walking", t.estWalking)}{num("hotelMultiplier", "shuttle", t.estShuttle)}
      </div></Card>
      <Card><h3 className="font-display text-xl">{t.estRoom}</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("roomMultiplier", "double", t.estDouble, t.usually1)}{num("roomMultiplier", "triple", t.estTriple)}{num("roomMultiplier", "quad", t.estQuad)}
      </div></Card>
      <Card><h3 className="font-display text-xl">{t.estSeason}</h3><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("seasonMultiplier", "normal", t.estNormal, t.usually1)}{num("seasonMultiplier", "ramadan", t.estRamadan)}{num("seasonMultiplier", "winter", t.estWinter)}
      </div></Card>
      <Card><div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.estCurrency}><input dir="ltr" className="field text-start" value={est.currency} onChange={(e) => setEst({ ...est, currency: e.target.value })} /></Field>
        <Field label={t.estRange} hint={t.estRangeHint}><input dir="ltr" className="field text-start" type="number" min={0} max={0.5} step="0.01" value={est.rangeSpread} onChange={(e) => setEst({ ...est, rangeSpread: Math.min(0.5, Math.max(0, Number(e.target.value) || 0)) })} /></Field>
      </div></Card>
    </EditorFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Payment                                                             */
/* ------------------------------------------------------------------ */
const PAYMENT_FIELDS = ["bankName", "accountTitle", "accountNumber", "iban", "jazzCash", "easypaisa"] as const;

function PaymentEditor({ value, note, onSave }: EditorProps<SiteContent["payment"]>) {
  const { t } = useAdminI18n();
  const [pay, setPay] = useDraft(value);
  return (
    <EditorFrame contentKey="payment" title={t.payTitle} help={t.payHelp} note={note} dirty={pay !== value} onSave={() => onSave(pay)} onReset={() => setPay(value)}
      onRestore={(v) => setPay({ ...value, ...(v as object) } as SiteContent["payment"])}>
      <Card><div className="grid gap-4 sm:grid-cols-2">
        {PAYMENT_FIELDS.map((key) => <Field key={key} label={t[key]}><input dir={key === "bankName" || key === "accountTitle" ? "auto" : "ltr"} className="field text-start" value={pay[key]} onChange={(e) => setPay({ ...pay, [key]: e.target.value })} /></Field>)}
      </div></Card>
      <Card><Bilingual label={t.instalment} value={pay.instalmentNote} onChange={(instalmentNote) => setPay({ ...pay, instalmentNote })} /></Card>
    </EditorFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Gallery (3. automatic photo resizing)                               */
/* ------------------------------------------------------------------ */
function GalleryEditor({ value, note, onSave }: EditorProps<SiteContent["gallery"]>) {
  const { t } = useAdminI18n();
  const [items, setItems] = useDraft(value);
  const [progress, setProgress] = useState<{ i: number; n: number } | null>(null);
  const set = (i: number, patch: Partial<SiteContent["gallery"][number]>) => setItems(items.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    const supabase = getSupabase();
    const added: SiteContent["gallery"] = [];
    for (const [idx, file] of list.entries()) {
      setProgress({ i: idx + 1, n: list.length });
      if (file.size > MAX_INPUT_BYTES) { toast.error(fill(t.tooBig, { name: file.name })); continue; }
      try {
        const img = await prepareImage(file);
        const safe = img.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(-60);
        const path = `${Date.now()}-${safe}`;
        const { error } = await supabase.storage.from(GALLERY_BUCKET).upload(path, img.blob, { contentType: img.type, upsert: false });
        if (error) { toast.error(`${file.name}: ${error.message}`); continue; }
        const { data } = supabase.storage.from(GALLERY_BUCKET).getPublicUrl(path);
        added.push({ src: data.publicUrl, caption: { en: "", ur: "" }, season: "" });
      } catch (err) {
        toast.error(err instanceof ImageReadError ? fill(t.notImage, { name: file.name }) : `${file.name}: ${String(err)}`);
      }
    }
    setProgress(null);
    if (added.length) { setItems([...items, ...added]); toast.success(fill(t.uploaded, { n: added.length })); }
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
    <EditorFrame contentKey="gallery" title={t.galTitle} help={t.galHelp} note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      onRestore={(v) => setItems(Array.isArray(v) ? (v as SiteContent["gallery"]) : items)}
      extra={<label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-5 text-sm font-medium shadow-sm hover:bg-accent"><ImagePlus className="h-4 w-4" /> {progress ? fill(t.uploading, progress) : t.upload}<input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={!!progress} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} /></label>}>
      {!items.length && <Card><p className="text-muted-foreground">{t.galEmpty}</p></Card>}
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((g, i) => (
          <Card key={g.src} className="flex gap-4">
            <img src={g.src} alt="" className="h-28 w-28 shrink-0 rounded-md object-cover" />
            <div className="grid min-w-0 flex-1 gap-2">
              <input dir="ltr" className="field h-9 py-0 text-start font-sans text-sm" placeholder={t.capEn} value={g.caption.en} onChange={(e) => set(i, { caption: { ...g.caption, en: e.target.value } })} />
              <input dir="rtl" className="field h-9 py-0 text-sm font-urdu" placeholder={t.capUr} value={g.caption.ur} onChange={(e) => set(i, { caption: { ...g.caption, ur: e.target.value } })} />
              <input dir="auto" className="field h-9 py-0 text-sm" placeholder={t.seasonPh} value={g.season} onChange={(e) => set(i, { season: e.target.value })} />
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp}><ArrowUp /></Button>
                <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t.moveDown}><ArrowDown /></Button>
                <ConfirmDelete label={t.remove} onConfirm={() => void removeAt(i)} />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </EditorFrame>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Version history                                                  */
/* ------------------------------------------------------------------ */
type HistoryRow = { id: number; value: unknown; saved_at: string; saved_by_email: string | null };

function HistoryPanel({ contentKey, onRestore, onClose }: { contentKey: ContentKey; onRestore: (v: unknown) => void; onClose: () => void }) {
  const { t, lang } = useAdminI18n();
  const [rows, setRows] = useState<HistoryRow[] | null>(null);

  useEffect(() => {
    getSupabase().from("site_content_history").select("id,value,saved_at,saved_by_email").eq("key", contentKey).order("saved_at", { ascending: false }).order("id", { ascending: false }).limit(30)
      .then(({ data, error }) => {
        if (error) { toast.error(fill(t.historyError, { msg: error.message })); setRows([]); return; }
        setRows((data ?? []) as HistoryRow[]);
      });
  }, [contentKey, t]);

  return (
    <Card className="border-secondary/40">
      <div className="flex items-start justify-between gap-3">
        <div><h3 className="font-display text-xl">{t.historyTitle}</h3><p className="mt-1 text-sm text-muted-foreground">{t.historyHelp}</p></div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label={t.close}><X /></Button>
      </div>
      {!rows ? <p className="mt-3 text-muted-foreground">{t.loading}</p>
        : !rows.length ? <p className="mt-3 text-muted-foreground">{t.historyEmpty}</p>
        : <ul className="mt-3 divide-y divide-border">{rows.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span className="text-sm">
                <span className="font-semibold">{new Date(r.saved_at).toLocaleString(lang === "ur" ? "ur-PK" : "en-GB")}</span>
                {r.saved_by_email && <span className="text-muted-foreground"> · {fill(t.byWho, { email: r.saved_by_email })}</span>}
                {i === 0 && <span className="ms-2 rounded-full bg-success/12 px-2 py-0.5 text-xs font-bold text-success">{t.current}</span>}
              </span>
              {i > 0 && <Button variant="outline" size="sm" onClick={() => { onRestore(r.value); toast.info(t.restored); onClose(); }}><History /> {t.restore}</Button>}
            </li>))}</ul>}
    </Card>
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

function EditorFrame({ contentKey, title, help, note, dirty, onSave, onReset, onRestore, extra, children }: {
  contentKey: ContentKey; title: string; help: string; note: string; dirty: boolean;
  onSave: () => Promise<boolean>; onReset: () => void; onRestore: (v: unknown) => void; extra?: ReactNode; children: ReactNode;
}) {
  const { t } = useAdminI18n();
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h2 className="font-display text-2xl">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{help}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}><History /> {t.history}</Button>
          {extra}
        </div>
      </div>
      {showHistory && <HistoryPanel contentKey={contentKey} onRestore={onRestore} onClose={() => setShowHistory(false)} />}
      {children}
      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
        <span className="me-auto text-sm text-muted-foreground">{dirty ? t.unsaved : t.allSaved}</span>
        <Button variant="ghost" disabled={!dirty || busy} onClick={onReset}>{t.undo}</Button>
        <Button variant="gold" disabled={!dirty || busy} onClick={async () => { setBusy(true); await onSave(); setBusy(false); }}><Save /> {busy ? t.saving : t.save}</Button>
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
  const { t } = useAdminI18n();
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Field label={`${label} — ${t.english}`}><input dir="ltr" className="field text-start font-sans" value={value.en} onChange={(e) => onChange({ ...value, en: e.target.value })} /></Field>
      <Field label={`${label} — ${t.urdu}`}><input dir="rtl" className="field font-urdu" value={value.ur} onChange={(e) => onChange({ ...value, ur: e.target.value })} /></Field>
    </div>
  );
}
