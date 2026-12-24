import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Images, MapPin } from "lucide-react";
import { useRef, useState } from "react";
import { Lightbox, type Photo } from "@/components/gallery";
import { AskButton, facilityIcons, HotelCard, HotelFacts, useHotelText } from "@/components/hotels";
import { Button } from "@/components/ui/button";
import { dicts, fmt, useI18n } from "@/i18n/context";
import { detailOf, hotelAt, hotelDetails, loadHotels, photosOf, type HotelPhoto } from "@/lib/hotel-details";
import { hotelsIn, type SiteHotel } from "@/lib/hotels";
import { pkr } from "@/lib/price-lists";
import { listsWithHotel } from "@/lib/related";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/hotels/$slug")({
  loader: async ({ params }) => {
    const { hotels } = await loadHotels();
    const hotel = hotelAt(params.slug, hotels);
    if (!hotel) throw notFound();
    const others = hotelsIn(hotels, hotel.city).filter((h) => h.id !== hotel.id && (detailOf(h)?.photos.length ?? 0) > 0);
    // The next hotels in the list, starting again at the top, so every page leads somewhere different.
    const from = Math.max(0, others.findIndex((h) => h.sort_order > hotel.sort_order));
    return { hotel, others: [...others.slice(from), ...others.slice(0, from)].slice(0, 2) };
  },
  staleTime: 60_000,
  head: ({ match, params }) => {
    const { lang } = match.context;
    const detail = hotelDetails.find((d) => d.slug === params.slug);
    if (!detail?.about) return {};
    const h = dicts[lang].hotels;
    const city = detail.city === "makkah" ? h.cityMakkah : h.cityMadina;
    return pageHead({ path: `/hotels/${detail.slug}`, lang, title: fmt(h.pageTitle, { name: detail.name[lang], city }), description: detail.about[lang] });
  },
  component: HotelPage,
});

function HotelPage() {
  const { hotel, others } = Route.useLoaderData();
  const { t, l } = useI18n();
  const h = t.hotels;
  const text = useHotelText();
  const detail = detailOf(hotel)!;
  const photos = photosOf(hotel, detail);
  const city = text.cityName(hotel.city);
  const area = text.areaOf(hotel);
  const lists = listsWithHotel(detail.slug, hotel.city);

  return (
    <>
      <section>
        <div className="page-container pt-8 md:pt-12">
          <Link to="/hotels" search={hotel.city === "madina" ? { city: "madina" } : {}} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"><ArrowLeft className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /> {fmt(h.back, { city })}</Link>
          <h1 className="display-xl mt-3">{text.nameNode(hotel)}</h1>
          <p className="mt-4 flex items-start gap-2 text-lg leading-8 text-muted-foreground"><MapPin className="mt-1.5 h-5 w-5 shrink-0" aria-hidden="true" />{area ? `${area}${t.common.listComma}${city}` : city}</p>
          <HotelFacts hotel={hotel} className="mt-4 text-base" />
          <HotelPhotos key={hotel.id} hotel={hotel} photos={photos} />
        </div>
      </section>

      <section className="section-space">
        <div className="page-container grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
          <div className="min-w-0">
            <h2 className="display-lg">{h.about}</h2>
            {detail.about && <p className="mt-5 max-w-2xl text-lg leading-8 text-foreground/85">{l(detail.about)}</p>}
            {detail.seen.length > 1 && <>
              <h2 className="mt-12 font-display text-2xl">{h.facilities}</h2>
              <ul className="mt-5 grid gap-x-8 sm:grid-cols-2">
                {detail.seen.map((f) => { const Icon = facilityIcons[f]; return (
                  <li key={f} className="flex min-h-14 items-center gap-3 border-b border-border py-3"><Icon className="h-5 w-5 shrink-0 text-secondary" aria-hidden="true" />{h.seen[f]}</li>
                ); })}
              </ul>
              <p className="mt-5 max-w-2xl text-sm leading-6 text-muted-foreground">{h.facilitiesNote}</p>
            </>}
            {lists.length > 0 && <>
              <h2 className="mt-12 font-display text-2xl">{h.packagesTitle}</h2>
              <ul className="mt-5 border-t border-border">
                {lists.map(({ list, from }) => (
                  <li key={list.id}><Link to="/packages" hash={`prices-${list.id}`} className="group flex min-h-16 items-center justify-between gap-4 border-b border-border py-3">
                    <span><span className="block font-medium text-primary underline-offset-4 group-hover:underline">{l(list.title)}</span><span className="mt-1 block text-[15px] text-muted-foreground">{from === null ? t.packages.prices.onRequest : fmt(h.packagesFrom, { price: pkr(from, t), ticket: l(list.ticket) })}</span></span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-primary rtl:-scale-x-100" aria-hidden="true" />
                  </Link></li>
                ))}
              </ul>
            </>}
          </div>
          <aside className="card-surface p-6 lg:sticky lg:top-24">
            <h2 className="font-display text-2xl leading-snug">{h.enquireTitle}</h2>
            <p className="mt-3 leading-7 text-muted-foreground">{h.enquireText}</p>
            <AskButton hotel={hotel} className="mt-6 w-full" />
            {detail.map && <Button asChild variant="quiet" size="lg" className="mt-3 w-full"><a href={detail.map} target="_blank" rel="noreferrer"><MapPin /> {h.openMap}</a></Button>}
          </aside>
        </div>
      </section>

      {others.length > 0 && (
        <section className="section-space border-t border-border">
          <div className="page-container">
            <h2 className="display-lg">{fmt(h.others, { city })}</h2>
            <ul className="mt-9 grid gap-6 md:grid-cols-2 lg:gap-8">{others.map((o) => <li key={o.id} className="flex min-w-0"><HotelCard hotel={o} /></li>)}</ul>
          </div>
        </section>
      )}
    </>
  );
}

/** Phones swipe through every photo; from tablets up, five are laid out together and the rest open full screen. */
function HotelPhotos({ hotel, photos }: { hotel: SiteHotel; photos: HotelPhoto[] }) {
  const { t } = useI18n();
  const h = t.hotels;
  const text = useHotelText();
  const [index, setIndex] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = (i: number, from: HTMLElement) => { opener.current = from; setIndex(i); };
  const label = (p: HotelPhoto) => text.photoLabel(p);
  const full: Photo[] = photos.map((p) => ({ src: p.full, caption: { en: label(p), ur: label(p) }, season: "" }));
  return (
    <div className="relative mt-8">
      <ul aria-label={h.photosTitle} className="-mx-5 flex snap-x snap-mandatory gap-2 overflow-x-auto px-5 pb-2 sm:mx-0 sm:grid sm:aspect-[2/1] sm:grid-cols-4 sm:grid-rows-2 sm:overflow-hidden sm:rounded-2xl sm:p-0">
        {photos.map((p, i) => (
          <li key={p.src} className={`relative aspect-[4/3] min-h-0 w-[86%] shrink-0 snap-center overflow-hidden rounded-xl bg-muted sm:aspect-auto sm:w-auto sm:rounded-none ${i === 0 ? "sm:col-span-2 sm:row-span-2" : i > 4 ? "sm:hidden" : ""}`}>
            <button type="button" onClick={(e) => open(i, e.currentTarget)} aria-label={fmt(h.openPhoto, { i: i + 1, what: label(p) })} className="group block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <img src={p.src} srcSet={p.srcSet} sizes={i === 0 ? "(min-width: 1200px) 37rem, (min-width: 640px) 48vw, 84vw" : "(min-width: 1200px) 18rem, (min-width: 640px) 24vw, 84vw"} alt={i === 0 ? fmt(h.photoAlt, { name: text.nameOf(hotel), city: text.cityName(hotel.city) }) : label(p)}
                loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : undefined} decoding="async" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transform-none" />
            </button>
          </li>
        ))}
      </ul>
      {photos.length > 1 && <Button type="button" variant="quiet" onClick={(e) => open(0, e.currentTarget)} className="mt-3 min-h-11 sm:absolute sm:bottom-4 sm:end-4 sm:mt-0 sm:bg-card sm:shadow-md"><Images /> {fmt(h.allPhotos, { n: photos.length })}</Button>}
      <Lightbox photos={full} index={index} setIndex={(fn) => setIndex((i) => { const next = fn(i); if (next === null) opener.current?.focus(); return next; })} />
    </div>
  );
}
