import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardPhotos } from "@/components/hotels";
import { builtInHotels, detailOf, hotelAt, hotelDetails, photosOf } from "./hotel-details";
import { normaliseHotel } from "./hotels";
import { hotelSlugs } from "./site-paths";

const hotel = (o: Record<string, unknown>) => normaliseHotel({ id: "1", city: "makkah", category: "none", ...o });

describe("hotel pages", () => {
  const withPage = hotelDetails.filter((d) => d.photos.length > 0);

  it("are all in the list of public addresses, and nothing else is", () => {
    expect(withPage.map((d) => d.slug).sort()).toEqual([...hotelSlugs].sort());
    expect(new Set(hotelDetails.map((d) => d.slug)).size).toBe(hotelDetails.length);
  });

  it("have every photo file, in both sizes, and no leftover files", () => {
    for (const d of withPage) {
      const files = d.photos.flatMap((_, i) => [640, 1280].map((w) => `${String(i + 1).padStart(2, "0")}-${w}.webp`));
      expect(readdirSync(`public/hotel-photos/${d.slug}`).sort(), d.slug).toEqual(files.sort());
      for (const f of files) expect(statSync(`public/hotel-photos/${d.slug}/${f}`).size, `${d.slug}/${f}`).toBeLessThan(400_000);
    }
    expect(readdirSync("public/hotel-photos").sort()).toEqual([...hotelSlugs].sort());
  });

  it("have a description in both languages, short enough for Google", () => {
    for (const d of withPage) {
      expect(d.about, d.slug).toBeDefined();
      for (const lang of ["en", "ur"] as const) expect(d.about![lang].length, `${d.slug} ${lang}`).toBeLessThanOrEqual(175);
    }
  });

  it("never claim something whose photo is missing", () => {
    for (const d of withPage) {
      if (d.seen.includes("prayer")) expect(d.photos, d.slug).toContain("prayer");
      if (d.seen.includes("dining")) expect(d.photos, d.slug).toContain("dining");
    }
  });
});

describe("estimated distances", () => {
  it("match the numbers saved for the new hotels", () => {
    const sql = readFileSync("supabase/migrations/20261223_site_hotels_new.sql", "utf8");
    for (const d of hotelDetails.filter((x) => x.estimate))
      expect(sql, d.slug).toMatch(new RegExp(`'${d.match[0]}',\\s+'${d.city}', 'none',\\s+${d.estimate},`));
  });
});

describe("matching saved hotels", () => {
  it("ignores capitals and punctuation but not the city", () => {
    expect(detailOf(hotel({ name: "jafria (masar al aez)" }))?.slug).toBe("masar-al-aez");
    expect(detailOf(hotel({ name: "NOVOTEL" }))).toBeNull();
    expect(detailOf(hotel({ name: "NOVOTEL", city: "madina" }))?.slug).toBe("novotel-madinah");
  });

  it("opens only hotels that are still saved; the built-in list stands in when the saved one can't be read", () => {
    const qila = hotel({ name: "QILA AJYAD", distance_m: 1100 });
    expect(hotelAt("qila-ajyad", [qila])).toBe(qila);
    expect(hotelAt("qila-ajyad", [])).toBeNull();
    expect(hotelAt("qila-ajyad", builtInHotels())?.distance_m).toBeNull();
    expect(hotelAt("nope", builtInHotels())).toBeNull();
  });
});

describe("photosOf", () => {
  const web = { path: "a", url: "https://x/a.jpg", source: "booking site" };
  const office = { path: "b", url: "https://x/b.jpg" };

  it("puts photos uploaded in the admin first and drops borrowed ones when there are our own", () => {
    const h = hotel({ name: "QILA AJYAD", images: [web, office], cover: "b" });
    const p = photosOf(h, detailOf(h));
    expect(p[0]!.src).toBe(office.url);
    expect(p[1]!.src).toBe("/hotel-photos/qila-ajyad/01-640.webp");
    expect(p.some((x) => x.src === web.url)).toBe(false);
    expect(existsSync(`public${p[1]!.full}`)).toBe(true);
  });

  it("uses the saved photos for any other hotel, and none without a cover", () => {
    expect(photosOf(hotel({ name: "NEW", images: [web], cover: "a" }), null).map((x) => x.src)).toEqual([web.url]);
    expect(photosOf(hotel({ name: "NEW", images: [web], cover: null }), null)).toEqual([]);
  });

  it("never previews a bathroom on a card", () => {
    for (const d of hotelDetails) {
      const h = hotel({ name: d.match[0], city: d.city });
      expect(cardPhotos(photosOf(h, d)).map((x) => x.kind), d.slug).not.toContain("bathroom");
    }
  });
});
