import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState, type KeyboardEvent } from "react";
import { Bus, Footprints, Hotel } from "lucide-react";
import { pageHead } from "@/lib/seo";
import { coverOf, distanceLabel, fetchHotels, HOTEL_CITIES, HOTELS_HERO_URL, hotelsIn, type HotelCity, type SiteHotel } from "@/lib/hotels";
import { fmt, Ltr, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/hotels")({
  head: () => pageHead({
    path: "/hotels",
    title: "Hotels in Makkah & Madina | Karwan-e-Hasnat Travel & Tours",
    description: "The hotels Karwan-e-Hasnat Travel & Tours offers for Umrah stays in Makkah and Madina.",
  }),
  loader: () => fetchHotels(),
  staleTime: 60_000,
  pendingComponent: HotelsPending,
  component: HotelsPage,
});

function Hero() {
  const { t } = useI18n();
  const h = t.hotels;
  return (
    <section className="relative isolate overflow-hidden bg-primary text-primary-foreground">
      <img src={HOTELS_HERO_URL} alt={h.heroAlt} width={1600} height={1067} fetchPriority="high" className="absolute inset-0 -z-10 h-full w-full object-cover" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-primary/75" />
      <div className="page-container py-20 md:py-28">
        <p className="eyebrow text-accent">{h.eyebrow}</p>
        <h1 className="mt-4 max-w-3xl font-display text-4xl md:text-6xl">{h.title}</h1>
        <p className="mt-5 max-w-2xl leading-8 text-primary-foreground/85">{h.text}</p>
      </div>
    </section>
  );
}

function HotelsPage() {
  const { hotels, failed } = Route.useLoaderData();
  return <>
    <Hero />
    <HotelsBrowser hotels={hotels} failed={failed} />
  </>;
}

function HotelsPending() {
  const { t } = useI18n();
  return <>
    <Hero />
    <section className="section-space"><div className="page-container">
      <p role="status" className="sr-only">{t.hotels.loading}</p>
      <div aria-hidden="true" className="mx-auto h-14 max-w-md animate-pulse rounded-lg bg-muted" />
      <div aria-hidden="true" className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => <div key={i} className="card-surface overflow-hidden"><div className="aspect-[4/3] animate-pulse bg-muted" /><div className="space-y-3 p-5"><div className="h-5 w-2/3 animate-pulse rounded bg-muted" /><div className="h-4 w-1/2 animate-pulse rounded bg-muted" /></div></div>)}
      </div>
    </div></section>
  </>;
}

/** Makkah / Madina tabs with the hotel cards for the chosen city. Switching never reloads the page. */
function HotelsBrowser({ hotels, failed }: { hotels: SiteHotel[]; failed: boolean }) {
  const { t, dir } = useI18n();
  const h = t.hotels;
  const [city, setCity] = useState<HotelCity>("makkah");
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const label = (c: HotelCity) => (c === "makkah" ? h.makkah : h.madina);
  const cityName = (c: HotelCity) => (c === "makkah" ? h.cityMakkah : h.cityMadina);
  const list = hotelsIn(hotels, city);

  // Arrow keys move between the two tabs (Home/End too), as screen-reader users expect.
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = HOTEL_CITIES.length;
    let next = -1;
    const forward = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
    const back = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
    if (e.key === forward || e.key === "ArrowDown") next = (i + 1) % n;
    else if (e.key === back || e.key === "ArrowUp") next = (i - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    setCity(HOTEL_CITIES[next]!);
    tabs.current[next]?.focus();
  };

  return (
    <section className="section-space"><div className="page-container">
      <div role="tablist" aria-label={h.choose} className="mx-auto grid max-w-md grid-cols-2 gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-sm">
        {HOTEL_CITIES.map((c, i) => {
          const active = c === city;
          return (
            <button key={c} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab" id={`hotels-tab-${c}`} aria-selected={active} aria-controls="hotels-panel" tabIndex={active ? 0 : -1}
              onClick={() => setCity(c)} onKeyDown={(e) => onKey(e, i)}
              className={`min-h-12 cursor-pointer rounded-lg px-3 text-sm font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:text-base ${active ? "bg-primary text-primary-foreground shadow" : "text-primary hover:bg-muted"}`}>
              {label(c)}
            </button>
          );
        })}
      </div>

      <div id="hotels-panel" role="tabpanel" aria-labelledby={`hotels-tab-${city}`} tabIndex={0} className="mt-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-4">
        {failed ? (
          <p role="alert" className="card-surface mx-auto max-w-xl p-6 text-center text-muted-foreground">{h.error}</p>
        ) : list.length === 0 ? (
          <p className="card-surface mx-auto max-w-xl p-6 text-center text-muted-foreground">{fmt(h.empty, { city: cityName(city) })}</p>
        ) : (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((hotel) => <li key={hotel.id} className="flex"><HotelCard hotel={hotel} cityName={cityName(hotel.city)} /></li>)}
          </ul>
        )}
      </div>
    </div></section>
  );
}

function HotelCard({ hotel, cityName }: { hotel: SiteHotel; cityName: string }) {
  const { t } = useI18n();
  const h = t.hotels;
  const cover = coverOf(hotel);
  // Only what has been saved is shown: no category for "None", no distance when blank, no shuttle text for "No".
  const category = hotel.category !== "none" ? h.categories[hotel.category] : null;
  const distance = distanceLabel(hotel.distance_m, "{m}");
  const [before = "", after = ""] = h.distance.split("{m}");
  return (
    <article className="card-surface flex w-full flex-col overflow-hidden">
      <div className="relative aspect-[4/3] overflow-hidden bg-muted">
        {cover ? (
          <img src={cover.url} alt={fmt(h.photoAlt, { name: hotel.name, city: cityName })} loading="lazy" decoding="async" className="h-full w-full object-cover" />
        ) : (
          <div role="img" aria-label={fmt(h.noPhoto, { name: hotel.name })} className="flex h-full w-full items-center justify-center bg-gradient-to-br from-muted to-secondary/10">
            <Hotel className="h-12 w-12 text-primary/30" aria-hidden="true" strokeWidth={1.5} />
          </div>
        )}
        {category && <span className="absolute start-3 top-3 rounded-sm bg-accent px-2.5 py-1 text-xs font-bold text-accent-foreground shadow-sm">{category}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <h2 dir="ltr" className="text-start font-display text-xl leading-snug break-words rtl:text-end">{hotel.name}</h2>
        {(distance || hotel.shuttle) && (
          <ul className="mt-auto flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
            {distance && <li className="inline-flex items-center gap-1.5"><Footprints className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" /><span>{before}<Ltr>{distance}</Ltr>{after}</span></li>}
            {hotel.shuttle && <li className="inline-flex items-center gap-1.5 rounded-full bg-secondary/10 px-2.5 py-0.5 font-semibold text-primary"><Bus className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />{h.shuttle}</li>}
          </ul>
        )}
      </div>
    </article>
  );
}
