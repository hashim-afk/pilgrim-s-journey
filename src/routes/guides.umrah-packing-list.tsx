// OWNER: have this guide's content (src/i18n/en.ts + ur.ts → guides.items.packing) checked before relying on it.
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GuideLayout, guideHead } from "@/components/guide-layout";
import { dicts, fmt, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/umrah-packing-list")({
  head: ({ match }) => {
    const { lang } = match.context;
    const { title, description } = dicts[lang].guides.items.packing;
    return guideHead({ path: "/guides/umrah-packing-list", lang, title, description });
  },
  component: Page,
});

const KEY = "kh-packing-list";

function Page() {
  const { t } = useI18n();
  const g = t.guides.items.packing;
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  useEffect(() => { try { setChecked(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { /* ignore */ } }, []);
  function toggle(id: string) {
    setChecked((prev) => { const next = { ...prev, [id]: !prev[id] }; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ } return next; });
  }
  function reset() { setChecked({}); try { localStorage.removeItem(KEY); } catch { /* ignore */ } }
  const total = g.sections.reduce((n, s) => n + s.items.length, 0);
  const done = Object.values(checked).filter(Boolean).length;

  return (
    <GuideLayout guide="packing" title={g.title} intro={g.intro} toc={g.sections}>
      <div className="sticky top-20 z-10 -mx-1 mb-6 flex items-center justify-between gap-3 rounded-md border border-border bg-card/95 px-4 py-2 backdrop-blur">
        <span className="text-sm font-semibold">{fmt(t.guides.packedProgress, { done: "\u2066" + done + "\u2069", total: "\u2066" + total + "\u2069" })}</span>
        <Button variant="ghost" size="sm" onClick={reset} className="min-h-11"><RotateCcw className="h-4 w-4" /> {t.guides.reset}</Button>
      </div>
      {g.sections.map((s) => (
        <section key={s.id} id={s.id} className="scroll-mt-36 border-b border-border py-7 last:border-0">
          <h2 className="font-display text-2xl">{s.title}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {s.items.map((item, i) => {
              const id = `${s.id}-${i}`;
              const on = !!checked[id];
              return (
                <li key={id}>
                  <label className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 transition-colors ${on ? "border-success/40 bg-success/10" : "border-border bg-card hover:border-secondary"}`}>
                    <input type="checkbox" className="peer sr-only" checked={on} onChange={() => toggle(id)} />
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-ring ${on ? "border-success bg-success text-success-foreground" : "border-input"}`}>{on && <Check className="h-4 w-4" />}</span>
                    <span className={`text-sm leading-6 ${on ? "text-muted-foreground line-through" : ""}`}>{item}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </GuideLayout>
  );
}

