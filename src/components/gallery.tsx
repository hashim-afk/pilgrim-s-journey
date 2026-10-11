import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Facebook, ImageIcon, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { business } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { fmt, Ltr, useI18n } from "@/i18n/context";

type Photo = { src: string; caption: { en: string; ur: string }; season: string };

/** Full-screen viewer with previous/next, swipe and keyboard support. */
function Lightbox({ photos, index, setIndex }: { photos: Photo[]; index: number | null; setIndex: (fn: (i: number | null) => number | null) => void }) {
  const { t, l, dir } = useI18n();
  const touchX = useRef<number | null>(null);
  const n = photos.length;
  const go = useCallback((delta: number) => setIndex((i) => (i === null ? i : (i + delta + n) % n)), [n, setIndex]);

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIndex(() => null);
      if (e.key === "ArrowRight") go(dir === "rtl" ? -1 : 1);
      if (e.key === "ArrowLeft") go(dir === "rtl" ? 1 : -1);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [index, go, dir, setIndex]);

  const current = index !== null ? photos[index] : null;
  if (!current || index === null) return null;
  const label = l(current.caption) || t.gallery.title;
  return (
    <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[70] flex flex-col bg-primary/95 p-4 text-primary-foreground"
      onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => { const endX = e.changedTouches[0]?.clientX; if (touchX.current === null || endX === undefined) return; const dx = endX - touchX.current; if (Math.abs(dx) > 50) go((dx < 0 ? 1 : -1) * (dir === "rtl" ? -1 : 1)); touchX.current = null; }}>
      <div className="flex items-center justify-between"><span className="text-sm">{fmt(t.gallery.of, { i: index + 1, n })}</span><Button variant="ghost" size="icon" autoFocus onClick={() => setIndex(() => null)} aria-label={t.gallery.close} className="hover:bg-primary-foreground/10 hover:text-primary-foreground"><X /></Button></div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <img src={current.src} alt={label} className="max-h-full max-w-full rounded object-contain" />
        {n > 1 && <>
          <Button variant="ghost" size="icon" onClick={() => go(-1)} aria-label={t.gallery.prev} className="absolute start-0 bg-primary/60 hover:bg-primary hover:text-primary-foreground"><ChevronLeft className="rtl:-scale-x-100" /></Button>
          <Button variant="ghost" size="icon" onClick={() => go(1)} aria-label={t.gallery.next} className="absolute end-0 bg-primary/60 hover:bg-primary hover:text-primary-foreground"><ChevronRight className="rtl:-scale-x-100" /></Button>
        </>}
      </div>
      {(l(current.caption) || current.season) && <p className="py-3 text-center text-sm">{l(current.caption)}{l(current.caption) && current.season && " · "}<Ltr>{current.season}</Ltr></p>}
    </div>
  );
}

/**
 * Umrah package advertisements on the Packages page. Posters are shown whole at their own shape
 * (never cropped) so prices, dates and phone numbers stay readable. Tapping one opens it full size.
 * Shows nothing at all while there are no posters.
 */
export function PackagePosters() {
  const { t } = useI18n();
  const { posters } = useContent();
  const [index, setIndex] = useState<number | null>(null);
  const list = posters.filter((x) => !!x.src);
  if (!list.length) return null;
  const p = t.packages;
  const photos: Photo[] = list.map((x) => ({ src: x.src, caption: { en: x.title, ur: x.title }, season: "" }));
  return (
    <section id="package-offers" aria-labelledby="package-offers-title" className="section-space scroll-mt-20 pt-0 md:pt-0">
      <div className="page-container">
        <div className="max-w-2xl"><p className="eyebrow text-secondary">{p.postersEyebrow}</p><h2 id="package-offers-title" className="mt-3 font-display text-3xl md:text-5xl">{p.postersTitle}</h2><p className="mt-4 leading-7 text-muted-foreground">{p.postersText}</p></div>
        <ul className={`mt-9 gap-5 ${list.length === 1 ? "mx-auto max-w-xl" : "columns-1 sm:columns-2 lg:columns-3"}`}>
          {list.map((x, i) => (
            <li key={x.src} className="mb-5 break-inside-avoid">
              <figure className="card-surface overflow-hidden">
                <button type="button" onClick={() => setIndex(i)} aria-label={x.title ? fmt(p.postersOpenNamed, { title: x.title }) : fmt(p.postersOpen, { i: i + 1 })}
                  className="block w-full cursor-zoom-in bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-secondary">
                  <img src={x.src} alt={x.title || fmt(p.postersOpen, { i: i + 1 })} loading="lazy" decoding="async" className="block h-auto w-full" />
                </button>
                {x.title && <figcaption className="px-4 py-3 text-sm font-semibold"><bdi dir="auto">{x.title}</bdi></figcaption>}
              </figure>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-muted-foreground">{p.postersTap}</p>
      </div>
      <Lightbox photos={photos} index={index} setIndex={setIndex} />
    </section>
  );
}

export function GalleryGrid() {
  const { t, l } = useI18n();
  const { gallery } = useContent();
  const [index, setIndex] = useState<number | null>(null);
  const n = gallery.length;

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

  return (
    <>
      <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
        {gallery.map((img, i) => (
          <button key={img.src} type="button" onClick={() => setIndex(i)} className="mb-4 block w-full overflow-hidden rounded-md break-inside-avoid">
            <img src={img.src} alt={l(img.caption)} loading="lazy" className="w-full object-cover transition-transform duration-300 hover:scale-[1.02]" />
            {(l(img.caption) || img.season) && <span className="block bg-card px-3 py-2 text-start text-sm"><strong>{l(img.caption)}</strong>{img.season && <span className="text-muted-foreground"> · <Ltr>{img.season}</Ltr></span>}</span>}
          </button>
        ))}
      </div>
      <Lightbox photos={gallery} index={index} setIndex={setIndex} />
    </>
  );
}
