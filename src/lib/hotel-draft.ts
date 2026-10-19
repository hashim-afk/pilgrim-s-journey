/**
 * The Admin → Hotels add / edit form as plain data, so an unfinished edit can be kept while the user looks at another
 * section of the admin and shown again when they come back (the same way the website editors keep their drafts).
 * Kept in the dashboard's DraftStore under HOTEL_DRAFT_KEY only while it differs from the saved hotel.
 */
import type { HotelCategory, HotelCity, HotelImage, SiteHotel } from "./hotels";

export const HOTEL_DRAFT_KEY = "hotels";

/** A photo in the form: already stored, or picked now and uploaded only when the hotel is saved. */
export type DraftPhoto =
  | { key: string; kind: "stored"; img: HotelImage }
  | { key: string; kind: "new"; blob: Blob; type: string; name: string };

export type HotelDraft = {
  /** The saved hotel being edited; null while adding a new one. */
  hotel: SiteHotel | null;
  /** Record id (a new hotel gets its id up front, so its photos can be stored under it). */
  id: string;
  name: string;
  city: HotelCity | "";
  category: HotelCategory;
  /** Distance as typed (checked on save). */
  distance: string;
  shuttle: boolean;
  photos: DraftPhoto[];
  coverKey: string | null;
};

/** The form as it opens: a saved hotel's values, or an empty new hotel. */
export function initialHotelDraft(
  hotel: SiteHotel | null,
  newId: () => string,
  nextKey: () => string,
): HotelDraft {
  const photos: DraftPhoto[] = (hotel?.images ?? []).map((img) => ({
    key: nextKey(),
    kind: "stored",
    img,
  }));
  return {
    hotel,
    id: hotel?.id ?? newId(),
    name: hotel?.name ?? "",
    city: hotel?.city ?? "",
    category: hotel?.category ?? "none",
    distance:
      hotel?.distance_m !== null && hotel?.distance_m !== undefined ? String(hotel.distance_m) : "",
    shuttle: hotel?.shuttle ?? false,
    photos,
    coverKey: photos.find((p) => p.kind === "stored" && p.img.path === hotel?.cover)?.key ?? null,
  };
}

/** Number of photos picked in this form that are not uploaded yet. */
export const newPhotoCount = (d: HotelDraft) => d.photos.filter((p) => p.kind === "new").length;

/** True when the form differs from the saved hotel (or, for a new hotel, from an empty form). */
export function isHotelDraftDirty(d: HotelDraft): boolean {
  const h = d.hotel;
  if (d.name !== (h?.name ?? "")) return true;
  if (d.city !== (h?.city ?? "")) return true;
  if (d.category !== (h?.category ?? "none")) return true;
  if (
    d.distance !==
    (h?.distance_m !== null && h?.distance_m !== undefined ? String(h.distance_m) : "")
  )
    return true;
  if (d.shuttle !== (h?.shuttle ?? false)) return true;
  if (newPhotoCount(d) > 0) return true;
  const saved = (h?.images ?? []).map((i) => i.path);
  const now = d.photos.map((p) => (p.kind === "stored" ? p.img.path : ""));
  if (saved.length !== now.length || saved.some((p, i) => p !== now[i])) return true;
  const cover = d.photos.find((p) => p.key === d.coverKey);
  const coverPath = cover && cover.kind === "stored" ? cover.img.path : null;
  const savedCover = h?.cover && saved.includes(h.cover) ? h.cover : null;
  return coverPath !== savedCover;
}
