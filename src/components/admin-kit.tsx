import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, SearchX, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { fill, useAdminI18n } from "@/lib/admin-i18n";

/**
 * The redesign's shared admin patterns (canvas "Design system 2 – shared patterns" and "Confirmations").
 * Presentation only: every component here takes its data and its action from the screen that uses it.
 */

/** Page heading: eyebrow, title, one line of help, and the page's main buttons on the right. */
export function PageHead({ eyebrow, title, sub, actions, id }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <header className="kh-head">
      <div className="flex min-w-0 flex-col gap-1.5">
        {eyebrow && <p className="kh-eye">{eyebrow}</p>}
        <h1 className="kh-h1" id={id}>{title}</h1>
        {sub && <p className="kh-sub">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2.5">{actions}</div>}
    </header>
  );
}

/** Status pill: the words carry the meaning, the colour only supports it. */
export type PillTone = "red" | "amber" | "green" | "grey" | "blue";
const PILL: Record<PillTone, string> = { red: "kh-pr", amber: "kh-pa", green: "kh-pg", grey: "kh-pn", blue: "kh-pb" };
export function Pill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return <span className={PILL[tone]}>{children}</span>;
}

/** Empty: there is nothing yet, and the one next step. Only shown after a successful, empty answer. */
export function EmptyState({ title, help, action }: { title: ReactNode; help?: ReactNode; action?: ReactNode }) {
  return (
    <div className="kh-card kh-state">
      <p className="kh-state-title">{title}</p>
      {help && <p className="kh-mut" style={{ fontSize: 15 }}>{help}</p>}
      {action}
    </div>
  );
}

/** No match: filters or search hide everything. Never the empty message. */
export function NoMatch({ text, onClear }: { text: ReactNode; onClear?: () => void }) {
  const { t } = useAdminI18n();
  return (
    <div className="kh-card kh-state" role="status">
      <p className="kh-state-title flex items-center gap-2"><SearchX className="h-5 w-5 shrink-0 text-[var(--kh-muted)]" aria-hidden="true" />{text}</p>
      {onClear && <Button variant="outline" size="sm" onClick={onClear}>{t.uiClearFilters}</Button>}
    </div>
  );
}

/**
 * The one confirmation dialog for everything that can't be undone (canvas "Confirmations", decision D2).
 * - The safe button ("Keep it") comes first and has the focus, so Enter or Esc never deletes anything.
 * - `consequences` lists what else goes with it.
 * - While the action runs, both buttons are locked and the danger button says "Working…".
 * - If the action fails, the dialog stays open and says why; nothing is half-done on screen.
 * `onConfirm` returns true (or nothing) when done, false to stay open without a message (the screen showed its own),
 * or throws an Error whose message is shown.
 */
export function ConfirmDialog({ open, onOpenChange, title, body, consequences, confirmLabel, keepLabel, onConfirm }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: ReactNode; body?: ReactNode; consequences?: ReactNode[] | undefined;
  confirmLabel: ReactNode; keepLabel?: ReactNode; onConfirm: () => Promise<boolean | void> | boolean | void;
}) {
  const { t, lang } = useAdminI18n();
  const ur = lang === "ur";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keepRef = useRef<HTMLButtonElement>(null);
  // Where focus was when the dialog opened (the button or menu item that asked), so closing returns there.
  const returnTo = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") returnTo.current = document.activeElement as HTMLElement | null;
  wasOpen.current = open;
  useEffect(() => { if (open) { setError(""); setBusy(false); } }, [open]);

  async function run() {
    setBusy(true); setError("");
    try {
      const ok = await onConfirm();
      if (ok !== false) onOpenChange(false);
    } catch (e) {
      setError(fill(t.uiNotDone, { msg: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <AlertDialogContent dir={ur ? "rtl" : "ltr"} className={`max-w-[460px] gap-4 ${ur ? "font-urdu leading-loose" : "font-sans"}`}
        onOpenAutoFocus={(e) => { e.preventDefault(); keepRef.current?.focus(); }}
        onCloseAutoFocus={(e) => { const el = returnTo.current; if (el && el.isConnected && el !== document.body) { e.preventDefault(); el.focus(); } }}>
        <AlertDialogHeader>
          <AlertDialogTitle className="kh-h3" style={{ fontSize: 20 }}>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        {/* What else goes comes straight after the question, then the closing line ("This can't be undone."). */}
        {consequences && consequences.length > 0 && <ul className="kh-consequences">{consequences.map((c, i) => <li key={i}>{c}</li>)}</ul>}
        {body && <AlertDialogDescription className="text-[15px] text-[var(--kh-ink)]">{body}</AlertDialogDescription>}
        {error && <p role="alert" className="kh-err"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
        <div className="kh-c-dialog-actions">
          <Button ref={keepRef} variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>{keepLabel ?? t.uiKeepIt}</Button>
          <Button variant="destructive" disabled={busy} aria-busy={busy || undefined} onClick={() => void run()}>{busy ? t.uiWorking : confirmLabel}</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Figures in one card (canvas "Tickets" totals, "Agencies" stats): a bold label, the figure, and an optional line.
 * Tone colours the figure only; the label says what it means.
 */
export type StatItem = { label: ReactNode; value: ReactNode; tone?: "red" | "amber" | "green" | undefined; hint?: ReactNode };
export function StatStrip({ items, label }: { items: StatItem[]; label?: string }) {
  return (
    <section className="kh-card kh-stats" aria-label={label}>
      {items.map((it, i) => (
        <div key={i} className="kh-stat">
          <p className="kh-stat-label">{it.label}</p>
          <p className={`kh-stat-value${it.tone ? ` kh-stat-value--${it.tone}` : ""}`}>{it.value}</p>
          {it.hint && <p className="kh-mut">{it.hint}</p>}
        </div>
      ))}
    </section>
  );
}

/**
 * A Delete button that asks first in the one confirmation dialog (decision D2), replacing "click again to confirm".
 * `title` names what goes (defaults to the button's label); `body` says what else happens.
 */
export function DeleteButton({ label, title, body, consequences, onConfirm, confirmLabel }: {
  label: string; title?: ReactNode; body?: ReactNode; consequences?: ReactNode[]; confirmLabel?: ReactNode;
  onConfirm: () => Promise<boolean | void> | boolean | void;
}) {
  const { t } = useAdminI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog"><Trash2 /> {label}</Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={title ?? `${label}?`} body={body ?? t.uiCantUndo}
        consequences={consequences} confirmLabel={confirmLabel ?? label} onConfirm={onConfirm} />
    </>
  );
}

/**
 * Field-level messages for a form's existing checks (decision D3). Presentation only: the form keeps its own checks,
 * in its own order; where it used to stop with a pop-up it now also calls `show`, which puts the same message under
 * the field, marks it invalid and moves focus there. Typing in the field clears its message.
 *   const fe = useFieldErrors("ag");            // ids: ag-name, ag-name-err …
 *   if (!name) return fe.show("name", t.agNeedName);
 *   <input {...fe.props("name")} onChange={…; fe.clear("name")} />{fe.msg("name")}
 */
export function useFieldErrors(prefix: string) {
  const [errs, setErrs] = useState<Record<string, string>>({});
  const id = (key: string) => `${prefix}-${key}`;
  return {
    errs,
    show(key: string, message: string): void {
      setErrs({ [key]: message });
      toast.error(message);
      requestAnimationFrame(() => document.getElementById(id(key))?.focus());
    },
    clear(key?: string) {
      setErrs((e) => {
        if (key === undefined) return Object.keys(e).length ? {} : e;
        if (!(key in e)) return e;
        const { [key]: _gone, ...rest } = e;
        return rest;
      });
    },
    props(key: string) {
      return errs[key] ? { id: id(key), "aria-invalid": true as const, "aria-describedby": `${id(key)}-err` } : { id: id(key) };
    },
    msg(key: string) {
      return errs[key] ? <span id={`${id(key)}-err`} className="kh-field-err">{errs[key]}</span> : null;
    },
  };
}
