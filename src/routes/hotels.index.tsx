import { PageHeader } from "@/components/site-shell";
import { HotelCard, HotelLines } from "@/components/hotels";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, type KeyboardEvent } from "react";
import { pageHead } from "@/lib/seo";
import { detailOf, photosOf } from "@/lib/hotel-details";
import { fetchHotels, HOTEL_CITIES, HOTELS_HERO_URL, hotelsIn, type HotelCity, type SiteHotel } from "@/lib/hotels";
import { dicts, fmt, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/hotels/")({
  // The chosen city is in the address, so coming back from a Madinah hotel opens the Madinah list again.
  validateSearch: (search: Record<string, unknown>): { city?: "madina" } => (search["city"] === "madina" ? { city: "madina" } : {}),
  head: ({ match }) => pageHead({ path: "/hotels", lang: match.context.lang, ...dicts[match.context.lang].seo.hotels }),
  loader: () => fetchHotels(),
  staleTime: 60_000,
  pendingComponent: HotelsPending,
  component: HotelsPage,
});

function Hero() {
  const { t } = useI18n();
  const h = t.hotels;
  return <PageHeader title={h.title} intro={h.text} image={HOTELS_HERO_URL} imageAlt={h.heroAlt} />;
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
      <div aria-hidden="true" className="mt-10 grid gap-6 md:grid-cols-2 lg:gap-8">
        {[0, 1].map((i) => <div key={i} className="card-surface overflow-hidden"><div className="aspect-[3/2] animate-pulse bg-muted" /><div className="space-y-3 p-5"><div className="h-5 w-2/3 animate-pulse rounded bg-muted" /><div className="h-4 w-1/2 animate-pulse rounded bg-muted" /></div></div>)}
      </div>
    </div></section>
  </>;
}

/** Makkah / Madina tabs with the hotel cards for the chosen city. Switching never reloads the page. */
function HotelsBrowser({ hotels, failed }: { hotels: SiteHotel[]; failed: boolean }) {
  const { t, dir } = useI18n();
  const h = t.hotels;
  const city: HotelCity = Route.useSearch().city ?? "makkah";
  const navigate = Route.useNavigate();
  const setCity = (c: HotelCity) => void navigate({ search: c === "madina" ? { city: c } : {}, replace: true, resetScroll: false });
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const label = (c: HotelCity) => (c === "makkah" ? h.makkah : h.madina);
  const cityName = (c: HotelCity) => (c === "makkah" ? h.cityMakkah : h.cityMadina);
  const list = hotelsIn(hotels, city);
  const hasPhotos = (x: SiteHotel) => photosOf(x, detailOf(x)).length > 0;
  const withPhoto = list.filter(hasPhotos);
  const withoutPhoto = list.filter((x) => !hasPhotos(x));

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
              {!failed && <span className={`ms-2 text-sm font-medium ${active ? "text-primary-foreground/80" : "text-muted-foreground"}`} aria-hidden="true">{hotelsIn(hotels, c).length}</span>}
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
          <>
            {withPhoto.length > 0 && (
              <ul className="grid gap-6 md:grid-cols-2 lg:gap-8">
                {withPhoto.map((hotel, i) => <li key={hotel.id} className="flex min-w-0"><HotelCard hotel={hotel} headingLevel="h2" eager={i < 2} /></li>)}
              </ul>
            )}
            {withoutPhoto.length > 0 && <HotelLines hotels={withoutPhoto} city={city} />}
          </>
        )}
      </div>
    </div></section>
  );
}
