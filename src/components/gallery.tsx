import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Facebook, ImageIcon, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { business } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { fmt, Ltr, useI18n } from "@/i18n/context";

export function GalleryGrid() {
  const { t, l, dir } = useI18n();
  const { gallery } = useContent();
  const [index, setIndex] = useState<number | null>(null);
  const touchX = useRef<number | null>(null);
  const n = gallery.length;

  const go = useCallback((delta: number) => setIndex((i) => (i === null ? i : (i + delta + n) % n)), [n]);

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIndex(null);
      if (e.key === "ArrowRight") go(dir === "rtl" ? -1 : 1);
      if (e.key === "ArrowLeft") go(dir === "rtl" ? 1 : -1);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [index, go, dir]);

  if (!n) {
    return (
      <div className="card-surface flex flex-col items-center px-6 py-14 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary/10 text-secondary"><ImageIcon /></span>
        <h3 className="mt-5 font-display text-2xl">{t.gallery.emptyTitle}</h3>
        <p className="mt-3 max-w-md leading-7 text-muted-foreground">{t.gallery.emptyText}</p>
        <Button asChild variant="navy" size="lg" className="mt-6"><a href={business.facebook} target="_blank" rel="noreferrer"><Facebook /> {t.gallery.facebook}</a></Button>
      </div>
    );
  }

  const current = index !== null ? gallery[index] : null;
  return (
    <>
      <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
        {gallery.map((img, i) => (
          <button key={img.src} type="button" onClick={() => setIndex(i)} className="mb-4 block w-full overflow-hidden rounded-md break-inside-avoid">
            <img src={img.src} alt={l(img.caption)} loading="lazy" className="w-full object-cover transition-transform duration-300 hover:scale-[1.02]" />
            <span className="block bg-card px-3 py-2 text-start text-sm"><strong>{l(img.caption)}</strong> <span className="text-muted-foreground">· <Ltr>{img.season}</Ltr></span></span>
          </button>
        ))}
      </div>
      {current && index !== null && (
        <div role="dialog" aria-modal="true" aria-label={l(current.caption)} className="fixed inset-0 z-[70] flex flex-col bg-primary/95 p-4 text-primary-foreground"
          onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
          onTouchEnd={(e) => { const endX = e.changedTouches[0]?.clientX; if (touchX.current === null || endX === undefined) return; const dx = endX - touchX.current; if (Math.abs(dx) > 50) go((dx < 0 ? 1 : -1) * (dir === "rtl" ? -1 : 1)); touchX.current = null; }}>
          <div className="flex items-center justify-between"><span className="text-sm">{fmt(t.gallery.of, { i: index + 1, n })}</span><Button variant="ghost" size="icon" autoFocus onClick={() => setIndex(null)} aria-label={t.gallery.close} className="hover:bg-primary-foreground/10 hover:text-primary-foreground"><X /></Button></div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center">
            <img src={current.src} alt={l(current.caption)} className="max-h-full max-w-full rounded object-contain" />
            <Button variant="ghost" size="icon" onClick={() => go(-1)} aria-label={t.gallery.prev} className="absolute start-0 bg-primary/60 hover:bg-primary hover:text-primary-foreground"><ChevronLeft className="rtl:-scale-x-100" /></Button>
            <Button variant="ghost" size="icon" onClick={() => go(1)} aria-label={t.gallery.next} className="absolute end-0 bg-primary/60 hover:bg-primary hover:text-primary-foreground"><ChevronRight className="rtl:-scale-x-100" /></Button>
          </div>
          <p className="py-3 text-center text-sm">{l(current.caption)} · <Ltr>{current.season}</Ltr></p>
        </div>
      )}
    </>
  );
}
