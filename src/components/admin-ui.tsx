import { Component, useState, type ReactNode } from "react";
import { ChevronDown, CircleAlert, MessageCircle, MoreHorizontal, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAdminI18n } from "@/lib/admin-i18n";

/** Tappable filter labels with counts, e.g. "To collect 4 · Late 1 · Paid 13". Scrolls sideways on a phone. */
export type Chip<T extends string> = { value: T; label: string; count?: number | undefined; tone?: "red" | "gold" | "green" | undefined };
export function FilterChips<T extends string>({ chips, value, onChange, label }: { chips: Array<Chip<T>>; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
      {chips.map((c) => {
        const on = c.value === value;
        const tone = c.count && c.count > 0 && !on && c.tone ? ` kh-chip-count--${c.tone}` : "";
        return (
          <button key={c.value} type="button" aria-pressed={on} onClick={() => onChange(c.value)} className={on ? "kh-chipon" : "kh-chipoff"}>
            {c.label}
            {c.count !== undefined && <span className={`kh-chip-count${tone}`}>{c.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** "More" menu for the less common actions (print, cancel, delete…). */
export type MenuAction = { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; separatorBefore?: boolean; disabled?: boolean };
export function MoreMenu({ actions, label, size = "default" }: { actions: MenuAction[]; label?: string; size?: "default" | "sm" | "icon" }) {
  const { t } = useAdminI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size={size} aria-label={label ?? t.uiMore}>{size === "icon" ? <MoreHorizontal /> : <><MoreHorizontal /> {label ?? t.uiMore}</>}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {actions.map((a, i) => (
          <span key={a.label}>
            {a.separatorBefore && i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem disabled={!!a.disabled} onSelect={a.onSelect} className={`min-h-10 cursor-pointer gap-2 ${a.danger ? "text-destructive focus:text-destructive" : ""}`}>{a.icon}{a.label}</DropdownMenuItem>
          </span>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Search + filters: always shown on a computer; behind a "Filters" button on a phone. */
export function PhoneFilters({ active, children }: { active: boolean; children: ReactNode }) {
  const { t } = useAdminI18n();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button variant="outline" className="mb-3 w-full md:hidden" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <SlidersHorizontal /> {open ? t.uiHideFilters : t.uiFilters}{active && !open && <span className="ms-1 h-2 w-2 rounded-full bg-accent" aria-label={t.uiFiltersOn} />}
      </Button>
      <div className={`${open ? "block" : "hidden"} md:block`}>{children}</div>
    </div>
  );
}

/** "3 days ago" style label. */
export function ago(iso: string, lang: "en" | "ur", now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  const rtf = new Intl.RelativeTimeFormat(lang === "ur" ? "ur" : "en", { numeric: "auto" });
  if (mins < 60) return rtf.format(-mins, "minute");
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return rtf.format(-hrs, "hour");
  const days = Math.round(hrs / 24);
  if (days < 30) return rtf.format(-days, "day");
  return rtf.format(-Math.round(days / 30), "month");
}

/**
 * One WhatsApp button that asks which language to write in, instead of a separate "EN" box next to it.
 * `link(lang)` builds the wa.me link for that language.
 */
export function WhatsAppMenu({ label, link, onSent, size = "sm", className = "" }: { label: string; link: (lang: "en" | "ur") => string; onSent?: (() => void) | undefined; size?: "sm" | "default"; className?: string }) {
  const { t } = useAdminI18n();
  const send = (l: "en" | "ur") => { window.open(link(l), "_blank", "noopener"); onSent?.(); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="whatsapp" size={size} className={className}><MessageCircle /> {label} <ChevronDown className="opacity-80" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem onSelect={() => send("en")} className="min-h-11 cursor-pointer gap-2"><MessageCircle className="h-4 w-4" /> {t.uiMsgEnglish}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => send("ur")} className="min-h-11 cursor-pointer gap-2"><MessageCircle className="h-4 w-4" /> <span lang="ur">{t.uiMsgUrdu}</span></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A request failed and there is nothing to show yet: say so plainly and offer Try again.
 * Never shown as "no records" – an empty list is only shown after a successful empty answer.
 */
export function LoadError({ title, help, detail, onRetry, action, busyAction }: { title?: string; help?: string; detail?: string; onRetry: () => Promise<unknown> | void; action?: string; busyAction?: string }) {
  const { t } = useAdminI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div role="alert" className="kh-card kh-state">
      <p className="kh-state-title kh-state-title--err"><CircleAlert className="h-5 w-5 shrink-0" aria-hidden="true" />{title ?? t.loadFailTitle}</p>
      <p className="kh-mut" style={{ fontSize: 15 }}>{help ?? t.loadFailHelp}</p>
      {detail && <p className="kh-mut" dir="auto">{detail}</p>}
      <Button variant="gold" className="mt-2" disabled={busy} onClick={async () => { setBusy(true); try { await onRetry(); } finally { setBusy(false); } }}>
        <RefreshCw className={busy ? "animate-spin" : ""} aria-hidden="true" /> {busy ? (busyAction ?? t.retrying) : (action ?? t.tryAgain)}
      </Button>
    </div>
  );
}

/** A refresh failed but earlier data is still on screen: keep it, and say it may be out of date. */
export function StaleBanner({ text, onRetry }: { text?: string; onRetry: () => Promise<unknown> | void }) {
  const { t } = useAdminI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div role="status" className="kh-warn mb-4 flex-wrap items-center">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{text ?? t.refreshFailed}</span>
      <Button variant="outline" size="sm" disabled={busy} onClick={async () => { setBusy(true); try { await onRetry(); } finally { setBusy(false); } }}>
        <RefreshCw className={busy ? "animate-spin" : ""} aria-hidden="true" /> {busy ? t.retrying : t.tryAgain}
      </Button>
    </div>
  );
}

/** "Loading…" that screen readers announce, instead of a bare paragraph. */
export function Loading() {
  const { t } = useAdminI18n();
  // Grey rows in the shape of a list, and "Loading…" for screen readers (design system 2, §13).
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="kh-card" style={{ padding: "20px 22px" }}>
      <span className="kh-sr">{t.loading}</span>
      <span aria-hidden="true" className="flex flex-col gap-4">
        {[72, 55, 64].map((w) => (
          <span key={w} className="flex flex-col gap-2"><span className="kh-c-skel" style={{ height: 16, width: `${w}%` }} /><span className="kh-c-skel" style={{ height: 12, width: `${w - 25}%` }} /></span>
        ))}
      </span>
    </div>
  );
}

/**
 * Admin sections loaded on demand (performance, 2026-10-21): when a section's code can't be downloaded (connection
 * dropped, server unreachable), the lazy loader throws this instead of the browser's own error, so the section can
 * show a recovery screen. Any other error is not touched.
 */
export class SectionLoadError extends Error {
  constructor(cause: unknown) {
    super(`Admin section could not be downloaded: ${String(cause)}`);
    this.name = "SectionLoadError";
  }
}
/** For the lazy loaders: `import(…).then(pick, sectionLoadFailed)`. */
export function sectionLoadFailed(cause: unknown): never {
  throw new SectionLoadError(cause);
}

/**
 * Wraps the open admin section. If that section's code couldn't be downloaded it shows how to recover, while the menu
 * and every other section keep working. Browsers remember a failed module download for the rest of the page's life,
 * so trying again in place would fail again: the way back is reloading the page (the dashboard already asks before
 * a reload would drop unsaved changes). Errors that are not download failures are passed on unchanged.
 */
export class SectionBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override componentDidCatch(error: unknown) {
    if (error instanceof SectionLoadError) console.error(error);
  }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!(error instanceof SectionLoadError)) throw error;
    return <SectionLoadFailed />;
  }
}
function SectionLoadFailed() {
  const { t } = useAdminI18n();
  return (
    <LoadError
      title={t.sectionLoadFailTitle}
      help={t.sectionLoadFailHelp}
      action={t.reloadPage}
      busyAction={t.reloading}
      onRetry={() => window.location.reload()}
    />
  );
}
