import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  ArrowDown, ArrowUp, Building2, Calculator, CalendarDays, CheckCircle, ChevronDown, ChevronUp, Pencil, Phone, CircleAlert, ExternalLink, FileText, History, Hotel, ImagePlus, Images, Inbox,
  Landmark, LayoutDashboard, LogOut, Megaphone, Menu, MessageCircle, Package, Plane, Plus, SlidersHorizontal, RefreshCw, Save, Trash2, TrendingUp, Users, X, type LucideIcon,
} from "lucide-react";
import { toast, Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { GALLERY_BUCKET, getSupabase, SUPABASE_TARGET } from "@/lib/supabase";
import { defaultContent, type ContentKey, type SiteContent } from "@/lib/content";
import { useSiteContent } from "@/lib/use-site-content";
import { checkRestorable, loadPhotoReferences, publicFileExists, removePublishedPhoto } from "@/lib/photo-remove";
import type { Departure, DepartureStatus, Localized } from "@/lib/site-data";
import { ADMIN_LANG_KEY, AdminI18nContext, adminDicts, fill, useAdminI18n, type AdminDict, type AdminLang } from "@/lib/admin-i18n";
import { ImageReadError, MAX_INPUT_BYTES, POSTER_OPTIONS, prepareImage } from "@/lib/image-resize";
import { buildReply, REPLY_KINDS, whatsappReplyUrl, type ReplyKind, type ReplyLang } from "@/lib/reply-templates";
import { InvoicesTab, dueStateOf, useAccounts, type Accounts, type AccountsCtx, type InvoicePrefill } from "@/components/admin-accounts";
import { OverviewDashboard, type StripData } from "@/components/admin-dashboard";
import { DemoBanner } from "@/components/admin-demo";
import { FilterChips, LoadError, Loading, SectionBoundary, StaleBanner, ago, sectionLoadFailed, type Chip } from "@/components/admin-ui";
import { PackageBuilder, usePackagesData, type QuotePrefill } from "@/components/admin-packages";
import { DraftStore } from "@/components/admin-drafts";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import logo from "@/assets/logo.png";
import { DATE_TIME } from "@/lib/admin-format";

import { AgencyTab } from "@/components/admin-agencies";
import { TicketsTab } from "@/components/admin-tickets";
import { ProfitReport } from "@/components/admin-reports";

// The Hotels section is downloaded only when it is opened (performance, 2026-10-21): it is used nowhere else, so the
// admin's first screen doesn't wait for it. A failed download shows a recovery screen in that section only
// (SectionBoundary in admin-ui.tsx). Measured before choosing (production builds, 2026-10-22): loading Tickets or
// Agencies this way made the bundler split code the PUBLIC pages share into many small files (19 instead of 3, about
// 5 KB more gzip on every public page), so they stay part of the main admin code for now. The profit report saved
// nothing. Invoices, the overview and the package builder are needed by the dashboard itself (useAccounts,
// usePackagesData).
const HotelsTab = lazy(() => import("@/components/admin-hotels").then((m) => ({ default: m.HotelsTab }), sectionLoadFailed));

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Admin | Karwan-e-Hasnat" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: AdminPage,
});

type TabId = "overview" | "enquiries" | "invoices" | "agency" | "reports" | "builder" | "tickets" | "hotels" | ContentKey;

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
    // Not connected to any database (src/lib/supabase-target.ts): show the sign-in form with its notice straight away.
    if (SUPABASE_TARGET.source === "blocked") { setReady(true); return; }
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
  const frame = `min-h-screen bg-muted/50 text-foreground ${ur ? "font-urdu leading-loose" : "font-sans"}`;
  if (ready && session && isAdmin) {
    return (
      <div data-admin-ui="" dir={ur ? "rtl" : "ltr"} lang={lang} className={frame}>
        <Toaster position="top-center" richColors dir={ur ? "rtl" : "ltr"} />
        <Dashboard email={session.user.email ?? ""} />
      </div>
    );
  }

  return (
    <div data-admin-ui="" dir={ur ? "rtl" : "ltr"} lang={lang} className={`${frame} relative flex flex-col`}>
      <Toaster position="top-center" richColors dir={ur ? "rtl" : "ltr"} />
      <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-0 h-64 bg-primary" />
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary-foreground p-1"><img src={logo} alt="" className="h-full w-full object-contain" /></span>
          <div className="leading-tight"><p className="font-display text-lg text-primary-foreground">Karwan-e-Hasnat</p><p className="text-xs text-primary-foreground/65">{t.appSubtitle}</p></div>
        </div>
        <div role="group" aria-label={t.language} className="inline-flex rounded-md bg-primary-foreground/10 p-1">
          <button type="button" lang="en" aria-pressed={!ur} onClick={() => setLang("en")} className={`min-h-9 cursor-pointer rounded px-3 font-sans text-sm font-semibold ${!ur ? "bg-primary-foreground text-primary" : "text-primary-foreground/80"}`}>English</button>
          <button type="button" lang="ur" aria-pressed={ur} onClick={() => setLang("ur")} className={`min-h-9 cursor-pointer rounded px-3 font-urdu text-sm ${ur ? "bg-primary-foreground text-primary" : "text-primary-foreground/80"}`}>اردو</button>
        </div>
      </header>
      <main className="relative z-10 flex flex-1 items-start justify-center px-4 pb-16 pt-6 md:pt-12">
        <div className="w-full max-w-md">
          {!ready ? <Card className="text-center text-muted-foreground">{t.loading}</Card>
            : !session ? <LoginForm />
            : isAdmin === null ? <Card className="text-center text-muted-foreground">{t.checkingAccess}</Card>
            : <Card><h1 className="font-display text-2xl">{t.noAccessTitle}</h1><p className="mt-2 text-muted-foreground">{fill(t.noAccessText, { email: session.user.email ?? "" })}</p>
                <Button variant="outline" className="mt-4" onClick={() => void getSupabase().auth.signOut()}><LogOut className="rtl:-scale-x-100" /> {t.signOut}</Button></Card>}
          <p className="mt-6 text-center text-sm"><Link to="/" className="text-muted-foreground underline-offset-4 hover:text-primary hover:underline">{t.viewSite}</Link></p>
        </div>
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
    <Card className="p-6 shadow-lg md:p-8">
      <h1 className="font-display text-2xl">{t.signIn}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t.signInSub}</p>
      {SUPABASE_TARGET.source === "blocked" && (
        <p role="alert" className="mt-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {t.notConnected}
        </p>
      )}
      <form onSubmit={submit} className="mt-6 grid gap-4">
        <Field label={t.email}><input id="admin-email" name="email" type="email" dir="ltr" autoComplete="email" required className="field text-start" /></Field>
        <Field label={t.password}><input id="admin-password" name="password" type="password" dir="ltr" autoComplete="current-password" required className="field text-start" /></Field>
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" variant="navy" disabled={busy || SUPABASE_TARGET.source === "blocked"}>{busy ? t.signingIn : t.signIn}</Button>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */
type Enquiry = { id: string; created_at: string; name: string; phone: string; package: string | null; travellers: number | null; preferred_month: string | null; message: string | null; language: string | null; status: string; admin_note: string | null };
const ENQUIRY_STATUSES = ["new", "contacted", "booked", "closed"] as const;

const TAB_IDS: TabId[] = ["overview", "enquiries", "invoices", "agency", "reports", "builder", "tickets", "packages", "departures", "estimator", "payment", "gallery", "hotels"];
function readHash(): TabId {
  if (typeof window === "undefined") return "overview";
  const h = window.location.hash.replace("#", "") as TabId;
  return TAB_IDS.includes(h) ? h : "overview";
}

type NavItem = { id: TabId; label: string; icon: LucideIcon; badge?: number; badgeTone?: "gold" | "red" };

function Dashboard({ email }: { email: string }) {
  const { t, lang, setLang } = useAdminI18n();
  const [tab, setTabState] = useState<TabId>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [newInvoiceSignal, setNewInvoiceSignal] = useState(0);
  const [addAgencySignal, setAddAgencySignal] = useState(0);
  const site = useSiteContent();
  const { content, savedAt } = site;
  const [enquiries, setEnquiries] = useState<Enquiry[] | null>(null);
  const [enquiriesError, setEnquiriesError] = useState("");
  const { data: accounts, reload: reloadAccounts, error: accountsError } = useAccounts();
  // Unsaved website edits survive switching tabs (audit P2); the browser warns before closing with any left.
  const drafts = useRef(new Map<string, unknown>()).current;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (drafts.size) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [drafts]);
  // Signing out would drop every unsaved draft (website sections, a hotel being edited) without a word,
  // so while any is left it asks first, in the page (I19).
  const [askSignOut, setAskSignOut] = useState(false);
  const signOut = useCallback(() => {
    setMenuOpen(false);
    if (drafts.size) { setAskSignOut(true); return; }
    void getSupabase().auth.signOut();
  }, [drafts]);
  const [prefill, setPrefill] = useState<InvoicePrefill | null>(null);
  const [quotePrefill, setQuotePrefill] = useState<QuotePrefill | null>(null);
  const { data: pkgData, reload: reloadPkg, error: pkgError } = usePackagesData();
  // Tickets and approved packages change what we owe agencies, so these screens refresh both.
  const reloadAll = useCallback(async () => { await Promise.all([reloadAccounts(), reloadPkg()]); }, [reloadAccounts, reloadPkg]);
  const reloadAccountsOnly = useCallback(async () => { await reloadAccounts(); }, [reloadAccounts]);

  // The open section lives in the address (#invoices) so refresh and the back button keep your place.
  useEffect(() => {
    setTabState(readHash());
    const onHash = () => setTabState(readHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const setTab = useCallback((next: TabId) => {
    setMenuOpen(false);
    if (window.location.hash !== `#${next}`) window.location.hash = next;
    else setTabState(next);
    window.scrollTo({ top: 0 });
  }, []);

  const loadEnquiries = useCallback(async () => {
    const { data, error } = await getSupabase().from("enquiries").select("*").order("created_at", { ascending: false }).limit(500);
    // A failed load keeps what is already on screen and is shown as an error, never as "no enquiries" (audit P0-3).
    if (error) { setEnquiriesError(error.message || "Network error"); return; }
    setEnquiriesError("");
    setEnquiries(data as Enquiry[]);
  }, []);

  useEffect(() => { void loadEnquiries(); }, [loadEnquiries]);

  /** Publish one website section. Only ever called with content that loaded from the database (audit P0-1). */
  async function save<K extends ContentKey>(key: K, value: SiteContent[K]) {
    const res = await site.save(key, value);
    if (res.ok) { drafts.delete(key); toast.success(t.saved); return true; }
    if (res.reason === "not_loaded") toast.error(t.contentNotLoaded);
    else if (res.reason === "conflict") toast.error(t.contentConflict, { duration: 12000, action: { label: t.loadLatest, onClick: () => { drafts.delete(key); void site.load(); } } });
    else toast.error(fill(t.notSaved, { msg: res.message ?? "" }));
    return false;
  }

  const ur = lang === "ur";
  const locale = ur ? "ur-PK" : "en-GB";
  const newCount = enquiries?.filter((e) => e.status === "new").length ?? 0;
  const overdueCount = accounts
    ? accounts.invoices.filter((i) => dueStateOf(i, accounts.payments.filter((p) => p.invoice_id === i.id).reduce((s, p) => s + p.amount, 0)) === "overdue").length
    : 0;

  const groups: Array<{ label: string; items: NavItem[] }> = [
    { label: t.navDaily, items: [
      { id: "overview", label: t.tabOverview, icon: LayoutDashboard },
      { id: "enquiries", label: t.tabEnquiries, icon: Inbox, badge: newCount, badgeTone: "gold" },
      { id: "invoices", label: t.tabInvoices, icon: FileText, badge: overdueCount, badgeTone: "red" },
      { id: "builder", label: t.tabPackageBuilder, icon: Calculator },
      { id: "tickets", label: t.tabTickets, icon: Plane },
      { id: "agency", label: t.tabAgency, icon: Building2 },
      { id: "reports", label: t.tabProfit, icon: TrendingUp },
    ] },
    { label: t.navWebsite, items: [
      { id: "packages", label: t.tabPackages, icon: Package },
      { id: "departures", label: t.tabDepartures, icon: CalendarDays },
      { id: "estimator", label: t.tabEstimator, icon: SlidersHorizontal },
      { id: "payment", label: t.tabPayment, icon: Landmark },
      { id: "gallery", label: t.tabGallery, icon: Images },
      { id: "hotels", label: t.tabHotels, icon: Hotel },
    ] },
  ];
  const all = groups.flatMap((g) => g.items);
  const current = all.find((i) => i.id === tab) ?? all[0]!;
  const bottom = all.filter((i) => ["overview", "enquiries", "invoices", "agency"].includes(i.id));

  const websiteTab = (["packages", "departures", "estimator", "payment", "gallery"] as TabId[]).includes(tab);
  // Money pages don't need the website content to work. If it failed to load they still open, with a warning,
  // and printed invoices simply leave out payment details. Website editors never open on fallback content.
  const usable = content ?? (site.status === "error" && !websiteTab ? defaultContent : null);
  const contentMissing = !content && site.status === "error";
  const needsAccounts = ["overview", "invoices", "agency", "reports", "builder", "tickets"].includes(tab);
  const needsPkg = tab === "builder" || tab === "tickets";
  const needsEnquiries = tab === "overview" || tab === "enquiries";
  const firstLoadError = (needsAccounts && !accounts && accountsError) || (needsPkg && !pkgData && pkgError) || (tab === "enquiries" && !enquiries && enquiriesError);
  const staleError = (needsAccounts && accounts && accountsError) || (needsPkg && pkgData && pkgError) || (needsEnquiries && enquiriesError);
  const retryLists = async () => { await Promise.all([needsAccounts ? reloadAccounts() : null, needsPkg ? reloadPkg() : null, needsEnquiries ? loadEnquiries() : null]); };

  let body: ReactNode = <Loading />;
  if (site.status === "error" && !content && websiteTab) {
    body = <LoadError title={t.contentFailTitle} help={t.contentFailHelp} detail={site.error} onRetry={site.load} />;
  } else if (firstLoadError) {
    body = <LoadError detail={String(firstLoadError)} onRetry={retryLists} />;
  } else if (usable) {
    const content = usable;
    const stamp = (key: ContentKey) => savedAt[key] ? fill(t.lastSaved, { when: new Date(savedAt[key]!).toLocaleString(locale, DATE_TIME) }) : t.neverSaved;
    const ctx: AccountsCtx = {
      payment: { bankName: content.payment.bankName, accountTitle: content.payment.accountTitle, accountNumber: content.payment.accountNumber, iban: content.payment.iban, jazzCash: content.payment.jazzCash, easypaisa: content.payment.easypaisa },
      groups: content.departures.map((d) => d.name.en).filter(Boolean),
    };
    switch (tab) {
      case "overview": body = <Overview content={content} enquiries={enquiries} accounts={accounts} reloadAccounts={reloadAccountsOnly} ctx={ctx} go={setTab}
        quick={(a) => { if (a === "invoice") { setNewInvoiceSignal((n) => n + 1); setTab("invoices"); } else { setAddAgencySignal((n) => n + 1); setTab("agency"); } }} />; break;
      case "enquiries": body = <Enquiries rows={enquiries} setRows={setEnquiries} reload={loadEnquiries} packages={content.packages}
        onQuote={(e) => { setQuotePrefill({ customer_name: e.name, customer_phone: e.phone, travellers: e.travellers && e.travellers > 0 ? e.travellers : 1, title: [e.package && e.package !== "Not sure yet" ? e.package : "", e.preferred_month ?? ""].filter(Boolean).join(" – "), key: Date.now() }); setTab("builder"); }}
        onInvoice={(e) => { setPrefill({ enquiry_id: e.id, customer_name: e.name, customer_phone: e.phone, description: e.package && e.package !== "Not sure yet" ? `${e.package}${e.preferred_month ? ` (${e.preferred_month})` : ""}` : "", qty: e.travellers && e.travellers > 0 ? e.travellers : 1 }); setTab("invoices"); }} />; break;
      case "invoices": body = <InvoicesTab data={accounts} reload={reloadAll} prefill={prefill} clearPrefill={() => setPrefill(null)} ctx={ctx} newSignal={newInvoiceSignal} />; break;
      case "agency": body = <AgencyTab data={accounts} reload={reloadAll} addSignal={addAgencySignal} />; break;
      case "reports": body = <ProfitReport data={accounts} />; break;
      case "builder": body = <PackageBuilder data={pkgData} accounts={accounts} prefill={quotePrefill} reload={reloadAll} onOpenAgency={() => setTab("agency")} onInvoice={(q) => { setPrefill({ enquiry_id: null, customer_name: q.customer_name, customer_phone: q.customer_phone, description: q.description, qty: q.qty, unit_price: q.unit_price }); setTab("invoices"); }} />; break;
      case "tickets": body = <TicketsTab data={pkgData} accounts={accounts} reload={reloadAll} />; break;
      case "packages": body = <PackagesEditor value={content.packages} note={stamp("packages")} onSave={(v) => save("packages", v)} />; break;
      case "departures": body = <DeparturesEditor value={content.departures} note={stamp("departures")} onSave={(v) => save("departures", v)} />; break;
      case "estimator": body = <EstimatorEditor value={content.estimator} note={stamp("estimator")} onSave={(v) => save("estimator", v)} />; break;
      case "payment": body = <PaymentEditor value={content.payment} note={stamp("payment")} onSave={(v) => save("payment", v)} />; break;
      case "hotels": body = <HotelsTab />; break;
      case "gallery": body = <><GalleryEditor value={content.gallery} note={stamp("gallery")} onSave={(v) => save("gallery", v)} /><PostersEditor value={content.posters} note={stamp("posters")} onSave={(v) => save("posters", v)} /></>; break;
    }
    body = (
      <>
        {contentMissing && <StaleBanner text={t.contentFailBanner} onRetry={site.load} />}
        {staleError && <StaleBanner onRetry={retryLists} />}
        {/* A new boundary per section: a section that failed to download doesn't block the others. */}
        <SectionBoundary key={tab}>
          <Suspense fallback={<Loading />}>{body}</Suspense>
        </SectionBoundary>
      </>
    );
  }

  const navList = (onPick: (id: TabId) => void) => (
    <nav aria-label={t.navMenu} className="space-y-6">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary-foreground/55">{g.label}</p>
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const active = item.id === tab;
              const Icon = item.icon;
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => onPick(item.id)} aria-current={active ? "page" : undefined}
                    className={`group relative flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-start text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${active ? "bg-primary-foreground/12 font-semibold text-primary-foreground" : "text-primary-foreground/75 hover:bg-primary-foreground/8 hover:text-primary-foreground"}`}>
                    {active && <span aria-hidden="true" className="absolute inset-y-2 start-0 w-1 rounded-full bg-accent" />}
                    <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-accent" : ""}`} aria-hidden="true" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {!!item.badge && <span className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-[11px] font-bold ${item.badgeTone === "red" ? "bg-destructive text-destructive-foreground" : "bg-accent text-accent-foreground"}`}>{item.badge}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const footer = (
    <div className="space-y-3 border-t border-primary-foreground/15 pt-4">
      <div role="group" aria-label={t.language} className="grid grid-cols-2 rounded-md bg-primary-foreground/10 p-1">
        <button type="button" lang="en" aria-pressed={!ur} onClick={() => setLang("en")} className={`min-h-9 cursor-pointer rounded font-sans text-sm font-semibold transition-colors ${!ur ? "bg-primary-foreground text-primary" : "text-primary-foreground/80 hover:text-primary-foreground"}`}>English</button>
        <button type="button" lang="ur" aria-pressed={ur} onClick={() => setLang("ur")} className={`min-h-9 cursor-pointer rounded font-urdu text-sm transition-colors ${ur ? "bg-primary-foreground text-primary" : "text-primary-foreground/80 hover:text-primary-foreground"}`}>اردو</button>
      </div>
      <a href="/" target="_blank" rel="noreferrer" className="flex min-h-10 items-center gap-3 rounded-md px-3 text-sm text-primary-foreground/80 transition-colors hover:bg-primary-foreground/8 hover:text-primary-foreground"><ExternalLink className="h-4 w-4" aria-hidden="true" /> {t.viewSite}</a>
      <button type="button" onClick={signOut} className="flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-start text-sm text-primary-foreground/80 transition-colors hover:bg-primary-foreground/8 hover:text-primary-foreground"><LogOut className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /> {t.signOut}</button>
      <p className="truncate px-3 text-xs text-primary-foreground/75" title={email}><bdi dir="ltr">{email}</bdi></p>
    </div>
  );

  const brand = (
    <div className="flex items-center gap-3 px-1">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-foreground p-1"><img src={logo} alt="" className="h-full w-full object-contain" /></span>
      <span className="min-w-0 leading-tight"><span className="block font-display text-lg text-primary-foreground">Karwan-e-Hasnat</span><span className="block text-xs text-primary-foreground/75">{t.appSubtitle}</span></span>
    </div>
  );

  return (
    <DraftStore.Provider value={drafts}>
    <div className="admin-ui min-h-screen md:flex">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-card focus:px-4 focus:py-2">{t.skipToContent}</a>

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 overflow-y-auto bg-primary px-3 py-5 md:flex">
        {brand}
        <div className="flex-1">{navList(setTab)}</div>
        {footer}
      </aside>

      {/* Phone top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur md:hidden">
        <img src={logo} alt="" className="h-9 w-9 object-contain" />
        <p className="flex-1 truncate font-semibold">{current.label}</p>
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild><Button variant="outline" size="icon" aria-label={t.navMenu} className="h-11 w-11"><Menu /></Button></SheetTrigger>
          <SheetContent side={ur ? "left" : "right"} dir={ur ? "rtl" : "ltr"} className={`w-[86%] max-w-xs overflow-y-auto border-0 bg-primary p-4 text-primary-foreground [&>button]:text-primary-foreground [&>button]:opacity-90 ${ur ? "font-urdu leading-loose" : "font-sans"}`}>
            <SheetHeader className="sr-only"><SheetTitle>{t.navMenu}</SheetTitle></SheetHeader>
            <div className="flex min-h-full flex-col gap-6 pt-2">{brand}<div className="flex-1">{navList(setTab)}</div>{footer}</div>
          </SheetContent>
        </Sheet>
      </header>

      <main id="admin-main" className="min-w-0 flex-1 px-4 pb-28 pt-5 md:px-8 md:pb-12 md:pt-8">
        <div className="mx-auto max-w-6xl">{body}</div>
      </main>

      {/* Phone bottom bar: the four daily sections + menu */}
      <nav aria-label={t.navMenu} className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {bottom.map((item) => {
          const active = item.id === tab;
          const Icon = item.icon;
          return (
            <button key={item.id} type="button" onClick={() => setTab(item.id)} aria-current={active ? "page" : undefined}
              className={`relative flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 px-1 text-[11px] leading-tight transition-colors ${active ? "font-semibold text-primary" : "text-muted-foreground"}`}>
              {active && <span aria-hidden="true" className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-accent" />}
              <span className="relative"><Icon className="h-5 w-5" aria-hidden="true" />
                {!!item.badge && <span className={`absolute -end-2.5 -top-1.5 min-w-4 rounded-full px-1 text-center text-[10px] font-bold leading-4 ${item.badgeTone === "red" ? "bg-destructive text-destructive-foreground" : "bg-accent text-accent-foreground"}`}>{item.badge}</span>}
              </span>
              <span className="max-w-full truncate">{item.label}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => setMenuOpen(true)} className={`flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 px-1 text-[11px] ${bottom.some((b) => b.id === tab) ? "text-muted-foreground" : "font-semibold text-primary"}`}>
          <Menu className="h-5 w-5" aria-hidden="true" /><span>{t.navMore}</span>
        </button>
      </nav>

      <AlertDialog open={askSignOut} onOpenChange={setAskSignOut}>
        <AlertDialogContent dir={ur ? "rtl" : "ltr"} className={ur ? "font-urdu leading-loose" : "font-sans"}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.unsavedLeaveTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.unsavedSignOutBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.unsavedKeepEditing}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { drafts.clear(); void getSupabase().auth.signOut(); }}>{t.unsavedSignOut}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </DraftStore.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Overview                                                         */
/* ------------------------------------------------------------------ */
function Overview({ content, enquiries, accounts, reloadAccounts, ctx, go, quick }: { content: SiteContent; enquiries: Enquiry[] | null; accounts: Accounts | null; reloadAccounts: () => Promise<void>; ctx: AccountsCtx; go: (t: TabId) => void; quick: (a: "invoice" | "agency") => void }) {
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

  const newOnes = enquiries?.filter((e) => e.status === "new") ?? [];
  const oldestNew = newOnes.reduce<string | null>((m, e) => (!m || e.created_at < m ? e.created_at : m), null);
  const strip: StripData = {
    newCount: enquiries ? newOnes.length : null,
    oldestNewDays: oldestNew ? Math.max(0, Math.floor((Date.now() - new Date(oldestNew).getTime()) / 86_400_000)) : null,
    waiting: enquiries ? count("new") + count("contacted") : null,
    next: next ? {
      name: l(next.name),
      when: next.exactDate ? new Date(next.exactDate + "T00:00:00").toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { day: "numeric", month: "short" }) : l(next.approxMonth),
      seats: typeof next.seatsLeft === "number" ? fill(t.ovSeats, { n: next.seatsLeft }) : "",
    } : null,
  };
  const today = new Date().toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="space-y-8">
      <section className="overflow-hidden rounded-xl bg-primary p-5 text-primary-foreground shadow-sm md:p-7">
        <p className="text-sm text-primary-foreground/65">{today}</p>
        <h1 className="mt-1 font-display text-3xl md:text-4xl">{t.greeting}</h1>
        <p className="mt-2 max-w-xl text-primary-foreground/80">{t.ovToday}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="gold" onClick={() => quick("invoice")}><FileText /> {t.qaInvoice}</Button>
          <Button variant="heroOutline" onClick={() => quick("agency")}><Building2 /> {t.qaAgency}</Button>
          <Button variant="heroOutline" onClick={() => go("enquiries")}><Inbox /> {t.qaEnquiries}</Button>
        </div>
      </section>

      <DemoBanner data={accounts} reload={reloadAccounts} />
      <OverviewDashboard data={accounts} ctx={ctx} reload={reloadAccounts} strip={strip} go={go} />

      {todos.length > 0 && (
        <details className="group rounded-xl border border-border bg-card px-5 py-3 shadow-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2 font-semibold"><CircleAlert className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />{fill(t.dbWebsiteTodo, { n: todos.length })}</span>
            <span className="text-sm font-semibold text-secondary group-open:hidden">{t.dbSeeList}</span>
          </summary>
          <ul className="mt-2 divide-y divide-border">{todos.map((td) => (
            <li key={td.text} className="flex items-center justify-between gap-3 py-2.5">
              <span>{td.text}</span>
              <Button variant="outline" size="sm" onClick={() => go(td.tab)}>{t.fixThis}</Button>
            </li>))}</ul>
        </details>
      )}
    </div>
  );
}


/* ------------------------------------------------------------------ */
/* Enquiries (2. ready-made WhatsApp replies)                          */
/* ------------------------------------------------------------------ */
type EnquiryFilter = "open" | "new" | "contacted" | "booked" | "closed" | "all";
const STATUS_DOT: Record<string, string> = { new: "bg-accent", contacted: "bg-secondary", booked: "bg-success", closed: "bg-muted-foreground/40" };

function Enquiries({ rows, setRows, reload, packages, onInvoice, onQuote }: { rows: Enquiry[] | null; setRows: (fn: (r: Enquiry[] | null) => Enquiry[] | null) => void; reload: () => Promise<void>; packages: SiteContent["packages"]; onInvoice: (e: Enquiry) => void; onQuote: (e: Enquiry) => void }) {
  const { t, lang } = useAdminI18n();
  const [filter, setFilter] = useState<EnquiryFilter>("open");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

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
  const counts = Object.fromEntries(ENQUIRY_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<string, number>;
  const statusLabel = (s: string) => t[`st_${s}` as keyof AdminDict] ?? s;
  const q = query.trim().toLowerCase();
  const visible = rows
    .filter((r) => filter === "all" || (filter === "open" ? r.status === "new" || r.status === "contacted" : r.status === filter))
    .filter((r) => !q || [r.name, r.phone, r.package ?? "", r.message ?? "", r.preferred_month ?? ""].some((v) => v.toLowerCase().includes(q)));
  const chips: Array<Chip<EnquiryFilter>> = [
    { value: "open", label: t.filterOpenShort, count: (counts["new"] ?? 0) + (counts["contacted"] ?? 0), tone: "gold" },
    { value: "new", label: statusLabel("new"), count: counts["new"] ?? 0, tone: "gold" },
    { value: "contacted", label: statusLabel("contacted"), count: counts["contacted"] ?? 0 },
    { value: "booked", label: statusLabel("booked"), count: counts["booked"] ?? 0, tone: "green" },
    { value: "closed", label: statusLabel("closed"), count: counts["closed"] ?? 0 },
    { value: "all", label: t.filterAll, count: rows.length },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h1 className="font-display text-2xl">{t.enqTitle}</h1><p className="mt-1 text-sm text-muted-foreground">{t.enqHelp2}</p></div>
        <Button variant="outline" onClick={() => void reload()}><RefreshCw /> {t.refresh}</Button>
      </div>
      <FilterChips chips={chips} value={filter} onChange={(v) => { setFilter(v); setOpenId(null); }} label={t.filterLabel} />
      <input type="search" dir="auto" className="field h-11" placeholder={t.enqSearch} aria-label={t.enqSearch} value={query} onChange={(e) => setQuery(e.target.value)} />

      {!visible.length ? <Card><p className="text-muted-foreground">{q ? t.enqNoMatch : t.enqEmpty}</p></Card> : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          {visible.map((r) => {
            const open = openId === r.id;
            const facts = [r.package && r.package !== "Not sure yet" ? r.package : null, r.travellers ? fill(t.enqPeople, { n: r.travellers }) : null, r.preferred_month].filter(Boolean).join(" · ");
            return (
              <li key={r.id} className={open ? "bg-muted/30" : ""}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[r.status] ?? "bg-muted"}`} aria-hidden="true" />
                  <button type="button" onClick={() => setOpenId(open ? null : r.id)} aria-expanded={open} className="min-w-0 flex-1 cursor-pointer text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className={`truncate ${r.status === "new" ? "font-bold" : "font-semibold"}`}><bdi dir="auto">{r.name}</bdi></span>
                      <span className="text-xs text-muted-foreground">{ago(r.created_at, lang)}{r.language === "ur" ? ` · ${t.sentInUrdu}` : ""}</span>
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">{facts || t.enqNoDetails}{r.message ? ` — ${r.message}` : ""}</span>
                  </button>
                  <span className="hidden shrink-0 rounded-full border border-border px-2.5 py-0.5 text-xs font-bold text-muted-foreground sm:inline">{statusLabel(r.status)}</span>
                  {r.phone && <Button asChild variant="outline" size="icon" className="h-10 w-10 shrink-0" aria-label={fill(t.enqCall, { name: r.name })}><a href={`tel:${r.phone.replace(/[^+0-9]/g, "")}`}><Phone /></a></Button>}
                  <ChevronDown className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                </div>
                {open && <EnquiryDetail r={r} packages={packages} statusLabel={statusLabel} update={update} remove={remove} onInvoice={onInvoice} onQuote={onQuote} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function EnquiryDetail({ r, packages, statusLabel, update, remove, onInvoice, onQuote }: {
  r: Enquiry; packages: SiteContent["packages"]; statusLabel: (s: string) => string; update: (id: string, p: Partial<Enquiry>) => Promise<void>; remove: (id: string) => Promise<void>;
  onInvoice: (e: Enquiry) => void; onQuote: (e: Enquiry) => void;
}) {
  const { t, lang } = useAdminI18n();
  const [replying, setReplying] = useState(false);
  return (
    <div className="space-y-4 border-t border-border px-4 pb-4 pt-3 sm:ps-10">
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">{t.acPhone}</dt><dd><bdi dir="ltr">{r.phone || "—"}</bdi></dd></div>
        <div><dt className="text-xs text-muted-foreground">{t.package}</dt><dd>{r.package || "—"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t.travellers}</dt><dd>{r.travellers ?? "—"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t.month}</dt><dd>{r.preferred_month || "—"}</dd></div>
      </dl>
      {r.message && <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm" dir="auto">{r.message}</p>}
      <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString(lang === "ur" ? "ur-PK" : "en-GB", DATE_TIME)}</p>

      <div>
        <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.statusLabel}</p>
        <div role="group" aria-label={t.statusLabel} className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-background p-1">
          {ENQUIRY_STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={r.status === s} onClick={() => void update(r.id, { status: s })}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-semibold ${r.status === s ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
              <span className={`h-2 w-2 rounded-full ${STATUS_DOT[s]}`} aria-hidden="true" />{statusLabel(s)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {r.phone && <Button variant="whatsapp" onClick={() => setReplying((v) => !v)} aria-expanded={replying}><MessageCircle /> {t.enqReply}</Button>}
        <Button variant="gold" onClick={() => onQuote(r)}><Calculator /> {t.enqMakeQuote}</Button>
        <Button variant="outline" onClick={() => onInvoice(r)}><FileText /> {t.acFromEnquiry}</Button>
        <ConfirmDelete onConfirm={() => void remove(r.id)} />
      </div>
      {replying && <ReplyBar enquiry={r} packages={packages} onSent={() => { if (r.status === "new") void update(r.id, { status: "contacted" }); }} />}
      <NoteField initial={r.admin_note ?? ""} onSave={(admin_note) => update(r.id, { admin_note: admin_note || null })} />
    </div>
  );
}

function ReplyBar({ enquiry, packages, onSent }: { enquiry: Enquiry; packages: SiteContent["packages"]; onSent: () => void }) {
  const { t } = useAdminI18n();
  const [kind, setKind] = useState<ReplyKind>("thanks");
  const [replyLang, setReplyLang] = useState<ReplyLang>(enquiry.language === "ur" ? "ur" : "en");
  const text = buildReply(kind, replyLang, enquiry, packages);

  return (
    <div className="rounded-md border border-border bg-muted/50 p-3">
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
    <div className="flex gap-2">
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
  const [items, setItems] = useDraft("packages", value);
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, patch: Patch<SiteContent["packages"][number]>) => setItems(items.map((p, j) => (j === i ? applyPatch(p, patch) : p)));

  return (
    <EditorFrame contentKey="packages" title={t.pkTitle} help={t.pkHelp} note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      onRestore={(v) => setItems(Array.isArray(v) ? (v as SiteContent["packages"]) : items)}>
      <div className={open === null ? "grid gap-4 md:grid-cols-2 xl:grid-cols-3" : "space-y-4"}>
      {items.map((p, i) => open !== i ? (open === null && (
        <Card key={p.id} className={`flex flex-col ${p.featured ? "border-accent" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><h2 className="font-display text-xl">{p.name.en || p.id}</h2><p dir="rtl" className="font-urdu text-sm text-muted-foreground">{p.name.ur}</p></div>
            {p.badge?.en && <span className="shrink-0 rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold text-accent-foreground">{p.badge.en}</span>}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{p.duration.en}</p>
          <p className={`mt-1 text-lg font-bold ${/enquiry/i.test(p.price.en) || !p.price.en.trim() ? "text-[#8a5a12]" : ""}`}>{p.price.en || "—"}</p>
          {(/enquiry/i.test(p.price.en) || !p.price.en.trim()) && <p className="text-xs text-[#8a5a12]">{t.pkNoPrice}</p>}
          <ul className="mt-3 flex-1 space-y-1 text-sm">{p.features.filter((f) => f.en).map((f, k) => <li key={k} className="flex gap-2"><CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />{f.en}</li>)}</ul>
          <Button variant="outline" className="mt-4" onClick={() => setOpen(i)}><Pencil /> {t.pbEdit}</Button>
        </Card>
      )) : (
        <Card key={p.id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl">{p.name.en || p.id}</h2>
            <Button variant="outline" size="sm" onClick={() => setOpen(null)}><ChevronUp /> {t.pkDoneEditing}</Button>
          </div>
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
      </div>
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
  const [items, setItems] = useDraft("departures", value);
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, patch: Patch<Departure>) => setItems(items.map((d, j) => (j === i ? applyPatch(d, patch) : d)));
  const move = (i: number, by: number) => { const j = i + by; if (j < 0 || j >= items.length) return; const next = [...items]; [next[i], next[j]] = [next[j]!, next[i]!]; setItems(next); if (open === i) setOpen(j); };
  const statusTone: Record<DepartureStatus, string> = { "Booking open": "bg-success/12 text-success border-success/30", "Few seats left": "bg-accent/20 text-[#8a5a12] border-accent/50", Full: "bg-destructive/10 text-destructive border-destructive/30", "Dates to be announced": "bg-muted text-muted-foreground border-border" };

  return (
    <EditorFrame contentKey="departures" title={t.depTitle} help={t.depHelp} note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      onRestore={(v) => setItems(Array.isArray(v) ? (v as Departure[]) : items)}
      extra={<Button variant="outline" onClick={() => { setItems([...items, blankDeparture()]); setOpen(items.length); }}><Plus /> {t.addGroup}</Button>}>
      {!items.length && <Card><p className="text-muted-foreground">{t.noGroups}</p></Card>}
      {items.map((d, i) => open !== i ? (
        <div key={i} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
          <span className="w-6 text-center font-display text-lg text-muted-foreground">{i + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{(lang === "ur" ? d.name.ur || d.name.en : d.name.en) || t.untitled}{i < 3 && <span className="ms-2 rounded-full bg-secondary/10 px-2 py-0.5 text-[11px] font-bold text-secondary">{t.depOnHome}</span>}</span>
            <span className="block text-sm text-muted-foreground">{d.exactDate || (lang === "ur" ? d.approxMonth.ur || d.approxMonth.en : d.approxMonth.en) || "—"}{typeof d.seatsLeft === "number" ? ` · ${fill(t.ovSeats, { n: d.seatsLeft })}` : ""}{d.durations.length ? ` · ${d.durations.join(" / ")} ${t.depDays}` : ""}</span>
          </span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusTone[d.status]}`}>{t[STATUSES.find(([st]) => st === d.status)?.[1] ?? "ds_tba"]}</span>
          <span className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp}><ArrowUp /></Button>
            <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t.moveDown}><ArrowDown /></Button>
            <Button variant="outline" size="sm" onClick={() => setOpen(i)}><Pencil /> {t.pbEdit}</Button>
          </span>
        </div>
      ) : (
        <Card key={i} className="border-accent">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl">{i + 1}. {(lang === "ur" ? d.name.ur || d.name.en : d.name.en) || t.untitled}</h2>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp}><ArrowUp /></Button>
              <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t.moveDown}><ArrowDown /></Button>
              <ConfirmDelete label={t.remove} onConfirm={() => { setItems(items.filter((_, j) => j !== i)); setOpen(null); }} />
              <Button variant="outline" size="sm" onClick={() => setOpen(null)}><ChevronUp /> {t.pkDoneEditing}</Button>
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
  const [est, setEst] = useDraft("estimator", value);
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
      <EstimatorExample est={est} />
      <Card><h2 className="font-display text-xl">{fill(t.estBase, { cur: est.currency })}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("baseRates", "standard", t.estStandard)}{num("baseRates", "extended", t.estExtended)}{num("baseRates", "family", t.estFamily)}
      </div></Card>
      <Card><h2 className="font-display text-xl">{t.estHotel}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("hotelMultiplier", "close", t.estClose, t.usually1)}{num("hotelMultiplier", "walking", t.estWalking)}{num("hotelMultiplier", "shuttle", t.estShuttle)}
      </div></Card>
      <Card><h2 className="font-display text-xl">{t.estRoom}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("roomMultiplier", "double", t.estDouble, t.usually1)}{num("roomMultiplier", "triple", t.estTriple)}{num("roomMultiplier", "quad", t.estQuad)}
      </div></Card>
      <Card><h2 className="font-display text-xl">{t.estSeason}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("seasonMultiplier", "normal", t.estNormal, t.usually1)}{num("seasonMultiplier", "ramadan", t.estRamadan)}{num("seasonMultiplier", "winter", t.estWinter)}
      </div></Card>
      <Card><div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.estCurrency}><input dir="ltr" className="field text-start" value={est.currency} onChange={(e) => setEst({ ...est, currency: e.target.value })} /></Field>
        <Field label={t.estRange} hint={t.estRangeHint}><input dir="ltr" className="field text-start" type="number" min={0} max={0.5} step="0.01" value={est.rangeSpread} onChange={(e) => setEst({ ...est, rangeSpread: Math.min(0.5, Math.max(0, Number(e.target.value) || 0)) })} /></Field>
      </div></Card>
    </EditorFrame>
  );
}

function EstimatorExample({ est }: { est: SiteContent["estimator"] }) {
  const { t } = useAdminI18n();
  const [pkg, setPkg] = useState<"standard" | "extended" | "family">("extended");
  const [hotel, setHotel] = useState<"close" | "walking" | "shuttle">("close");
  const [room, setRoom] = useState<"double" | "triple" | "quad">("double");
  const [season, setSeason] = useState<"normal" | "ramadan" | "winter">("normal");
  const factors = [est.baseRates?.[pkg], est.hotelMultiplier?.[hotel], est.roomMultiplier?.[room], est.seasonMultiplier?.[season]];
  const per = factors.every((f) => typeof f === "number" && f > 0) ? (factors as number[]).reduce((a, b) => a * b, 1) : null;
  const spread = typeof est.rangeSpread === "number" ? est.rangeSpread : 0.08;
  const fmt = (n: number) => `${est.currency} ${(Math.round(n / 1000) * 1000).toLocaleString("en-IN")}`;
  const sel = <T extends string>(label: string, v: T, set: (x: T) => void, opts: Array<[T, string]>) => (
    <Field label={label}><select className="field" value={v} onChange={(e) => set(e.target.value as T)}>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
  );
  return (
    <Card className="border-secondary/40 bg-secondary/5">
      <h2 className="font-display text-xl">{t.estExample}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t.estExampleHelp}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {sel(t.estPkg, pkg, setPkg, [["standard", t.estStandard], ["extended", t.estExtended], ["family", t.estFamily]])}
        {sel(t.estHotel, hotel, setHotel, [["close", t.estClose], ["walking", t.estWalking], ["shuttle", t.estShuttle]])}
        {sel(t.estRoom, room, setRoom, [["double", t.estDouble], ["triple", t.estTriple], ["quad", t.estQuad]])}
        {sel(t.estSeason, season, setSeason, [["normal", t.estNormal], ["ramadan", t.estRamadan], ["winter", t.estWinter]])}
      </div>
      <div className="mt-4 rounded-lg bg-card p-4">
        {per ? <><p className="text-sm text-muted-foreground">{t.estVisitorSees}</p><p className="text-2xl font-extrabold tabular-nums"><bdi dir="ltr">{fmt(per * (1 - spread))} – {fmt(per * (1 + spread))}</bdi></p><p className="text-xs text-muted-foreground">{t.estPerPerson}</p></>
          : <p className="font-semibold text-[#8a5a12]">{t.estVisitorQuote}</p>}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Payment                                                             */
/* ------------------------------------------------------------------ */
const PAYMENT_FIELDS = ["bankName", "accountTitle", "accountNumber", "iban", "jazzCash", "easypaisa"] as const;

function PaymentEditor({ value, note, onSave }: EditorProps<SiteContent["payment"]>) {
  const { t } = useAdminI18n();
  const [pay, setPay] = useDraft("payment", value);
  return (
    <EditorFrame contentKey="payment" title={t.payTitle} help={t.payHelp} note={note} dirty={pay !== value} onSave={() => onSave(pay)} onReset={() => setPay(value)}
      onRestore={(v) => setPay({ ...value, ...(v as object) } as SiteContent["payment"])}>
      {!PAYMENT_FIELDS.some((k) => String(pay[k] ?? "").trim()) && <p role="status" className="rounded-lg border border-accent/60 bg-accent/10 p-4 text-sm"><b>{t.payEmptyTitle}</b> {t.payEmptyHelp}</p>}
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
const GALLERY_TYPES = ["image/jpeg", "image/png", "image/webp"];

function GalleryEditor({ value, note, onSave }: EditorProps<SiteContent["gallery"]>) {
  const { t } = useAdminI18n();
  const [items, setItems] = useDraft("gallery", value);
  const [progress, setProgress] = useState<{ i: number; n: number } | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const set = (i: number, patch: Partial<SiteContent["gallery"][number]>) => setItems(items.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  /** Upload, then publish straight away so the photo is on the website without another step. */
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    const supabase = getSupabase();
    const added: SiteContent["gallery"] = [];
    const problems: string[] = [];
    for (const [idx, file] of list.entries()) {
      setProgress({ i: idx + 1, n: list.length });
      if (!GALLERY_TYPES.includes(file.type)) { problems.push(fill(t.galBadType, { name: file.name })); continue; }
      if (file.size > MAX_INPUT_BYTES) { problems.push(fill(t.tooBig, { name: file.name })); continue; }
      try {
        const img = await prepareImage(file);
        const safe = img.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(-60);
        const path = `${Date.now()}-${safe}`;
        const { error } = await supabase.storage.from(GALLERY_BUCKET).upload(path, img.blob, { contentType: img.type, upsert: false });
        if (error) { problems.push(`${file.name}: ${error.message}`); continue; }
        const { data } = supabase.storage.from(GALLERY_BUCKET).getPublicUrl(path);
        added.push({ src: data.publicUrl, caption: { en: "", ur: "" }, season: "" });
      } catch (err) {
        problems.push(err instanceof ImageReadError ? fill(t.notImage, { name: file.name }) : `${file.name}: ${String(err)}`);
      }
    }
    setProgress(null);
    setErrors(problems);
    if (added.length) {
      const next = [...items, ...added];
      setItems(next);
      if (await onSave(next)) toast.success(fill(t.uploaded, { n: added.length }));
    }
  }

  /** Take the photo off the website, then delete its file – only once the website no longer uses it (audit P1-1). */
  async function removeAt(i: number) {
    const item = items[i];
    if (!item) return;
    setBusyDelete(true);
    const next = items.filter((_, j) => j !== i);
    const result = await removePublishedPhoto({
      src: item.src, bucket: GALLERY_BUCKET, publish: () => onSave(next),
      // The file is kept while the live site or any restorable version still points at it.
      loadReferences: () => loadPhotoReferences(getSupabase() as unknown as Parameters<typeof loadPhotoReferences>[0]),
      deleteFile: (path) => getSupabase().storage.from(GALLERY_BUCKET).remove([path]),
    });
    if (result !== "not_published") setItems(next);
    // Off the website, but storage didn't confirm the file is gone: say so rather than imply it was deleted.
    if (result === "file_not_confirmed" || result === "removed_file_kept") toast.warning(t.galFileNotConfirmed, { duration: 10000 });
    setBusyDelete(false);
    setConfirming(null);
  }
  const move = (i: number, by: number) => { const j = i + by; if (j < 0 || j >= items.length) return; const next = [...items]; [next[i], next[j]] = [next[j]!, next[i]!]; setItems(next); };

  /** Load an older version into the editor, leaving out pictures whose file no longer exists. */
  async function restoreVersion(v: unknown) {
    if (!Array.isArray(v)) return;
    const list = (v as SiteContent["gallery"]).filter((g) => g && typeof g.src === "string");
    const { kept, missing } = await checkRestorable(list, (src) => publicFileExists(src));
    setItems(kept);
    if (missing.length) toast.warning(fill(t.galRestoreMissing, { n: missing.length }), { duration: 10000 });
  }

  return (
    <EditorFrame contentKey="gallery" title={t.galTitle} help={t.galHelp} note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      onRestore={(v) => void restoreVersion(v)}
      >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
        <div className="max-w-3xl">
          <h2 className="flex items-center gap-2 font-display text-xl"><Users className="h-5 w-5 text-secondary" aria-hidden="true" /> {t.galGroupTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.galGroupHelp}</p>
        </div>
        <label className={`inline-flex h-11 items-center gap-2 rounded-md bg-accent px-5 text-sm font-bold text-accent-foreground shadow-sm transition-colors focus-within:ring-2 focus-within:ring-secondary ${progress ? "cursor-wait opacity-80" : "cursor-pointer hover:bg-accent/90"}`}><ImagePlus className="h-4 w-4" /> {progress ? fill(t.uploading, progress) : t.galUploadButton}<input type="file" accept={GALLERY_TYPES.join(",")} multiple className="sr-only" disabled={!!progress} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} /></label>
      </div>
      <p className="text-sm text-muted-foreground">{t.galRules}</p>
      {errors.length > 0 && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-semibold text-destructive">{t.galNotUploaded}</p>
          <ul className="mt-1 list-disc ps-5">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setErrors([])}>{t.close}</Button>
        </div>
      )}
      {!items.length && <Card><p className="text-muted-foreground">{t.galEmpty}</p></Card>}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((g, i) => (
          <li key={g.src} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm">
            <img src={g.src} alt={g.caption.en || fill(t.galPhotoN, { n: i + 1 })} loading="lazy" className="aspect-[4/3] w-full bg-muted object-cover" />
            <div className="grid flex-1 content-start gap-2 p-3">
              <input dir="ltr" aria-label={t.capEn} className="field h-10 py-0 text-start font-sans text-sm" placeholder={t.capEn} value={g.caption.en} onChange={(e) => set(i, { caption: { ...g.caption, en: e.target.value } })} />
              <input dir="rtl" aria-label={t.capUr} className="field h-10 py-0 text-sm font-urdu" placeholder={t.capUr} value={g.caption.ur} onChange={(e) => set(i, { caption: { ...g.caption, ur: e.target.value } })} />
              <input dir="auto" aria-label={t.seasonPh} className="field h-10 py-0 text-sm" placeholder={t.seasonPh} value={g.season} onChange={(e) => set(i, { season: e.target.value })} />
              {confirming === i ? (
                <div role="alertdialog" aria-label={t.galDeleteTitle} className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                  <p className="font-semibold">{t.galDeleteConfirm}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button variant="destructive" size="sm" disabled={busyDelete} onClick={() => void removeAt(i)}><Trash2 /> {busyDelete ? t.saving : t.galDeleteYes}</Button>
                    <Button variant="outline" size="sm" disabled={busyDelete} onClick={() => setConfirming(null)}>{t.galKeep}</Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp}><ArrowUp /></Button>
                  <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t.moveDown}><ArrowDown /></Button>
                  <Button variant="ghost" size="sm" className="ms-auto text-destructive hover:text-destructive" onClick={() => setConfirming(i)}><Trash2 /> {t.galDelete}</Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </EditorFrame>
  );
}

/** Umrah package advertisements: their own list ("posters"), shown on the Packages page only. */
function PostersEditor({ value, note, onSave }: EditorProps<SiteContent["posters"]>) {
  const { t } = useAdminI18n();
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ i: number; n: number } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const titleOf = (p: SiteContent["posters"][number]) => titles[p.src] ?? p.title;

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    const supabase = getSupabase();
    const added: SiteContent["posters"] = [];
    const problems: string[] = [];
    for (const [idx, file] of list.entries()) {
      setProgress({ i: idx + 1, n: list.length });
      if (!GALLERY_TYPES.includes(file.type)) { problems.push(fill(t.galBadType, { name: file.name })); continue; }
      if (file.size > MAX_INPUT_BYTES) { problems.push(fill(t.tooBig, { name: file.name })); continue; }
      try {
        const img = await prepareImage(file, POSTER_OPTIONS);
        const safe = img.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(-60);
        const path = `posters/${Date.now()}-${safe}`;
        const { error } = await supabase.storage.from(GALLERY_BUCKET).upload(path, img.blob, { contentType: img.type, upsert: false });
        if (error) { problems.push(`${file.name}: ${error.message}`); continue; }
        const { data } = supabase.storage.from(GALLERY_BUCKET).getPublicUrl(path);
        added.push({ src: data.publicUrl, title: "" });
      } catch (err) {
        problems.push(err instanceof ImageReadError ? fill(t.notImage, { name: file.name }) : `${file.name}: ${String(err)}`);
      }
    }
    setProgress(null);
    setErrors(problems);
    if (added.length && await onSave([...added, ...value])) toast.success(fill(t.posUploaded, { n: added.length }));
  }

  async function remove(src: string) {
    setBusy(true);
    // Publish without the poster first, then delete its file (audit P1-1).
    const result = await removePublishedPhoto({
      src, bucket: GALLERY_BUCKET, publish: () => onSave(value.filter((p) => p.src !== src)),
      loadReferences: () => loadPhotoReferences(getSupabase() as unknown as Parameters<typeof loadPhotoReferences>[0]),
      deleteFile: (path) => getSupabase().storage.from(GALLERY_BUCKET).remove([path]),
    });
    if (result === "file_not_confirmed" || result === "removed_file_kept") toast.warning(t.posFileNotConfirmed, { duration: 10000 });
    setBusy(false);
    setConfirming(null);
  }
  async function saveTitle(src: string) {
    const next = value.map((p) => (p.src === src ? { ...p, title: (titles[src] ?? p.title).trim() } : p));
    if (await onSave(next)) setTitles((x) => { const { [src]: _drop, ...rest } = x; return rest; });
  }
  const move = (i: number, by: number) => { const j = i + by; if (j < 0 || j >= value.length) return; const next = [...value]; [next[i], next[j]] = [next[j]!, next[i]!]; void onSave(next); };

  return (
    <section aria-labelledby="posters-title" className="mt-10 space-y-4 border-t-2 border-border pb-24 pt-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 id="posters-title" className="flex items-center gap-2 font-display text-xl"><Megaphone className="h-5 w-5 text-secondary" aria-hidden="true" /> {t.posTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.posHelp}</p>
          <p className="mt-1 text-xs text-muted-foreground">{note}</p>
        </div>
        <label className={`inline-flex h-11 items-center gap-2 rounded-md bg-accent px-5 text-sm font-bold text-accent-foreground shadow-sm transition-colors focus-within:ring-2 focus-within:ring-secondary ${progress ? "cursor-wait opacity-80" : "cursor-pointer hover:bg-accent/90"}`}>
          <ImagePlus className="h-4 w-4" /> {progress ? fill(t.uploading, progress) : t.posUpload}
          <input type="file" accept={GALLERY_TYPES.join(",")} multiple className="sr-only" disabled={!!progress} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">{t.posRules}</p>
      {errors.length > 0 && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-semibold text-destructive">{t.galNotUploaded}</p>
          <ul className="mt-1 list-disc ps-5">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setErrors([])}>{t.close}</Button>
        </div>
      )}
      {!value.length && <Card><p className="text-muted-foreground">{t.posEmpty}</p></Card>}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {value.map((p, i) => {
          const changed = titleOf(p).trim() !== p.title;
          return (
            <li key={p.src} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm">
              <div className="flex h-72 items-center justify-center bg-muted p-2"><img src={p.src} alt={p.title || fill(t.posPosterN, { n: i + 1 })} loading="lazy" className="max-h-full max-w-full object-contain" /></div>
              <div className="grid flex-1 content-start gap-2 p-3">
                <label className="grid gap-1 text-sm font-semibold">{t.posTitleLabel}
                  <span className="flex gap-2">
                    <input dir="auto" className="field h-10 py-0 text-sm font-normal" placeholder={t.posTitlePh} maxLength={120} value={titleOf(p)} onChange={(e) => setTitles((x) => ({ ...x, [p.src]: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter" && changed) void saveTitle(p.src); }} />
                    {changed && <Button variant="navy" size="sm" className="h-10" onClick={() => void saveTitle(p.src)}><Save /> {t.save}</Button>}
                  </span>
                </label>
                {confirming === p.src ? (
                  <div role="alertdialog" aria-label={t.posDeleteTitle} className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                    <p className="font-semibold">{t.posDeleteConfirm}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button variant="destructive" size="sm" disabled={busy} onClick={() => void remove(p.src)}><Trash2 /> {busy ? t.saving : t.galDeleteYes}</Button>
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirming(null)}>{t.galKeep}</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp}><ArrowUp /></Button>
                    <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === value.length - 1} aria-label={t.moveDown}><ArrowDown /></Button>
                    <Button variant="ghost" size="sm" className="ms-auto text-destructive hover:text-destructive" onClick={() => setConfirming(p.src)}><Trash2 /> {t.galDelete}</Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Version history                                                  */
/* ------------------------------------------------------------------ */
type HistoryRow = { id: number; value: unknown; saved_at: string; saved_by_email: string | null };

function HistoryPanel({ contentKey, onRestore, onClose }: { contentKey: ContentKey; onRestore: (v: unknown) => void; onClose: () => void }) {
  const { t, lang } = useAdminI18n();
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().from("site_content_history").select("id,value,saved_at,saved_by_email").eq("key", contentKey).order("saved_at", { ascending: false }).order("id", { ascending: false }).limit(30);
    // A failed load is shown as an error with Try again, not as "no saved versions" (audit P0-3).
    if (error) { setError(error.message || "Network error"); return; }
    setError("");
    setRows((data ?? []) as HistoryRow[]);
  }, [contentKey]);
  useEffect(() => { void load(); }, [load]);

  return (
    <Card className="border-secondary/40">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="font-display text-xl">{t.historyTitle}</h2><p className="mt-1 text-sm text-muted-foreground">{t.historyHelp}</p></div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label={t.close}><X /></Button>
      </div>
      {error && !rows ? <div className="mt-3"><LoadError title={fill(t.historyError, { msg: "" }).replace(/[:：]\s*$/, "")} detail={error} onRetry={load} /></div>
        : !rows ? <p role="status" className="mt-3 text-muted-foreground">{t.loading}</p>
        : !rows.length ? <p className="mt-3 text-muted-foreground">{t.historyEmpty}</p>
        : <ul className="mt-3 divide-y divide-border">{rows.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span className="text-sm">
                <span className="font-semibold">{new Date(r.saved_at).toLocaleString(lang === "ur" ? "ur-PK" : "en-GB", DATE_TIME)}</span>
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

/**
 * Local editable copy that resets when the saved value changes.
 * Unsaved edits are also kept in the dashboard's DraftStore under `key`, so leaving the tab and coming back
 * doesn't lose them (audit P2). Saving or "Undo changes" clears the stored draft.
 */
function useDraft<T>(key: ContentKey, value: T): [T, (v: T) => void] {
  const store = useContext(DraftStore);
  const [draft, setDraftState] = useState<T>(() => (store.has(key) ? (store.get(key) as T) : value));
  const base = useRef(value);
  useEffect(() => {
    if (base.current === value) return;
    base.current = value;
    store.delete(key);
    setDraftState(value);
  }, [key, store, value]);
  const setDraft = useCallback((v: T) => {
    if (v === base.current) store.delete(key); else store.set(key, v);
    setDraftState(v);
  }, [key, store]);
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
        <div className="max-w-3xl"><h1 className="font-display text-2xl">{title}</h1><p className="mt-1 text-sm text-muted-foreground">{help}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}><History /> {t.history}</Button>
          {extra}
        </div>
      </div>
      {showHistory && <HistoryPanel contentKey={contentKey} onRestore={onRestore} onClose={() => setShowHistory(false)} />}
      {children}
      <div className="sticky bottom-20 z-10 md:bottom-4 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
        <span className="me-auto text-sm text-muted-foreground">{dirty ? t.unsaved : t.allSaved}</span>
        <Button variant="ghost" disabled={!dirty || busy} onClick={onReset}>{t.undo}</Button>
        <Button variant="gold" disabled={!dirty || busy} onClick={async () => { setBusy(true); await onSave(); setBusy(false); }}><Save /> {busy ? t.saving : t.save}</Button>
      </div>
    </div>
  );
}

function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-lg border border-border bg-card p-5 shadow-sm ${className}`}>{children}</div>;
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
