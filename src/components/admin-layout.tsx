import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fill, useAdminI18n } from "@/lib/admin-i18n";

/**
 * Layout pieces shared by the admin's list-and-record screens (UX audit, Nov 2026).
 * Presentation only: none of these read or change data.
 */

/** True while the media query matches. False on the server and before the first effect. */
export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return match;
}

/** Wide enough for the list beside the open record (large computer screens; at 1280 px the record would be cramped). */
export const SPLIT_QUERY = "(min-width: 1400px)";
export const useSplitView = () => useMediaQuery(SPLIT_QUERY);
/** Phone width (matches the stylesheet's 720 px breakpoint). */
export const usePhone = () => useMediaQuery("(max-width: 720px)");

/**
 * List and record. On a wide screen with a record open, the list stays on the left (it scrolls on its own) and the
 * record fills the rest, so staff move between records without going back. Otherwise one or the other fills the page.
 */
export function RecordSplit({ list, record, label }: { list: ReactNode; record: ReactNode | null; label: string }) {
  const split = useSplitView();
  if (!record) return <>{list}</>;
  if (!split) return <>{record}</>;
  return (
    <div className="kh-split">
      <aside className="kh-split-list" aria-label={label}>{list}</aside>
      <div className="kh-split-record">{record}</div>
    </div>
  );
}

/**
 * A section that stays folded until it is asked for (payment history, agency costs, filters…). The heading row shows
 * what is inside (`summary`) so nothing has to be opened just to see a count or a total. `storageKey` remembers the
 * choice in this browser.
 */
export function Collapsible({ title, summary, defaultOpen = false, storageKey, actions, children, className = "", headingLevel = 2 }: {
  title: ReactNode; summary?: ReactNode; defaultOpen?: boolean; storageKey?: string; actions?: ReactNode; children: ReactNode; className?: string; headingLevel?: 2 | 3;
}) {
  const id = useId();
  const [open, setOpenState] = useState(defaultOpen);
  useEffect(() => {
    if (!storageKey) return;
    try { const v = localStorage.getItem(`kh-fold:${storageKey}`); if (v === "1" || v === "0") setOpenState(v === "1"); } catch { /* storage off */ }
  }, [storageKey]);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    if (storageKey) try { localStorage.setItem(`kh-fold:${storageKey}`, v ? "1" : "0"); } catch { /* storage off */ }
  };
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className={`kh-card kh-fold ${className}`} data-open={open || undefined}>
      <div className="kh-fold-head">
        <Heading className="kh-fold-title">
          <button type="button" className="kh-fold-btn" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(!open)}>
            <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? "" : "-rotate-90 rtl:rotate-90"}`} aria-hidden="true" />
            <span className="min-w-0">{title}</span>
          </button>
        </Heading>
        {summary !== undefined && summary !== null && <span className="kh-fold-sum">{summary}</span>}
        {actions && <span className="flex shrink-0 flex-wrap gap-2">{actions}</span>}
      </div>
      <div id={`${id}-body`} hidden={!open} className="kh-fold-body">{open && children}</div>
    </section>
  );
}

export const PAGE_SIZE = 25;

/** Which slice of a list to show. `page` starts at 0 and is kept inside the list's range. */
export function pageOf<T>(rows: T[], page: number, size = PAGE_SIZE): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { items: rows.slice(p * size, p * size + size), page: p, pages };
}

/** "Showing 26–50 of 73" with Previous / Next. Hidden when everything fits on one page. */
export function Pager({ page, pages, total, size = PAGE_SIZE, onPage }: { page: number; pages: number; total: number; size?: number; onPage: (p: number) => void }) {
  const { t } = useAdminI18n();
  if (pages <= 1) return null;
  const from = page * size + 1;
  const to = Math.min(total, from + size - 1);
  return (
    <nav className="kh-pager" aria-label={t.uiPages}>
      <span className="kh-mut" aria-live="polite">{fill(t.uiShowingRange, { from, to, total })}</span>
      <span className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 0} onClick={() => onPage(page - 1)}><ChevronLeft className="rtl:-scale-x-100" aria-hidden="true" /> {t.uiPrev}</Button>
        <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>{t.uiNext} <ChevronRight className="rtl:-scale-x-100" aria-hidden="true" /></Button>
      </span>
    </nav>
  );
}

/** A non-blocking caution under a field (the form still saves). */
export function FieldWarning({ id, children }: { id?: string; children: ReactNode }) {
  return <span id={id} role="status" className="kh-field-warn">{children}</span>;
}
