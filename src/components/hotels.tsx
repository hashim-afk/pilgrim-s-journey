/* Pieces shared by the Hotels page and each hotel's own page. */
import { Link } from "@tanstack/react-router";
import { AirVent, Accessibility, ArrowRight, Bus, Coffee, CookingPot, DoorOpen, Footprints, MapPin, MessageCircle, MoonStar, Refrigerator, Sofa, Star, Store, Tv, Utensils, Wind, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { fmt, Ltr, useI18n } from "@/i18n/context";
import { detailOf, photosOf, type Facility, type HotelPhoto } from "@/lib/hotel-details";
import { distanceLabel, type HotelCity, type SiteHotel } from "@/lib/hotels";
import { whatsappLink } from "@/lib/site-data";

export const facilityIcons: Record<Facility, LucideIcon> = {
  lounge: Sofa, lifts: DoorOpen, dining: Utensils, prayer: MoonStar, shop: Store, kitchen: CookingPot,
  ac: AirVent, tv: Tv, fridge: Refrigerator, kettle: Coffee, hairdryer: Wind, accessible: Accessibility,
};

/** Everything the pages show about one hotel, in the visitor's language. */
export function useHotelText() {
  const { t, l, lang } = useI18n();
  const h = t.hotels;
  const cityName = (c: HotelCity) => (c === "makkah" ? h.cityMakkah : h.cityMadina);
  const nameOf = (hotel: SiteHotel) => { const d = detailOf(hotel); return d ? l(d.name) : hotel.name; };
  return {
    cityName, nameOf,
    /** Hotels we have no Urdu name for keep their English name, set left to right. */
    nameNode: (hotel: SiteHotel): ReactNode => (lang === "ur" && !detailOf(hotel) ? <Ltr>{hotel.name}</Ltr> : nameOf(hotel)),
    areaOf: (hotel: SiteHotel) => { const a = detailOf(hotel)?.area; return a ? l(a) : null; },
    photoLabel: (p: HotelPhoto) => h.kinds[p.kind ?? "photo"],
    askUrl: (hotel: SiteHotel) => whatsappLink(fmt(h.askMessage, { name: nameOf(hotel), city: cityName(hotel.city) })),
  };
}

export function Distance({ metres, about = false }: { metres: number; about?: boolean }) {
  const { t } = useI18n();
  const [before = "", after = ""] = (about ? t.hotels.distanceAbout : t.hotels.distance).split("{m}");
  return <span>{before}<Ltr>{distanceLabel(metres, "{m}")}</Ltr>{after}</span>;
}

/** Distance, shuttle and category as saved in the admin. Anything not saved is simply left out. */
export function HotelFacts({ hotel, className = "" }: { hotel: SiteHotel; className?: string }) {
  const { t } = useI18n();
  const h = t.hotels;
  if (!hotel.distance_m && !hotel.shuttle && hotel.category === "none") return null;
  const item = "inline-flex items-center gap-1.5";
  const icon = "h-4 w-4 shrink-0 text-secondary";
  return (
    <ul className={`flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium ${className}`}>
      {hotel.distance_m && <li className={item}><Footprints className={icon} aria-hidden="true" /><Distance metres={hotel.distance_m} about={detailOf(hotel)?.estimate === hotel.distance_m} /></li>}
      {hotel.shuttle && <li className={item}><Bus className={icon} aria-hidden="true" />{h.shuttle}</li>}
      {hotel.category !== "none" && <li className={item}><Star className={icon} aria-hidden="true" />{h.categories[hotel.category]}</li>}
    </ul>
  );
}

/** The cover, then a room and one other kind of place, so a card shows what staying there is like. */
export function cardPhotos(photos: HotelPhoto[]): HotelPhoto[] {
  const [cover, ...rest] = photos;
  if (!cover) return [];
  const second = rest.find((p) => p.kind === "room") ?? rest[0];
  const others = rest.filter((p) => p !== second && p.kind !== "bathroom");
  const third = others.find((p) => p.kind !== "room" && p.kind !== cover.kind) ?? others.find((p) => p.kind !== "room") ?? others[0];
  return second && third ? [cover, second, third] : [cover];
}

export function HotelCard({ hotel, headingLevel: Heading = "h3", eager = false }: { hotel: SiteHotel; headingLevel?: "h2" | "h3"; eager?: boolean }) {
  const { t } = useI18n();
  const h = t.hotels;
  const text = useHotelText();
  const detail = detailOf(hotel);
  const photos = photosOf(hotel, detail);
  const shown = cardPhotos(photos);
  const area = text.areaOf(hotel);
  const city = text.cityName(hotel.city);
  const hasPage = !!detail && detail.photos.length > 0;
  const seen = detail?.seen.slice(0, 5) ?? [];
  const image = (p: HotelPhoto, sizes: string, className: string) => (
    <div key={p.src} className={`relative min-h-0 min-w-0 overflow-hidden bg-muted ${className}`}>
      <img src={p.src} srcSet={p.srcSet} sizes={sizes} alt={p === shown[0] ? fmt(h.photoAlt, { name: text.nameOf(hotel), city }) : text.photoLabel(p)} loading={eager ? "eager" : "lazy"} decoding="async"
        className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transform-none" />
    </div>
  );
  return (
    <article className="card-surface group relative flex w-full flex-col overflow-hidden transition-shadow duration-300 focus-within:ring-2 focus-within:ring-ring hover:shadow-[0_18px_40px_-24px_rgb(20_36_63/0.45)]">
      <div className={`grid aspect-[3/2] gap-1 ${shown.length === 3 ? "grid-cols-3 grid-rows-2" : ""}`}>
        {shown[0] && image(shown[0], shown.length === 3 ? "(min-width: 768px) 24rem, 64vw" : "(min-width: 768px) 36rem, 96vw", shown.length === 3 ? "col-span-2 row-span-2" : "")}
        {shown.length === 3 && shown.slice(1).map((p) => image(p, "(min-width: 768px) 12rem, 32vw", ""))}
      </div>
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <Heading className="font-display text-2xl leading-snug break-words">
          {hasPage ? <Link to="/hotels/$slug" params={{ slug: detail.slug }} className="outline-none after:absolute after:inset-0 after:content-['']">{text.nameNode(hotel)}</Link> : text.nameNode(hotel)}
        </Heading>
        {area && <p className="mt-1.5 flex items-start gap-1.5 text-sm leading-6 text-muted-foreground"><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />{area}</p>}
        <HotelFacts hotel={hotel} className="mt-4" />
        {seen.length > 1 && (
          <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-4 text-sm text-muted-foreground">
            {seen.map((f) => { const Icon = facilityIcons[f]; return <li key={f} className="inline-flex items-center gap-1.5"><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{h.seen[f]}</li>; })}
          </ul>
        )}
        <div className="mt-auto pt-5">
          {hasPage
            ? <span aria-hidden="true" className="inline-flex items-center gap-2 text-sm font-semibold text-primary underline-offset-4 group-hover:underline">{h.seePhotos}<ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" /></span>
            : <AskLink hotel={hotel} />}
        </div>
      </div>
    </article>
  );
}

export function AskLink({ hotel }: { hotel: SiteHotel }) {
  const { t } = useI18n();
  const text = useHotelText();
  return <a href={text.askUrl(hotel)} target="_blank" rel="noreferrer" aria-label={`${t.hotels.ask}: ${text.nameOf(hotel)}`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline"><MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />{t.hotels.ask}</a>;
}

/** Hotels we have no photos of yet: an honest line each instead of an empty picture. */
export function HotelLines({ hotels, city }: { hotels: SiteHotel[]; city: HotelCity }) {
  const { t } = useI18n();
  const h = t.hotels;
  const text = useHotelText();
  return (
    <div className="mt-16 grid gap-6 border-t border-border pt-12 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-12">
      <div><h2 className="font-display text-2xl">{fmt(h.listTitle, { city: text.cityName(city) })}</h2><p className="mt-2 leading-7 text-muted-foreground">{h.listText}</p></div>
      <ul className="divide-y divide-border border-y border-border">
        {hotels.map((hotel) => { const area = text.areaOf(hotel); return (
          <li key={hotel.id} className="flex flex-col gap-x-6 gap-y-2 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold break-words">{text.nameNode(hotel)}</h3>
              {area && <p className="mt-0.5 text-sm text-muted-foreground">{area}</p>}
              <HotelFacts hotel={hotel} className="mt-1.5" />
            </div>
            <div className="shrink-0"><AskLink hotel={hotel} /></div>
          </li>
        ); })}
      </ul>
    </div>
  );
}

export function AskButton({ hotel, className = "" }: { hotel: SiteHotel; className?: string }) {
  const { t } = useI18n();
  const text = useHotelText();
  return <Button asChild variant="navy" size="lg" className={className}><a href={text.askUrl(hotel)} target="_blank" rel="noreferrer"><MessageCircle /> {t.hotels.ask}</a></Button>;
}
