import { detailOf } from "./hotel-details";
import type { HotelCity } from "./hotels";
import { currentPriceLists } from "./price-lists";
import type { PriceHotel, PriceList } from "./site-data";

/** Which pages belong together, worked out from the current price lists, so the links go away when a list does. */

const side = (city: HotelCity) => (city === "makkah" ? "makkah" : "madinah");

/** The hotels nearest the Haram on the current price lists, nearest first. Hotels without a distance are left out. */
export function closestHotels(city: HotelCity, count: number, now?: Date): PriceHotel[] {
  const seen = new Map<string, PriceHotel>();
  for (const hotel of currentPriceLists(now).flatMap((l) =>
    l.packages.flatMap((p) => p[side(city)]),
  )) {
    if (!hotel.metres) continue;
    const id = detailOf({ name: hotel.name, city })?.slug ?? hotel.name;
    if (!seen.has(id)) seen.set(id, hotel);
  }
  return [...seen.values()].sort((a, b) => a.metres! - b.metres!).slice(0, count);
}

/** Current price lists with this hotel in them, and its lowest 15-day price there (null: price on request). */
export function listsWithHotel(
  slug: string,
  city: HotelCity,
  now?: Date,
): { list: PriceList; from: number | null }[] {
  return currentPriceLists(now).flatMap((list) => {
    const mine = list.packages.filter((p) =>
      p[side(city)].some((h) => detailOf({ name: h.name, city })?.slug === slug),
    );
    if (!mine.length) return [];
    const prices = mine.flatMap((p) => p.days15 ?? []).filter((n): n is number => n !== null);
    return [{ list, from: prices.length ? Math.min(...prices) : null }];
  });
}
