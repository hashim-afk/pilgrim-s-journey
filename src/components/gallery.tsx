import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, ChevronRight, Facebook, ImageIcon, X } from "lucide-react";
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
 * Photos on the Packages page: an even grid of cropped tiles that opens the full photo.
 * Shows nothing at all while the gallery is empty.
 */
export function PackagesGallery() {
  const { t, l } = useI18n();
  const { gallery } = useContent();
  const [index, setIndex] = useState<number | null>(null);
  const photos = gallery.filter((g) => !!g.src);
  if (!photos.length) return null;
  const p = t.packages;
  return (
    <section id="gallery" aria-labelledby="packages-gallery-title" className="section-space scroll-mt-20 pt-0 md:pt-0">
      <div className="page-container">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl"><p className="eyebrow text-secondary">{p.galleryEyebrow}</p><h2 id="packages-gallery-title" className="mt-3 font-display text-3xl md:text-5xl">{p.galleryTitle}</h2><p className="mt-4 leading-7 text-muted-foreground">{p.galleryText}</p></div>
          <Link to="/gallery" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-primary hover:text-secondary">{p.galleryAll} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link>
        </div>
        <ul className="mt-9 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {photos.map((img, i) => {
            const caption = l(img.caption);
            return (
              <li key={img.src}>
                <button type="button" onClick={() => setIndex(i)} aria-label={caption ? fmt(p.galleryOpenNamed, { caption }) : fmt(p.galleryOpen, { i: i + 1 })}
                  className="group relative block w-full overflow-hidden rounded-md bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary focus-visible:ring-offset-2">
                  <img src={img.src} alt={caption} loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.04] motion-reduce:transition-none" />
                  {caption && <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-primary/85 to-transparent px-3 pb-2 pt-6 text-start text-xs font-semibold text-primary-foreground sm:text-sm">{caption}</span>}
                </button>
              </li>
            );
          })}
        </ul>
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
