import { priceLists, type PriceList, type PricePackage } from "./site-data";
import { fmt } from "@/lib/fmt";
import type { Dict, Faq } from "@/i18n/en";
import type { SiteLang } from "./site-paths";

/** Today's date in Pakistan as YYYY-MM-DD, whatever clock the server runs on. */
export function pakistanToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
}

/** Lists that may still be shown. A list hides itself after its last day, so old prices never stay up. */
export function currentPriceLists(now?: Date): PriceList[] {
  const today = pakistanToday(now);
  return priceLists.filter((list) => today <= list.showUntil);
}

export function pkr(amount: number): string {
  return `PKR ${amount.toLocaleString("en-US")}`;
}

/** Lowest price in a list for a trip length, or null when nothing is priced. */
export function lowest(list: PriceList, days: "days15" | "days21"): number | null {
  const all = list.packages
    .flatMap((p: PricePackage) => p[days] ?? [])
    .filter((n): n is number => n !== null);
  return all.length ? Math.min(...all) : null;
}

/** The cost question answered with today's lowest prices; the plain answer once no list is current. */
export function faqsWithPrices(t: Dict, lang: SiteLang, now?: Date): Faq[] {
  const p = t.packages.prices;
  const lines = currentPriceLists(now).flatMap((list) => {
    const d15 = lowest(list, "days15");
    const d21 = lowest(list, "days21");
    if (d15 === null || d21 === null) return [];
    return [
      fmt(list.ticketIncluded ? p.costWith : p.costWithout, {
        season: list.short[lang],
        d15: pkr(d15),
        d21: pkr(d21),
      }),
    ];
  });
  if (!lines.length) return t.home.faqs;
  return t.home.faqs.map((f) =>
    f.kind === "cost" ? { ...f, a: [...lines, p.costEnd].join(" ") } : f,
  );
}

/** Lowest current prices that include the flight ticket, for the page about Rawalpindi and Islamabad. */
export function lowestWithTicket(now?: Date): { d15: number; d21: number } | null {
  const lists = currentPriceLists(now).filter((l) => l.ticketIncluded);
  const min = (days: "days15" | "days21") =>
    Math.min(...lists.map((l) => lowest(l, days) ?? Infinity));
  const d15 = min("days15");
  const d21 = min("days21");
  return Number.isFinite(d15) && Number.isFinite(d21) ? { d15, d21 } : null;
}
