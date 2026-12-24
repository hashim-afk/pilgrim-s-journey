import { describe, expect, it } from "vitest";
import { closestHotels, listsWithHotel } from "./related";

const dec = new Date("2026-12-24T06:00:00Z");
const later = new Date("2027-06-01T06:00:00Z");

describe("closestHotels", () => {
  it("lists the nearest hotels first, each once", () => {
    expect(closestHotels("makkah", 3, dec).map((h) => h.metres)).toEqual([350, 400, 650]);
    expect(closestHotels("madina", 3, dec).map((h) => h.name)).toEqual([
      "Novotel",
      "Rua Taiba",
      "Zawar International",
    ]);
  });
  it("is empty once every list has expired", () =>
    expect(closestHotels("makkah", 3, later)).toEqual([]));
});

describe("listsWithHotel", () => {
  it("finds the lists and the lowest 15-day price", () => {
    expect(listsWithHotel("rua-taiba", "madina", dec).map((r) => [r.list.id, r.from])).toEqual([
      ["winter", 295000],
      ["ramadan", 332000],
      ["after-eid", 96000],
    ]);
  });
  it("gives no price when the list has none", () => {
    expect(listsWithHotel("voco-makkah", "makkah", dec).map((r) => [r.list.id, r.from])).toEqual([
      ["ramadan", null],
    ]);
  });
  it("leaves out hotels in no current list", () => {
    expect(listsWithHotel("karam-golden", "madina", dec)).toEqual([]);
    expect(listsWithHotel("rua-taiba", "madina", later)).toEqual([]);
  });
});
