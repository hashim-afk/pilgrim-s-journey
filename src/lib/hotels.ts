/**
 * Hotels page: the hotels shown at /hotels, edited under Admin → Hotels.
 * Stored in the `site_hotels` table (see supabase/migrations/20261018_site_hotels.sql);
 * photos live in the public "gallery" bucket under hotels/<hotel id>/.
 * Nothing here is hard-coded: the page shows whatever is saved.
 */
import { GALLERY_BUCKET, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-config";

export type HotelCity = "makkah" | "madina";
export const HOTEL_CITIES: HotelCity[] = ["makkah", "madina"];

export type HotelCategory = "none" | "economy" | "economy_plus" | "3_star" | "4_star" | "5_star";
export const HOTEL_CATEGORIES: HotelCategory[] = ["none", "economy", "economy_plus", "3_star", "4_star", "5_star"];
/** Category names exactly as the agency writes them ("None" is never shown on the website). */
export const CATEGORY_LABELS: Record<HotelCategory, string> = {
  none: "None", economy: "Economy", economy_plus: "Economy Plus", "3_star": "3 Star", "4_star": "4 Star", "5_star": "5 Star",
};

/** One stored photo. `source` records where it came from (admin only, never shown on the website). */
export type HotelImage = { path: string; url: string; source?: string };

export type SiteHotel = {
  id: string; name: string; city: HotelCity; category: HotelCategory;
  /** Metres from the Haram, as entered; null = not given. */
  distance_m: number | null;
  shuttle: boolean;
  images: HotelImage[];
  /** Path of the photo shown on the card; null = placeholder. */
  cover: string | null;
  sort_order: number; created_at: string; updated_at: string;
};

export const HOTEL_COLUMNS = "id,name,city,category,distance_m,shuttle,images,cover,sort_order,created_at,updated_at";
export const HOTEL_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_HOTEL_IMAGES = 12;
export const MAX_DISTANCE_M = 50000;

/** Turn whatever the database returns into a clean record (unknown values fall back to the safe "nothing shown"). */
export function normaliseHotel(raw: Record<string, unknown>): SiteHotel {
  const city = raw["city"] === "madina" ? "madina" : "makkah";
  const category = HOTEL_CATEGORIES.includes(raw["category"] as HotelCategory) ? (raw["category"] as HotelCategory) : "none";
  const d = Number(raw["distance_m"]);
  const images = Array.isArray(raw["images"])
    ? (raw["images"] as unknown[]).flatMap((x) => {
        if (!x || typeof x !== "object") return [];
        const o = x as Record<string, unknown>;
        const path = typeof o["path"] === "string" ? o["path"] : "";
        const url = typeof o["url"] === "string" ? o["url"] : "";
        if (!path || !url) return [];
        const img: HotelImage = { path, url };
        if (typeof o["source"] === "string" && o["source"]) img.source = o["source"];
        return [img];
      })
    : [];
  return {
    id: String(raw["id"] ?? ""), name: String(raw["name"] ?? "").trim(), city, category,
    distance_m: raw["distance_m"] !== null && raw["distance_m"] !== undefined && Number.isFinite(d) && d > 0 ? Math.round(d) : null,
    shuttle: raw["shuttle"] === true,
    images,
    cover: typeof raw["cover"] === "string" && raw["cover"] ? raw["cover"] : null,
    sort_order: Number(raw["sort_order"]) || 0,
    created_at: String(raw["created_at"] ?? ""), updated_at: String(raw["updated_at"] ?? ""),
  };
}

/** The photo for the card: the chosen cover, else none (placeholder). */
export function coverOf(h: Pick<SiteHotel, "images" | "cover">): HotelImage | null {
  if (!h.cover) return null;
  return h.images.find((i) => i.path === h.cover) ?? null;
}

/** "1,100 m from Haram" (the number exactly as entered, with a thousands comma). Null when no distance is saved. */
export function distanceLabel(m: number | null, template = "{m} m from Haram"): string | null {
  if (m === null || !(m > 0)) return null;
  return template.replace("{m}", Math.round(m).toLocaleString("en-US"));
}

/** Category badge text, or null when the category is "None". */
export const categoryLabel = (c: HotelCategory): string | null => (c === "none" ? null : CATEGORY_LABELS[c]);

/** Hotels for one city in the order the admin set (then by name). */
export function hotelsIn(list: SiteHotel[], city: HotelCity): SiteHotel[] {
  return list.filter((h) => h.city === city).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

/** Check the distance typed in the admin form. "" = no distance. Returns metres, null for blank, or an error key. */
export function parseDistance(input: string): { ok: true; value: number | null } | { ok: false; error: "number" | "positive" | "whole" | "tooFar" } {
  const v = input.replace(/[,\s]/g, "");
  if (!v) return { ok: true, value: null };
  if (!/^-?\d+(\.\d+)?$/.test(v)) return { ok: false, error: "number" };
  const n = Number(v);
  if (!(n > 0)) return { ok: false, error: "positive" };
  if (!Number.isInteger(n)) return { ok: false, error: "whole" };
  if (n > MAX_DISTANCE_M) return { ok: false, error: "tooFar" };
  return { ok: true, value: n };
}

/** Storage path for a hotel photo: hotels/<id>/<time>-<safe name>. */
export function hotelImagePath(hotelId: string, fileName: string, now = Date.now()): string {
  const safe = fileName.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+/, "").slice(-60) || "photo.jpg";
  return `hotels/${hotelId}/${now}-${safe}`;
}

/** The page's opening photo (Al Kiswah Towers Hotel, Makkah), kept in the project's own storage. */
export const HOTELS_HERO_URL = `${SUPABASE_URL}/storage/v1/object/public/${GALLERY_BUCKET}/hotels/page/hero-al-kiswah-towers.jpg`;

/** Read every hotel through the public API, for the website. Never throws. */
export async function fetchHotels(): Promise<{ hotels: SiteHotel[]; failed: boolean }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/site_hotels?select=${HOTEL_COLUMNS}&order=sort_order.asc,name.asc`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { hotels: [], failed: true };
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    return { hotels: rows.map(normaliseHotel).filter((h) => h.id && h.name), failed: false };
  } catch {
    return { hotels: [], failed: true };
  }
}
