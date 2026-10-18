import { describe, expect, it } from "vitest";
import { categoryLabel, coverOf, distanceLabel, hotelImagePath, hotelsIn, normaliseHotel, parseDistance, type SiteHotel } from "./hotels";

const base = (over: Partial<SiteHotel>): SiteHotel => ({
  id: "h", name: "X", city: "makkah", category: "none", distance_m: null, shuttle: false, images: [], cover: null,
  sort_order: 0, created_at: "", updated_at: "", ...over,
});

describe("hotels", () => {
  it("formats the distance exactly as entered", () => {
    expect(distanceLabel(1100)).toBe("1,100 m from Haram");
    expect(distanceLabel(950)).toBe("950 m from Haram");
    expect(distanceLabel(null)).toBeNull();
    expect(distanceLabel(0)).toBeNull();
    expect(distanceLabel(150, "{m} میٹر")).toBe("150 میٹر");
  });

  it("shows a category only when one is set", () => {
    expect(categoryLabel("none")).toBeNull();
    expect(categoryLabel("3_star")).toBe("3 Star");
    expect(categoryLabel("economy_plus")).toBe("Economy Plus");
  });

  it("checks the distance typed in the form", () => {
    expect(parseDistance("")).toEqual({ ok: true, value: null });
    expect(parseDistance(" 1,100 ")).toEqual({ ok: true, value: 1100 });
    expect(parseDistance("0")).toEqual({ ok: false, error: "positive" });
    expect(parseDistance("-5")).toEqual({ ok: false, error: "positive" });
    expect(parseDistance("12.5")).toEqual({ ok: false, error: "whole" });
    expect(parseDistance("abc")).toEqual({ ok: false, error: "number" });
    expect(parseDistance("90000")).toEqual({ ok: false, error: "tooFar" });
  });

  it("cleans database rows and never invents values", () => {
    const h = normaliseHotel({ id: "1", name: " RUA TAIBA ", city: "madina", category: "weird", distance_m: 200, shuttle: "yes", images: [{ path: "a", url: "u", source: "s" }, { bad: 1 }], cover: "a" });
    expect(h).toMatchObject({ name: "RUA TAIBA", city: "madina", category: "none", distance_m: 200, shuttle: false });
    expect(h.images).toEqual([{ path: "a", url: "u", source: "s" }]);
    expect(normaliseHotel({ id: "2", name: "A", city: "makkah", distance_m: null }).distance_m).toBeNull();
  });

  it("uses the chosen cover, otherwise the placeholder", () => {
    const imgs = [{ path: "p1", url: "u1" }, { path: "p2", url: "u2" }];
    expect(coverOf({ images: imgs, cover: "p2" })?.url).toBe("u2");
    expect(coverOf({ images: imgs, cover: null })).toBeNull();
    expect(coverOf({ images: imgs, cover: "gone" })).toBeNull();
  });

  it("splits by city in the saved order", () => {
    const list = [base({ id: "b", name: "B", sort_order: 2 }), base({ id: "m", name: "M", city: "madina" }), base({ id: "a", name: "A", sort_order: 1 })];
    expect(hotelsIn(list, "makkah").map((h) => h.id)).toEqual(["a", "b"]);
    expect(hotelsIn(list, "madina").map((h) => h.id)).toEqual(["m"]);
  });

  it("makes safe storage paths", () => {
    expect(hotelImagePath("abc", "My Hotel (1).JPG", 5)).toBe("hotels/abc/5-my-hotel-1-.jpg");
  });
});
