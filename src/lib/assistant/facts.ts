import { business, type PriceHotel, type PriceList } from "../site-data";
import { currentPriceLists } from "../price-lists";
import { detailOf } from "../hotel-details";
import { en } from "@/i18n/en";
import type { SiteContent } from "../content";

/**
 * What the enquiry assistant is allowed to state: the same prices, hotels, group dates and answers as the website.
 * Built on every request, so a change to site-data.ts or in the admin reaches the assistant without a second copy.
 */
const hotel = (h: PriceHotel, city: "makkah" | "madina") => {
  const name = detailOf({ name: h.name, city })?.name.en ?? h.name;
  const extra = [
    h.metres ? `about ${h.metres} m from the Haram` : null,
    h.central ? "in the central area" : null,
    h.stars ? `${h.stars} star` : null,
    h.shuttle ? "shuttle" : null,
  ].filter(Boolean);
  return extra.length ? `${name} (${extra.join(", ")})` : name;
};

const row = (label: string, prices: PriceList["packages"][number]["days15"]) =>
  prices
    ? `${label}: ${(["sharing", "quad", "triple", "double"] as const)
        .map(
          (room, i) =>
            `${room} ${prices[i] === null ? "not offered" : prices[i]!.toLocaleString("en-US")}`,
        )
        .join(", ")}`
    : null;

function priceListText(list: PriceList): string {
  const lines = list.packages.map((p, i) => {
    const hotels = `Makkah: ${p.makkah.map((h) => hotel(h, "makkah")).join(" or ")}. Madinah: ${p.madinah.map((h) => hotel(h, "madina")).join(" or ")}.`;
    const prices = [row("15 days", p.days15), row("21 days", p.days21)].filter(Boolean);
    return `${i + 1}. ${hotels} ${prices.length ? prices.join(". ") : "Price on request"}.`;
  });
  return [
    `## ${list.title.en}`,
    `${list.ticket.en}. Prices dated ${list.updated}.`,
    list.note?.en,
    ...lines,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildFacts(
  content: Pick<SiteContent, "packages" | "departures">,
  now: Date = new Date(),
): string {
  const lists = currentPriceLists(now);
  return [
    "# The agency",
    `${business.name} (${business.nameUr}), government licence ${business.licence}.`,
    `Office: ${business.office.en}. Urdu: ${business.office.ur}. Map: ${business.directions}`,
    `Phone: ${business.phone}. WhatsApp: ${business.whatsapp.join(" or ")}. Website: ${business.siteUrl}`,
    "",
    "# Price lists (PKR per person, by room type)",
    lists.length
      ? lists.map(priceListText).join("\n\n")
      : "No price list is current. Do not quote any price.",
    "",
    "# What packages include",
    ...content.packages.map(
      (p) =>
        `- ${p.name.en}, ${p.duration.en}: ${p.features
          .map((f) => f.en)
          .filter(Boolean)
          .join("; ")}`,
    ),
    "",
    "# Groups",
    ...content.departures.map((d) =>
      [
        `- ${d.name.en}: ${d.exactDate ?? d.approxMonth.en}, from ${d.departureCity.en}, ${d.status}`,
        d.seatsLeft ? `${d.seatsLeft} seats left` : null,
        d.note?.en,
      ]
        .filter(Boolean)
        .join(". "),
    ),
    "",
    "# Common questions",
    ...en.home.faqs.filter((f) => f.kind !== "cost").map((f) => `Q: ${f.q}\nA: ${f.a}`),
  ].join("\n");
}
