import { createFileRoute, Link } from "@tanstack/react-router";
import { departureDay } from "@/lib/departure-day";
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  ArrowDown, ArrowLeft, ArrowUp, Building2, Calculator, CalendarDays, CheckCircle, ChevronDown, ChevronUp, Pencil, Phone, CircleAlert, ExternalLink, FileText, History, Hotel, ImagePlus, Images, Inbox,
  Globe, HandCoins, Info, Landmark, LayoutDashboard, Lock, LogOut, Megaphone, Menu, MessageCircle, Package, Plane, Plus, SlidersHorizontal, RefreshCw, Save, Trash2, TrendingUp, Users, X, type LucideIcon,
} from "lucide-react";
import { toast, Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { GALLERY_BUCKET, getSupabase, SUPABASE_TARGET } from "@/lib/supabase";
import { defaultContent, type ContentKey, type SiteContent } from "@/lib/content";
import { useSiteContent } from "@/lib/use-site-content";
import { checkRestorable, loadPhotoReferences, publicFileExists, removePublishedPhoto } from "@/lib/photo-remove";
import { business, type Departure, type DepartureStatus, type Localized } from "@/lib/site-data";
import { checkAdminAccess, type AdminAccess } from "@/lib/admin-access";
import { ADMIN_LANG_KEY, AdminI18nContext, adminDicts, fill, useAdminI18n, type AdminDict, type AdminLang } from "@/lib/admin-i18n";
import { ImageReadError, MAX_INPUT_BYTES, POSTER_OPTIONS, prepareImage } from "@/lib/image-resize";
import { buildReply, formatMonth, REPLY_KINDS, whatsappReplyUrl, type ReplyKind, type ReplyLang } from "@/lib/reply-templates";
import { InvoicesTab, useAccounts, type Accounts, type AccountsCtx, type InvoicePrefill } from "@/components/admin-accounts";
import { OverviewDashboard, type StripData } from "@/components/admin-dashboard";
import { DuesTab } from "@/components/admin-dues";
import { receivables } from "@/lib/dashboard";
import { DemoBanner } from "@/components/admin-demo";
import { FilterChips, LoadError, Loading, MoreMenu, SectionBoundary, StaleBanner, ago, sectionLoadFailed, type Chip } from "@/components/admin-ui";
import { PackageBuilder, usePackagesData, type QuotePrefill } from "@/components/admin-packages";
import { DraftStore } from "@/components/admin-drafts";
import { ConfirmDialog, DeleteButton, EmptyState, NoMatch, PageHead, Pill } from "@/components/admin-kit";
import { LeaveGuard, type LeaveGuardApi } from "@/components/admin-leave";
import { HOTEL_DRAFT_KEY } from "@/lib/hotel-draft";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import logo from "@/assets/logo.png";
import { DATE_TIME } from "@/lib/admin-format";
import { fetchAll } from "@/lib/fetch-all";
import { adminHash, parseAdminHash, type AdminRoute, type AdminTab } from "@/lib/admin-route";
import { RecordSplit, SPLIT_QUERY, useSplitView } from "@/components/admin-layout";
// The redesign's stylesheet: linked from this route only, so the public website never loads it.
import khCss from "@/styles/admin-kh.css?url";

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
    links: [{ rel: "stylesheet", href: khCss }],
  }),
  component: AdminPage,
});

type TabId = AdminTab;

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
  // null = not known yet (or signed out); "error" = the check could not be made, so access is unverified.
  const [access, setAccess] = useState<AdminAccess | null>(null);
  const [checkRun, setCheckRun] = useState(0); // Try again asks once more
  const verifiedUser = useRef<string | null>(null); // the account the last successful check was for

  useEffect(() => {
    // Not connected to any database (src/lib/supabase-target.ts): show the sign-in form with its notice straight away.
    if (SUPABASE_TARGET.source === "blocked") { setReady(true); return; }
    const supabase = getSupabase();
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Ask the database whether this account is an admin, again whenever the session changes (sign-in, token
  // refresh). Only an explicit yes shows the admin; an explicit no shows "No admin access"; when no answer can
  // be had, the person stays signed in and sees "Couldn't check admin access" with Try again. While a re-check
  // for the same, already-confirmed account is under way the admin stays open, as before.
  useEffect(() => {
    if (!session) { setAccess(null); verifiedUser.current = null; return; }
    const user = session.user.id;
    if (verifiedUser.current !== user) setAccess(null);
    let cancelled = false;
    void checkAdminAccess(() => getSupabase().rpc("is_admin"), { cancelled: () => cancelled }).then((res) => {
      if (res === null) return;
      verifiedUser.current = res === "admin" ? user : null;
      setAccess(res);
    });
    return () => { cancelled = true; };
  }, [session, checkRun]);
  const isAdmin = access === "admin" ? true : access === "denied" ? false : null;

  const ur = lang === "ur";
  const frame = `min-h-screen text-foreground ${ur ? "font-urdu leading-loose" : "font-sans"}`;
  if (ready && session && isAdmin) {
    return (
      <div data-admin-ui="" dir={ur ? "rtl" : "ltr"} lang={lang} className={frame}>
        <Toaster position="top-center" richColors dir={ur ? "rtl" : "ltr"} />
        <Dashboard email={session.user.email ?? ""} />
      </div>
    );
  }

  const langSwitch = (
    <div className="kh-seg" role="group" aria-label={t.language}>
      <button type="button" lang="en" className={!ur ? "kh-segon" : "kh-segoff"} aria-pressed={!ur} onClick={() => setLang("en")}>English</button>
      <button type="button" lang="ur" className={ur ? "kh-segon font-urdu" : "kh-segoff font-urdu"} aria-pressed={ur} onClick={() => setLang("ur")}>اردو</button>
    </div>
  );
  const viewSite = <Link to="/" className="kh-si-site">{t.viewSite} <ExternalLink className="h-4 w-4" aria-hidden="true" /></Link>;

  // Signed in, but not on the admin list (canvas "No admin access").
  if (ready && session && isAdmin === false) {
    return (
      <div data-admin-ui="" dir={ur ? "rtl" : "ltr"} lang={lang} className={`${frame} kh-si-center`}>
        <main className="kh-aside kh-si-card" id="admin-main" tabIndex={-1} aria-labelledby="na">
          <div className="kh-si-head">
            <span className="flex items-center gap-3"><img src={logo} alt="" className="h-[52px] w-[52px] object-contain" /><span className="kh-si-name">Karwan-e-Hasnat</span></span>
            {langSwitch}
          </div>
          <span className="kh-si-lock" aria-hidden="true"><Lock className="h-[18px] w-[18px]" /></span>
          <h1 className="kh-h1" id="na">{t.noAccessTitle}</h1>
          <p style={{ fontSize: 17 }}>{fill(t.noAccessText, { email: "\u0000" }).split("\u0000").flatMap((part, i) => i === 0 ? [part] : [<b key={i}><bdi dir="ltr">{session.user.email ?? ""}</bdi></b>, part])}</p>
          <p className="kh-note"><Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span>{t.naHelp}</span></p>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="navy" className="flex-[1_1_160px]" onClick={() => void getSupabase().auth.signOut()}><LogOut className="rtl:-scale-x-100" /> {t.signOut}</Button>
            <Button variant="outline" asChild className="flex-[1_1_160px]"><Link to="/">{t.viewSite} <ExternalLink aria-hidden="true" /></Link></Button>
          </div>
        </main>
      </div>
    );
  }

  // Signed in, but whether this account is an admin couldn't be checked (network, server): access stays
  // unverified, the person stays signed in, and can try again or sign out themselves.
  if (ready && session && access === "error") {
    return (
      <div data-admin-ui="" dir={ur ? "rtl" : "ltr"} lang={lang} className={`${frame} kh-si-center`}>
        <main className="kh-aside kh-si-card" id="admin-main" tabIndex={-1} aria-labelledby="ae" aria-describedby="ae-text">
          <div className="kh-si-head">
            <span className="flex items-center gap-3"><img src={logo} alt="" className="h-[52px] w-[52px] object-contain" /><span className="kh-si-name">Karwan-e-Hasnat</span></span>
            {langSwitch}
          </div>
          <span className="kh-si-lock" aria-hidden="true"><CircleAlert className="h-[18px] w-[18px]" /></span>
          <h1 className="kh-h1" id="ae">{t.accessErrTitle}</h1>
          <p id="ae-text" role="alert" style={{ fontSize: 17 }}>{fill(t.accessErrText, { email: "\u0000" }).split("\u0000").flatMap((part, i) => i === 0 ? [part] : [<b key={i}><bdi dir="ltr">{session.user.email ?? ""}</bdi></b>, part])}</p>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="navy" className="flex-[1_1_160px]" autoFocus onClick={() => { setAccess(null); setCheckRun((n) => n + 1); }}><RefreshCw /> {t.accessRetry}</Button>
            <Button variant="outline" className="flex-[1_1_160px]" onClick={() => void getSupabase().auth.signOut()}><LogOut className="rtl:-scale-x-100" /> {t.signOut}</Button>
          </div>
          {viewSite}
        </main>
      </div>
    );
  }

  // Loading, checking access, or signed out (canvas "Sign in"): navy welcome panel + the form or a status.
  return (
    <div data-admin-ui="" dir={ur ? "rtl" : "ltr"} lang={lang} className={`${frame} kh-si`}>
      <Toaster position="top-center" richColors dir={ur ? "rtl" : "ltr"} />
      <section className="kh-si-panel">
        <span className="flex items-center gap-3.5"><img src={logo} alt="" className="kh-si-logo" /><span className="kh-si-name" style={{ fontSize: 26 }}>Karwan-e-Hasnat</span></span>
        <div className="flex max-w-[460px] flex-col gap-3.5">
          <p className="kh-si-title">{t.navOfficePanel}</p>
          <p className="kh-si-tag">{t.siTagline}</p>
        </div>
        <span className="kh-si-lic"><bdi>{fill(t.siLicence, { n: business.licence })}</bdi></span>
      </section>
      <main id="admin-main" tabIndex={-1} className="kh-si-main">
        <div className="flex w-full max-w-[420px] flex-col gap-[18px]">
          {!ready || isAdmin === null && session ? (
            <>
              <div className="flex items-center justify-end">{langSwitch}</div>
              <div className="kh-card kh-state" role="status" aria-busy="true">
                <span className="kh-c-skel" style={{ width: "60%", height: 22 }} aria-hidden="true" />
                <p className="kh-state-title">{!ready ? t.loading : t.checkingAccess}</p>
              </div>
            </>
          ) : <LoginForm langSwitch={langSwitch} />}
          {viewSite}
        </div>
      </main>
    </div>
  );
}

function LoginForm({ langSwitch }: { langSwitch: ReactNode }) {
  const { t } = useAdminI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const blocked = SUPABASE_TARGET.source === "blocked";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true); setError("");
    const { error } = await getSupabase().auth.signInWithPassword({ email: String(data.get("email")).trim(), password: String(data.get("password")) });
    setBusy(false);
    if (error) setError(error.message === "Invalid login credentials" ? t.badLogin : error.message);
  }

  return (
    <form onSubmit={submit} aria-labelledby="si" className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="kh-h1" id="si" style={{ fontSize: 38 }}>{t.signIn}</h1>
        {langSwitch}
      </div>
      <p className="kh-mut" style={{ marginTop: -8 }}>{t.siStaffOnly}</p>
      {blocked && <p role="alert" className="kh-err"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span>{t.notConnected}</span></p>}
      <label className="kh-lab" htmlFor="admin-email">{t.email}<input id="admin-email" name="email" type="email" dir="ltr" autoComplete="email" required className="kh-in text-start" aria-invalid={error ? true : undefined} aria-describedby={error ? "si-err" : undefined} /></label>
      <label className="kh-lab" htmlFor="admin-password">{t.password}<input id="admin-password" name="password" type="password" dir="ltr" autoComplete="current-password" required className="kh-in text-start" aria-invalid={error ? true : undefined} aria-describedby={error ? "si-err" : undefined} /></label>
      {error && <p role="alert" id="si-err" className="kh-err"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><span>{error}</span></p>}
      <button type="submit" className="kh-b1" style={{ minHeight: 54, fontSize: 17 }} disabled={busy || blocked} aria-busy={busy || undefined}>{busy ? t.signingIn : t.signIn}</button>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */
type Enquiry = { id: string; created_at: string; name: string; phone: string; package: string | null; travellers: number | null; preferred_month: string | null; message: string | null; language: string | null; status: string; admin_note: string | null };
const ENQUIRY_STATUSES = ["new", "contacted", "booked", "closed"] as const;

function readRoute(): AdminRoute {
  if (typeof window === "undefined") return { tab: "overview", record: null };
  return parseAdminHash(window.location.hash);
}

type NavItem = { id: TabId; label: string; icon: LucideIcon; badge?: number; badgeTone?: "gold" | "red" };

function Dashboard({ email }: { email: string }) {
  const { t, lang, setLang } = useAdminI18n();
  const [tab, setTabState] = useState<TabId>("overview");
  // The open record (invoice number, ticket or agency id…), also kept in the address: #invoices/KH-2026-0018.
  const [record, setRecordState] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addAgencySignal, setAddAgencySignal] = useState(0);
  const site = useSiteContent();
  const { content, savedAt } = site;
  const [enquiries, setEnquiries] = useState<Enquiry[] | null>(null);
  const [enquiriesError, setEnquiriesError] = useState("");
  const { data: accounts, reload: reloadAccounts, error: accountsError } = useAccounts();
  // Unsaved website edits survive switching tabs (audit P2); the browser warns before closing with any left.
  const drafts = useRef(new Map<string, unknown>()).current;
  // Unsaved invoice, ticket, agency and quote forms (see admin-leave.tsx): leaving asks first, nothing auto-saves.
  const dirtyForms = useRef(new Set<string>()).current;
  const [pendingLeave, setPendingLeave] = useState<{ go: () => void } | null>(null);
  const leaveGuard = useMemo<LeaveGuardApi>(() => ({
    set: (key, dirty) => { if (dirty) dirtyForms.add(key); else dirtyForms.delete(key); },
    isDirty: () => dirtyForms.size > 0,
    attempt: (go) => { if (dirtyForms.size) setPendingLeave({ go }); else go(); },
  }), [dirtyForms]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (drafts.size || dirtyForms.size) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [drafts, dirtyForms]);
  // Signing out would drop every unsaved draft (website sections, a hotel being edited) without a word,
  // so while any is left it asks first, in the page (I19).
  const [askSignOut, setAskSignOut] = useState(false);
  const signOut = useCallback(() => {
    setMenuOpen(false);
    if (drafts.size || dirtyForms.size) { setAskSignOut(true); return; }
    void getSupabase().auth.signOut();
  }, [drafts, dirtyForms]);
  const [prefill, setPrefill] = useState<InvoicePrefill | null>(null);
  const [quotePrefill, setQuotePrefill] = useState<QuotePrefill | null>(null);
  const { data: pkgData, reload: reloadPkg, error: pkgError } = usePackagesData();
  // Tickets and approved packages change what we owe agencies, so these screens refresh both.
  const reloadAll = useCallback(async () => { await Promise.all([reloadAccounts(), reloadPkg()]); }, [reloadAccounts, reloadPkg]);
  const reloadAccountsOnly = useCallback(async () => { await reloadAccounts(); }, [reloadAccounts]);

  // The open section and record live in the address (#invoices/KH-2026-0018) so Refresh, Back, Forward and a link sent
  // to a colleague all keep your place.
  const shownTab = useRef<TabId>("overview");
  const shownHash = useRef<string>("#overview");
  useEffect(() => { shownTab.current = tab; shownHash.current = adminHash(tab, record); }, [tab, record]);
  const applyRoute = useCallback((r: AdminRoute, scroll: boolean) => {
    setTabState(r.tab); setRecordState(r.record);
    if (scroll) window.scrollTo({ top: 0 });
    // When the record replaces the list (not side by side), keyboard and screen-reader users start at the page again.
    const split = typeof window.matchMedia === "function" && window.matchMedia(SPLIT_QUERY).matches;
    if (scroll && !split) requestAnimationFrame(() => document.getElementById("admin-main")?.focus({ preventScroll: true }));
  }, []);
  useEffect(() => {
    applyRoute(readRoute(), false);
    // The browser's Back/Forward changes the address first; with an unsaved form open, the address is put back and
    // the question asked. "Leave without saving" then goes where the browser was going.
    const onHash = () => {
      const next = readRoute();
      const nextHash = adminHash(next.tab, next.record);
      if (nextHash === shownHash.current) return;
      if (dirtyForms.size) {
        history.replaceState(history.state, "", shownHash.current);
        setPendingLeave({ go: () => { history.replaceState(history.state, "", nextHash); applyRoute(next, true); } });
        return;
      }
      applyRoute(next, true);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [dirtyForms, applyRoute]);
  const go = useCallback((next: TabId, rec: string | null = null, opts: { replace?: boolean } = {}) => {
    setMenuOpen(false);
    const h = adminHash(next, rec);
    if (window.location.hash === h) { applyRoute({ tab: next, record: rec }, true); return; }
    if (opts.replace) { history.replaceState(history.state, "", h); applyRoute({ tab: next, record: rec }, true); return; }
    window.location.hash = h; // the hashchange listener updates the screen and scrolls up
  }, [applyRoute]);
  const setTabNow = useCallback((next: TabId) => { go(next, null); }, [go]);
  // Every way of changing section (menu, Website tabs, bottom bar, Today's links) asks first if a form is unsaved.
  const setTab = useCallback((next: TabId) => {
    if (next === shownTab.current && !record) { setMenuOpen(false); return; }
    leaveGuard.attempt(() => { dirtyForms.clear(); setTabNow(next); });
  }, [leaveGuard, dirtyForms, setTabNow, record]);
  /** Open (or close, with null) a record in the current section. Unsaved forms are guarded by the hashchange listener. */
  const goRecord = useCallback((next: TabId, rec: string) => {
    leaveGuard.attempt(() => { dirtyForms.clear(); go(next, rec); });
  }, [leaveGuard, dirtyForms, go]);
  const openRecord = useCallback((rec: string | null, opts: { replace?: boolean } = {}) => { go(shownTab.current, rec, opts); }, [go]);

  const loadEnquiries = useCallback(async () => {
    // All enquiries, page by page (the list used to stop at the newest 500, so counts and search missed older ones).
    const { data, error } = await fetchAll((a, b) => getSupabase().from("enquiries").select("*").order("created_at", { ascending: false }).order("id").range(a, b));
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
  const late = useMemo(() => (accounts ? receivables(accounts, new Date().toLocaleDateString("en-CA")).rows.filter((r) => r.bucket === "late") : []), [accounts]);

  // Menu (canvas "Navigation" board, decision D1): eight items in the order of the daily work, then one Website item
  // whose six tabs keep their own #addresses. Counts are words plus a number (A3 is open, so Enquiries still counts New).
  const daily: NavItem[] = [
    { id: "overview", label: t.navToday, icon: LayoutDashboard },
    { id: "enquiries", label: t.tabEnquiries, icon: Inbox, badge: newCount, badgeTone: "gold" },
    { id: "builder", label: t.tabPackageBuilder, icon: Calculator },
    { id: "dues", label: t.duTitle, icon: HandCoins, badge: late.length, badgeTone: "red" },
    { id: "invoices", label: t.tabInvoices, icon: FileText },
    { id: "tickets", label: t.navTickets, icon: Plane },
    { id: "agency", label: t.tabAgency, icon: Building2 },
    { id: "reports", label: t.tabProfit, icon: TrendingUp },
  ];
  const websiteTabs: NavItem[] = [
    { id: "departures", label: t.tabDepartures, icon: CalendarDays },
    { id: "packages", label: t.tabPackages, icon: Package },
    { id: "estimator", label: t.tabEstimator, icon: SlidersHorizontal },
    { id: "payment", label: t.tabPayment, icon: Landmark },
    { id: "gallery", label: t.tabGallery, icon: Images },
    { id: "hotels", label: t.tabHotels, icon: Hotel },
  ];
  const onWebsite = websiteTabs.some((w) => w.id === tab);
  const all = [...daily, ...websiteTabs];
  const current = all.find((i) => i.id === tab) ?? all[0]!;
  // A2 is open: the phone bar keeps the app's four (Today, Enquiries, Invoices, Agencies) until you choose.
  const bottom = daily.filter((i) => ["overview", "enquiries", "invoices", "agency"].includes(i.id))
    // The phone bar has no Payments due, so its Invoices button carries the late invoices.
    .map((i): NavItem => (i.id === "invoices" ? { ...i, badge: late.filter((r) => r.kind === "invoice").length, badgeTone: "red" } : i));
  const badgeText = (item: NavItem) => (item.badge ? fill(item.badgeTone === "red" ? t.navBadgeLate : t.navBadgeNew, { n: item.badge }) : "");
  const unsavedTab = (id: TabId) => drafts.has(id === "hotels" ? HOTEL_DRAFT_KEY : id);


  const websiteTab = (["packages", "departures", "estimator", "payment", "gallery"] as TabId[]).includes(tab);
  // Money pages don't need the website content to work. If it failed to load they still open, with a warning,
  // and printed invoices simply leave out payment details. Website editors never open on fallback content.
  const usable = content ?? (site.status === "error" && !websiteTab ? defaultContent : null);
  const contentMissing = !content && site.status === "error";
  const needsAccounts = ["overview", "dues", "invoices", "agency", "reports", "builder", "tickets"].includes(tab);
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
        quick={(a) => { if (a === "invoice") goRecord("invoices", "new"); else { setAddAgencySignal((n) => n + 1); setTab("agency"); } }} openInvoice={(n) => goRecord("invoices", n)} openTicket={(id) => goRecord("tickets", id)} />; break;
      case "enquiries": body = <Enquiries rows={enquiries} setRows={setEnquiries} reload={loadEnquiries} packages={content.packages}
        onQuote={(e) => { setQuotePrefill({ customer_name: e.name, customer_phone: e.phone, travellers: e.travellers && e.travellers > 0 ? e.travellers : 1, title: [e.package && e.package !== "Not sure yet" ? e.package : "", formatMonth(e.preferred_month, "en")].filter(Boolean).join(" – "), key: Date.now() }); setTab("builder"); }}
        onInvoice={(e) => { setPrefill({ enquiry_id: e.id, customer_name: e.name, customer_phone: e.phone, description: e.package && e.package !== "Not sure yet" ? `${e.package}${e.preferred_month ? ` (${formatMonth(e.preferred_month, "en")})` : ""}` : "", qty: e.travellers && e.travellers > 0 ? e.travellers : 1 }); goRecord("invoices", "new"); }}
        record={record} onRecord={openRecord} />; break;
      case "dues": body = <DuesTab data={accounts} ctx={ctx} reload={reloadAccountsOnly} openInvoice={(n) => goRecord("invoices", n)} openTicket={(id) => goRecord("tickets", id)} />; break;
      case "invoices": body = <InvoicesTab data={accounts} reload={reloadAll} prefill={prefill} clearPrefill={() => setPrefill(null)} ctx={ctx} record={record} onRecord={openRecord} />; break;
      case "agency": body = <AgencyTab data={accounts} reload={reloadAll} addSignal={addAgencySignal} record={record} onRecord={openRecord} />; break;
      case "reports": body = <ProfitReport data={accounts} />; break;
      case "builder": body = <PackageBuilder data={pkgData} accounts={accounts} prefill={quotePrefill} reload={reloadAll} onOpenAgency={() => setTab("agency")} onInvoice={(q) => { setPrefill({ enquiry_id: null, customer_name: q.customer_name, customer_phone: q.customer_phone, description: q.description, qty: q.qty, unit_price: q.unit_price }); goRecord("invoices", "new"); }} onOpenInvoice={(n) => goRecord("invoices", n)} />; break;
      case "tickets": body = <TicketsTab data={pkgData} accounts={accounts} reload={reloadAll} record={record} onRecord={openRecord} onOpenInvoice={(n) => goRecord("invoices", n)} />; break;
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

  const navLinks = (onPick: (id: TabId) => void) => (
    <>
      {daily.map((item) => {
        const Icon = item.icon;
        const badge = badgeText(item);
        return (
          <button key={item.id} type="button" className="kh-nav-link" onClick={() => onPick(item.id)} aria-current={item.id === tab ? "page" : undefined}>
            <Icon aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{item.label}</span>
            {badge && <><span className={`kh-nav-badge ${item.badgeTone === "red" ? "kh-nav-badge--late" : "kh-nav-badge--count"}`} aria-hidden="true">{item.badgeTone === "red" ? badge : item.badge}</span><span className="kh-sr">({badge})</span></>}
          </button>
        );
      })}
      <div className="kh-nav-div" role="presentation" />
      <button type="button" className="kh-nav-link" onClick={() => onPick(onWebsite ? tab : "departures")} aria-current={onWebsite ? "page" : undefined}>
        <Globe aria-hidden="true" /><span className="flex-1">{t.navWebsiteOne}</span>
      </button>
    </>
  );

  const navFoot = (
    <div className="kh-nav-foot">
      <div className="kh-nav-lang" role="group" aria-label={t.language}>
        <button type="button" className="kh-lang-btn" lang="en" aria-pressed={!ur} onClick={() => setLang("en")}>English</button>
        <button type="button" className="kh-lang-btn" lang="ur" aria-pressed={ur} onClick={() => setLang("ur")}>اردو</button>
      </div>
      <a className="kh-nav-link" href="/" target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" /> {t.viewSite}</a>
      <button type="button" className="kh-nav-link" onClick={signOut}><LogOut className="rtl:-scale-x-100" aria-hidden="true" /> {t.signOut}</button>
      <p className="kh-nav-email" title={email}><span className="kh-sr">{t.navSignedInAs} </span><bdi dir="ltr">{email}</bdi></p>
    </div>
  );

  const brand = (
    <span className="kh-nav-brand"><img src={logo} alt="" /><span className="kh-nav-brand-text"><span className="kh-nav-title">Karwan-e-Hasnat</span><span className="kh-nav-sub">{t.navOfficePanel}</span></span></span>
  );

  // The Website section: one heading, then a tab per part, each keeping its own #address (Navigation board).
  const websiteHead = onWebsite && (
    <div className="mb-6 flex flex-col gap-5">
      <div className="kh-head">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="kh-h1">{t.webHeading}</h1>
          <p className="kh-sub">{t.webIntro} {t.webGoLive}</p>
        </div>
        <a className="kh-b2s" href="/" target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" aria-hidden="true" /> {t.viewSite}</a>
      </div>
      <nav className="kh-tabs" aria-label={t.webTabsLabel}>
        {websiteTabs.map((w) => {
          const unsaved = w.id !== tab && unsavedTab(w.id);
          return (
            <button key={w.id} type="button" className={w.id === tab ? "kh-ton" : "kh-toff"} aria-current={w.id === tab ? "page" : undefined} onClick={() => setTab(w.id)}>
              {w.label}{unsaved && <><span className="kh-tab-dot" aria-hidden="true" /><span className="kh-sr">({t.webUnsavedTab})</span></>}
            </button>
          );
        })}
      </nav>
    </div>
  );

  return (
    <DraftStore.Provider value={drafts}>
    <LeaveGuard.Provider value={leaveGuard}>
    <div className="admin-ui kh-page">
      <a href="#admin-main" className="kh-skip">{t.skipToContent}</a>

      {/* Computer: navy side menu */}
      <nav className="kh-nav" aria-label={t.navMenu}>
        {brand}
        {navLinks(setTab)}
        {navFoot}
      </nav>

      {/* Under 900 px: navy top bar with the section's name and the full menu */}
      <header className="kh-topbar">
        <img src={logo} alt="" />
        <p className="kh-topbar-title">{onWebsite ? `${t.navWebsiteOne} · ${current.label}` : current.label}</p>
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild><button type="button" className="kh-ib" style={{ background: "transparent", color: "#FFFFFF" }} aria-label={t.navMenu}><Menu aria-hidden="true" /></button></SheetTrigger>
          <SheetContent side={ur ? "left" : "right"} dir={ur ? "rtl" : "ltr"} className={`w-[86%] max-w-xs overflow-y-auto border-0 bg-[var(--kh-navy)] p-0 text-white [&>button]:text-white [&>button]:opacity-90 ${ur ? "font-urdu leading-loose" : "font-sans"}`}>
            <SheetHeader className="sr-only"><SheetTitle>{t.navMenu}</SheetTitle></SheetHeader>
            <nav className="kh-nav" style={{ display: "flex", position: "static", height: "auto", minHeight: "100%", flex: "1 1 auto" }} aria-label={t.navMenu}>
              {brand}
              {navLinks(setTab)}
              {websiteTabs.map((w) => (
                <button key={w.id} type="button" className="kh-nav-link" style={{ paddingInlineStart: 44 }} onClick={() => setTab(w.id)} aria-current={w.id === tab ? "page" : undefined}>{w.label}</button>
              ))}
              {navFoot}
            </nav>
          </SheetContent>
        </Sheet>
      </header>

      <main id="admin-main" tabIndex={-1} className="kh-main">
        <div className="kh-wrap" style={{ display: "block" }}>{websiteHead}{body}</div>
      </main>

      {/* Under 900 px: the four daily sections + More */}
      <nav className="kh-bottombar" aria-label={t.navMenu}>
        {bottom.map((item) => {
          const Icon = item.icon;
          const badge = badgeText(item);
          return (
            <button key={item.id} type="button" className="kh-bottom-link" onClick={() => setTab(item.id)} aria-current={item.id === tab ? "page" : undefined}>
              <Icon aria-hidden="true" />
              {!!item.badge && <span className={`kh-bottom-badge${item.badgeTone === "red" ? " kh-bottom-badge--red" : ""}`} aria-hidden="true">{item.badge}</span>}
              <span className="max-w-full truncate">{item.label}</span>{badge && <span className="kh-sr">({badge})</span>}
            </button>
          );
        })}
        <button type="button" className="kh-bottom-link" onClick={() => setMenuOpen(true)} aria-current={bottom.some((b) => b.id === tab) ? undefined : "page"}>
          <Menu aria-hidden="true" /><span>{t.navMore}</span>
        </button>
      </nav>

      <ConfirmDialog open={askSignOut} onOpenChange={setAskSignOut} title={t.unsavedLeaveTitle} body={t.unsavedSignOutBody}
        keepLabel={t.unsavedKeepEditing} confirmLabel={t.unsavedSignOut}
        onConfirm={() => { drafts.clear(); dirtyForms.clear(); void getSupabase().auth.signOut(); }} />
      <ConfirmDialog open={!!pendingLeave} onOpenChange={(o) => { if (!o) setPendingLeave(null); }} title={t.unsavedLeaveTitle}
        body={t.unsavedFormBody} keepLabel={t.unsavedKeepEditing} confirmLabel={t.unsavedLeave}
        onConfirm={() => { const go = pendingLeave?.go; dirtyForms.clear(); setPendingLeave(null); go?.(); }} />
    </div>
    </LeaveGuard.Provider>
    </DraftStore.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Overview                                                         */
/* ------------------------------------------------------------------ */
function Overview({ content, enquiries, accounts, reloadAccounts, ctx, go, quick, openInvoice, openTicket }: { content: SiteContent; enquiries: Enquiry[] | null; accounts: Accounts | null; reloadAccounts: () => Promise<void>; ctx: AccountsCtx; go: (t: TabId) => void; quick: (a: "invoice" | "agency") => void; openInvoice: (number: string) => void; openTicket: (id: string) => void }) {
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
      when: next.exactDate ? departureDay(next.exactDate, lang) : l(next.approxMonth),
      seats: typeof next.seatsLeft === "number" ? fill(t.ovSeats, { n: next.seatsLeft }) : "",
    } : null,
  };
  const today = new Date().toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="flex flex-col gap-7">
      {/* Canvas "Today": date, greeting, one line, and the day's main actions (the app's three quick actions, M4). */}
      <PageHead title={today} sub={`${t.greeting}${lang === "ur" ? "۔" : "."} ${t.ovToday}`} actions={<>
        <Button variant="outline" onClick={() => go("enquiries")}><Inbox /> {t.qaEnquiries}</Button>
        <Button variant="outline" onClick={() => quick("agency")}><Building2 /> {t.qaAgency}</Button>
        <Button variant="gold" onClick={() => quick("invoice")}><FileText /> {t.qaInvoice}</Button>
      </>} />

      {/* The day's work first (enquiries, money to collect and to pay), then website to-dos; charts stay folded. */}
      <OverviewDashboard data={accounts} ctx={ctx} reload={reloadAccounts} strip={strip} go={go} openInvoice={openInvoice} openTicket={openTicket}
        beforeCharts={todos.length > 0 && (
          <section aria-labelledby="ov-todo" className="flex flex-col gap-3">
            <h2 className="kh-h2" id="ov-todo">{fill(t.dbWebsiteTodo, { n: todos.length })}</h2>
            <ul className="kh-list">{todos.map((td) => (
              <li key={td.text} className="kh-row flex flex-wrap items-center justify-between gap-3">
                <span className="flex items-center gap-2.5"><Pill tone="amber">{t.navWebsiteOne}</Pill>{td.text}</span>
                <Button variant="outline" size="sm" onClick={() => go(td.tab)}>{t.fixThis}</Button>
              </li>))}</ul>
          </section>
        )} />

      {/* Demo records: a one-time clean-up, so it sits at the bottom, away from the day's work. */}
      <DemoBanner data={accounts} reload={reloadAccounts} />
    </div>
  );
}


/* ------------------------------------------------------------------ */
/* Enquiries (2. ready-made WhatsApp replies)                          */
/* ------------------------------------------------------------------ */
type EnquiryFilter = "open" | "new" | "contacted" | "booked" | "closed" | "all";
const STATUS_DOT: Record<string, string> = { new: "bg-accent", contacted: "bg-secondary", booked: "bg-success", closed: "bg-muted-foreground/40" };

function Enquiries({ rows, setRows, reload, packages, onInvoice, onQuote, record, onRecord }: { rows: Enquiry[] | null; setRows: (fn: (r: Enquiry[] | null) => Enquiry[] | null) => void; reload: () => Promise<void>; packages: SiteContent["packages"]; onInvoice: (e: Enquiry) => void; onQuote: (e: Enquiry) => void; record: string | null; onRecord: (id: string | null) => void }) {
  const { t, lang } = useAdminI18n();
  const [filter, setFilter] = useState<EnquiryFilter>("open");
  const [query, setQuery] = useState("");
  // The open enquiry is in the address (#enquiries/<id>): Back closes it, Refresh keeps it open.
  const openId = record;
  const split = useSplitView();

  async function update(id: string, patch: Partial<Enquiry>, done?: string) {
    const { error } = await getSupabase().from("enquiries").update(patch).eq("id", id);
    if (error) { toast.error(fill(t.notSaved, { msg: error.message })); return; }
    setRows((r) => r?.map((x) => (x.id === id ? { ...x, ...patch } : x)) ?? r);
    if (done) toast.success(done);
  }
  async function remove(id: string) {
    const { error } = await getSupabase().from("enquiries").delete().eq("id", id);
    if (error) { toast.error(error.message); return false; }
    setRows((r) => r?.filter((x) => x.id !== id) ?? r);
    toast.success(t.deleted);
    onRecord(null);
    return true;
  }

  if (!rows) return <p className="text-muted-foreground">{t.loading}</p>;
  const counts = Object.fromEntries(ENQUIRY_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<string, number>;
  const statusLabel = (s: string) => t[`st_${s}` as keyof AdminDict] ?? s;
  const q = query.trim().toLowerCase();
  const visible = rows
    .filter((r) => filter === "all" || (filter === "open" ? r.status === "new" || r.status === "contacted" : r.status === filter))
    .filter((r) => !q || [r.name, r.phone, r.package ?? "", r.message ?? "", r.preferred_month ?? "", formatMonth(r.preferred_month, lang)].some((v) => v.toLowerCase().includes(q)));
  const chips: Array<Chip<EnquiryFilter>> = [
    { value: "open", label: t.filterOpenShort, count: (counts["new"] ?? 0) + (counts["contacted"] ?? 0), tone: "gold" },
    { value: "new", label: statusLabel("new"), count: counts["new"] ?? 0, tone: "gold" },
    { value: "contacted", label: statusLabel("contacted"), count: counts["contacted"] ?? 0 },
    { value: "booked", label: statusLabel("booked"), count: counts["booked"] ?? 0, tone: "green" },
    { value: "closed", label: statusLabel("closed"), count: counts["closed"] ?? 0 },
    { value: "all", label: t.filterAll, count: rows.length },
  ];

  const current = openId ? rows.find((r) => r.id === openId) ?? null : null;
  const list = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl"><h1 className="kh-h1">{t.enqTitle}</h1>{!(split && openId) && <p className="mt-1 text-sm text-muted-foreground">{t.enqHelp2}</p>}</div>
        <Button variant="outline" onClick={() => void reload()}><RefreshCw /> {t.refresh}</Button>
      </div>
      <FilterChips chips={chips} value={filter} onChange={setFilter} label={t.filterLabel} />
      <input type="search" dir="auto" className="field h-11" placeholder={t.enqSearch} aria-label={t.enqSearch} value={query} onChange={(e) => setQuery(e.target.value)} />

      {!visible.length ? (q ? <NoMatch text={t.enqNoMatch} onClear={() => setQuery("")} /> : <EmptyState title={t.enqEmpty} />) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          {visible.map((r) => {
            const open = openId === r.id;
            const facts = [r.package && r.package !== "Not sure yet" ? r.package : null, r.travellers ? fill(t.enqPeople, { n: r.travellers }) : null, formatMonth(r.preferred_month, lang)].filter(Boolean).join(" · ");
            return (
              <li key={r.id} className={open ? "bg-muted/40" : ""}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[r.status] ?? "bg-muted"}`} aria-hidden="true" />
                  <button type="button" onClick={() => onRecord(open ? null : r.id)} aria-current={open ? "true" : undefined} className="min-w-0 flex-1 cursor-pointer text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span dir="auto" className={`truncate ${r.status === "new" ? "font-bold" : "font-semibold"}`}>{r.name}</span>
                      <span className="text-xs text-muted-foreground">{ago(r.created_at, lang)}{r.language === "ur" ? ` · ${t.sentInUrdu}` : ""}</span>
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">{facts || t.enqNoDetails}{r.message ? ` — ${r.message}` : ""}</span>
                  </button>
                  <span className="hidden shrink-0 rounded-full border border-border px-2.5 py-0.5 text-xs font-bold text-muted-foreground sm:inline">{statusLabel(r.status)}</span>
                  {r.phone && !(split && openId) && <Button asChild variant="outline" size="icon" className="h-10 w-10 shrink-0" aria-label={fill(t.enqCall, { name: r.name })}><a href={`tel:${r.phone.replace(/[^+0-9]/g, "")}`}><Phone /></a></Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
  const detail = openId ? (
    <div className="space-y-4">
      <Button variant="ghost" onClick={() => onRecord(null)}><ArrowLeft className="rtl:-scale-x-100" /> {t.uiBackToList}</Button>
      {current ? (
        <div className="kh-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="kh-h2 text-[22px]"><bdi dir="auto">{current.name}</bdi></h2>
            <span className="rounded-full border border-border px-2.5 py-0.5 text-xs font-bold text-muted-foreground">{statusLabel(current.status)}</span>
          </div>
          <EnquiryDetail key={current.id} r={current} packages={packages} statusLabel={statusLabel} update={update} remove={remove} onInvoice={onInvoice} onQuote={onQuote} />
        </div>
      ) : <EmptyState title={t.uiNotFoundRecord} />}
    </div>
  ) : null;
  return <RecordSplit list={list} record={detail} label={t.enqTitle} />;
}

function EnquiryDetail({ r, packages, statusLabel, update, remove, onInvoice, onQuote }: {
  r: Enquiry; packages: SiteContent["packages"]; statusLabel: (s: string) => string; update: (id: string, p: Partial<Enquiry>, done?: string) => Promise<void>; remove: (id: string) => Promise<boolean>;
  onInvoice: (e: Enquiry) => void; onQuote: (e: Enquiry) => void;
}) {
  const { t, lang } = useAdminI18n();
  const [replying, setReplying] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  return (
    <div className="space-y-4 px-4 pb-4 pt-3">
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">{t.acPhone}</dt><dd><bdi dir="ltr">{r.phone || "—"}</bdi></dd></div>
        <div><dt className="text-xs text-muted-foreground">{t.package}</dt><dd>{r.package || "—"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t.travellers}</dt><dd>{r.travellers ?? "—"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t.month}</dt><dd>{formatMonth(r.preferred_month, lang) || "—"}</dd></div>
      </dl>
      {r.message && <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm" dir="auto">{r.message}</p>}
      <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString(lang === "ur" ? "ur-PK" : "en-GB", DATE_TIME)}</p>

      <div>
        <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.statusLabel}</p>
        <div role="group" aria-label={t.statusLabel} className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-background p-1">
          {ENQUIRY_STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={r.status === s} onClick={() => { if (r.status !== s) void update(r.id, { status: s }, fill(t.enqStatusSaved, { status: statusLabel(s) })); }}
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
        {/* Delete sits in its own menu, away from the everyday buttons; it still asks first. */}
        <MoreMenu label={t.enqMore} actions={[{ label: t.del, icon: <Trash2 className="h-4 w-4" />, onSelect: () => setConfirmDel(true), danger: true }]} />
      </div>
      <ConfirmDialog open={confirmDel} onOpenChange={setConfirmDel} title={`${t.del}?`} body={t.uiCantUndo} confirmLabel={t.del} onConfirm={() => remove(r.id)} />
      {replying && <ReplyBar enquiry={r} packages={packages} onSent={() => { if (r.status === "new") void update(r.id, { status: "contacted" }); }} />}
      <NoteField initial={r.admin_note ?? ""} onSave={(admin_note) => update(r.id, { admin_note: admin_note || null }, t.enqNoteSaved)} />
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
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex gap-2">
      <input aria-label={t.notePh} dir="auto" className="field h-11 py-0 text-sm" placeholder={t.notePh} value={v} onChange={(e) => setV(e.target.value)} />
      <Button variant="outline" disabled={v === initial || busy} aria-busy={busy || undefined} onClick={async () => { setBusy(true); try { await onSave(v.trim()); } finally { setBusy(false); } }}>{busy ? t.acSaving : t.saveNote}</Button>
    </div>
  );
}

function ConfirmDelete({ onConfirm, label }: { onConfirm: () => void; label?: string }) {
  const { t } = useAdminI18n();
  return <DeleteButton label={label ?? t.del} onConfirm={onConfirm} />;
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
            <div className="min-w-0"><h2 className="kh-h2 text-[22px]">{p.name.en || p.id}</h2><p dir="rtl" className="font-urdu text-sm text-muted-foreground">{p.name.ur}</p></div>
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
            <h2 className="kh-h2 text-[22px]">{p.name.en || p.id}</h2>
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
  const statusTone: Record<DepartureStatus, string> = { "Booking open": "kh-pg", "Few seats left": "kh-pa", Full: "kh-pr", "Dates to be announced": "kh-pn" };

  return (
    <EditorFrame contentKey="departures" title={t.depTitle} help={t.depHelp} note={note} dirty={items !== value} onSave={() => onSave(items)} onReset={() => setItems(value)}
      onRestore={(v) => setItems(Array.isArray(v) ? (v as Departure[]) : items)}
      extra={<Button variant="outline" onClick={() => { setItems([...items, blankDeparture()]); setOpen(items.length); }}><Plus /> {t.addGroup}</Button>}>
      {!items.length && <Card><p className="text-muted-foreground">{t.noGroups}</p></Card>}
      {items.map((d, i) => open !== i ? (
        <div key={i} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
          <span className="w-6 text-center font-display text-lg text-muted-foreground">{i + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{(lang === "ur" ? d.name.ur || d.name.en : d.name.en) || t.untitled}{i < 3 && <span className="kh-pb ms-2">{t.depOnHome}</span>}</span>
            <span className="block text-sm text-muted-foreground">{d.exactDate || (lang === "ur" ? d.approxMonth.ur || d.approxMonth.en : d.approxMonth.en) || "—"}{typeof d.seatsLeft === "number" ? ` · ${fill(t.ovSeats, { n: d.seatsLeft })}` : ""}{d.durations.length ? ` · ${d.durations.join(" / ")} ${t.depDays}` : ""}</span>
          </span>
          <span className={statusTone[d.status]}>{t[STATUSES.find(([st]) => st === d.status)?.[1] ?? "ds_tba"]}</span>
          <span className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.moveUp}><ArrowUp /></Button>
            <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t.moveDown}><ArrowDown /></Button>
            <Button variant="outline" size="sm" onClick={() => setOpen(i)}><Pencil /> {t.pbEdit}</Button>
          </span>
        </div>
      ) : (
        <Card key={i} className="border-accent">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="kh-h2 text-[22px]">{i + 1}. {(lang === "ur" ? d.name.ur || d.name.en : d.name.en) || t.untitled}</h2>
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
      <Card><h2 className="kh-h2 text-[22px]">{fill(t.estBase, { cur: est.currency })}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("baseRates", "standard", t.estStandard)}{num("baseRates", "extended", t.estExtended)}{num("baseRates", "family", t.estFamily)}
      </div></Card>
      <Card><h2 className="kh-h2 text-[22px]">{t.estHotel}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("hotelMultiplier", "close", t.estClose, t.usually1)}{num("hotelMultiplier", "walking", t.estWalking)}{num("hotelMultiplier", "shuttle", t.estShuttle)}
      </div></Card>
      <Card><h2 className="kh-h2 text-[22px]">{t.estRoom}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
        {num("roomMultiplier", "double", t.estDouble, t.usually1)}{num("roomMultiplier", "triple", t.estTriple)}{num("roomMultiplier", "quad", t.estQuad)}
      </div></Card>
      <Card><h2 className="kh-h2 text-[22px]">{t.estSeason}</h2><div className="mt-4 grid gap-4 sm:grid-cols-3">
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
      <h2 className="kh-h2 text-[22px]">{t.estExample}</h2>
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
              {/* D2: the one confirmation dialog, Keep it first and focused. */}
              <ConfirmDialog open={confirming === i} onOpenChange={(o) => { if (!o) setConfirming(null); }} title={t.galDeleteTitle} body={t.galDeleteConfirm}
                confirmLabel={t.galDeleteYes} keepLabel={t.galKeep} onConfirm={() => removeAt(i)} />
              {(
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
                <ConfirmDialog open={confirming === p.src} onOpenChange={(o) => { if (!o) setConfirming(null); }} title={t.posDeleteTitle} body={t.posDeleteConfirm}
                  confirmLabel={t.galDeleteYes} keepLabel={t.galKeep} onConfirm={() => remove(p.src)} />
                {(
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
        <div><h2 className="kh-h2 text-[22px]">{t.historyTitle}</h2><p className="mt-1 text-sm text-muted-foreground">{t.historyHelp}</p></div>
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
        <div className="max-w-3xl"><h2 className="kh-h2">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{help}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}><History /> {t.history}</Button>
          {extra}
        </div>
      </div>
      {showHistory && <HistoryPanel contentKey={contentKey} onRestore={onRestore} onClose={() => setShowHistory(false)} />}
      {children}
      <div className="kh-stickybar sticky bottom-20 z-10 md:bottom-4 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
        <span className="me-auto text-sm text-muted-foreground">{dirty ? t.unsaved : t.allSaved}</span>
        <Button variant="ghost" disabled={!dirty || busy} onClick={onReset}>{t.undo}</Button>
        <Button variant="gold" disabled={!dirty || busy} onClick={async () => { setBusy(true); await onSave(); setBusy(false); }}><Save /> {busy ? t.saving : t.save}</Button>
      </div>
    </div>
  );
}

function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`kh-card p-5 sm:p-6 ${className}`}>{children}</div>;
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
