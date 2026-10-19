import { describe, expect, it } from "vitest";
import {
  initialHotelDraft,
  isHotelDraftDirty,
  newPhotoCount,
  type HotelDraft,
} from "./hotel-draft";
import type { SiteHotel } from "./hotels";

let n = 0;
const key = () => `k${++n}`;
const id = () => "new-id";

const kiswa: SiteHotel = {
  id: "h9",
  name: "KISWA TOWER",
  city: "makkah",
  category: "4_star",
  distance_m: 1000,
  shuttle: true,
  images: [
    { path: "hotels/h9/a.jpg", url: "https://x/a.jpg" },
    { path: "hotels/h9/b.jpg", url: "https://x/b.jpg" },
  ],
  cover: "hotels/h9/a.jpg",
  sort_order: 9,
  created_at: "",
  updated_at: "",
};
const blob = new Blob(["x"], { type: "image/jpeg" });

describe("hotel form draft (I19: unsaved hotel edits)", () => {
  it("a form that was just opened has nothing unsaved", () => {
    expect(isHotelDraftDirty(initialHotelDraft(null, id, key))).toBe(false);
    expect(isHotelDraftDirty(initialHotelDraft(kiswa, id, key))).toBe(false);
  });

  it("opens with the saved values, the saved id and the saved cover", () => {
    const d = initialHotelDraft(kiswa, id, key);
    expect(d).toMatchObject({
      id: "h9",
      name: "KISWA TOWER",
      city: "makkah",
      category: "4_star",
      distance: "1000",
      shuttle: true,
    });
    expect(d.photos.find((p) => p.key === d.coverKey)).toMatchObject({
      kind: "stored",
      img: { path: "hotels/h9/a.jpg" },
    });
    expect(initialHotelDraft(null, id, key).id).toBe("new-id");
  });

  it.each<[string, (d: HotelDraft) => HotelDraft]>([
    ["name", (d) => ({ ...d, name: "KISWA TOWERS" })],
    ["city", (d) => ({ ...d, city: "madina" })],
    ["category", (d) => ({ ...d, category: "5_star" })],
    ["distance", (d) => ({ ...d, distance: "950" })],
    ["distance cleared", (d) => ({ ...d, distance: "" })],
    ["shuttle", (d) => ({ ...d, shuttle: false })],
    ["photo removed", (d) => ({ ...d, photos: d.photos.slice(0, 1) })],
    ["photos reordered", (d) => ({ ...d, photos: [...d.photos].reverse() })],
    ["cover changed", (d) => ({ ...d, coverKey: d.photos[1]!.key })],
    [
      "new photo picked",
      (d) => ({
        ...d,
        photos: [...d.photos, { key: "z", kind: "new", blob, type: "image/jpeg", name: "c.jpg" }],
      }),
    ],
  ])("an edit to the %s counts as unsaved", (_label, change) => {
    expect(isHotelDraftDirty(change(initialHotelDraft(kiswa, id, key)))).toBe(true);
  });

  it("typing a change and then typing the saved value back is not unsaved", () => {
    const d = initialHotelDraft(kiswa, id, key);
    expect(isHotelDraftDirty({ ...d, name: "KISWA" })).toBe(true);
    expect(isHotelDraftDirty({ ...d, name: "KISWA TOWER" })).toBe(false);
  });

  it("anything typed into a new hotel counts as unsaved", () => {
    const d = initialHotelDraft(null, id, key);
    expect(isHotelDraftDirty({ ...d, name: "A" })).toBe(true);
    expect(isHotelDraftDirty({ ...d, city: "madina" })).toBe(true);
    expect(
      isHotelDraftDirty({
        ...d,
        photos: [{ key: "z", kind: "new", blob, type: "image/png", name: "a.png" }],
      }),
    ).toBe(true);
  });

  it("counts the photos that are not uploaded yet", () => {
    const d = initialHotelDraft(kiswa, id, key);
    expect(newPhotoCount(d)).toBe(0);
    expect(
      newPhotoCount({
        ...d,
        photos: [...d.photos, { key: "z", kind: "new", blob, type: "image/png", name: "a.png" }],
      }),
    ).toBe(1);
  });

  it("a hotel saved with photos but no cover is not unsaved just because it is opened", () => {
    const noCover = { ...kiswa, cover: null };
    expect(isHotelDraftDirty(initialHotelDraft(noCover, id, key))).toBe(false);
  });
});
