import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { ur } from "@/i18n/ur";
import {
  currentPriceLists,
  faqsWithPrices,
  fromPrice,
  lowest,
  lowestWithTicket,
  pakistanToday,
} from "./price-lists";
import { detailOf } from "./hotel-details";
import { priceLists } from "./site-data";

const day = (d: string) => new Date(`${d}T12:00:00+05:00`);

describe("price lists", () => {
  it("every row is complete and dearer with fewer people in the room and with more days", () => {
    for (const list of priceLists)
      for (const p of list.packages) {
        expect(!!p.days15).toBe(!!p.days21);
        if (!p.days15 || !p.days21) continue;
        for (const row of [p.days15, p.days21]) {
          const nums = row.filter((n): n is number => n !== null);
          expect(nums).toEqual([...nums].sort((a, b) => a - b));
        }
        p.days15.forEach((n, i) => {
          if (n !== null) expect(p.days21![i]).toBeGreaterThan(n);
        });
      }
  });
  it("a package without its own price shows the lowest current price with the ticket", () => {
    const ask = { price: { en: "Price on enquiry" } };
    const now = day("2026-12-23");
    expect(fromPrice({ id: "standard", ...ask }, now)).toBe(245000);
    expect(fromPrice({ id: "extended", ...ask }, now)).toBe(257000);
    expect(fromPrice({ id: "family", ...ask }, now)).toBeNull();
    expect(fromPrice({ id: "standard", price: { en: "PKR 300,000" } }, now)).toBeNull();
    // Only the after-Eid list, without the ticket, is left by then.
    expect(fromPrice({ id: "standard", ...ask }, day("2027-03-01"))).toBeNull();
  });
  it("a list is shown on its last day and hidden the day after", () => {
    expect(currentPriceLists(day("2027-01-31")).map((l) => l.id)).toEqual([
      "winter",
      "ramadan",
      "after-eid",
    ]);
    expect(currentPriceLists(day("2027-02-01")).map((l) => l.id)).toEqual(["ramadan", "after-eid"]);
    expect(currentPriceLists(day("2027-03-09"))).toEqual([]);
  });
  it("every hotel on a price list is one the Hotels page knows, so names and links always match", () => {
    for (const list of priceLists)
      for (const p of list.packages) {
        for (const h of p.makkah)
          expect(detailOf({ name: h.name, city: "makkah" }), h.name).toBeTruthy();
        for (const h of p.madinah)
          expect(detailOf({ name: h.name, city: "madina" }), h.name).toBeTruthy();
      }
  });
  it("uses the date in Pakistan", () => {
    expect(pakistanToday(new Date("2027-01-31T19:30:00Z"))).toBe("2027-02-01");
  });
  it("finds the lowest prices", () => {
    expect(lowest(priceLists[0]!, "days15")).toBe(245000);
    expect(lowestWithTicket(day("2026-12-24"))).toEqual({ d15: 245000, d21: 257000 });
    expect(lowestWithTicket(day("2027-03-01"))).toBeNull();
  });
  it("answers the cost question with prices in both languages, and plainly once lists have ended", () => {
    for (const [t, lang] of [
      [en, "en"],
      [ur, "ur"],
    ] as const) {
      const cost = (now: Date) => faqsWithPrices(t, lang, now).find((f) => f.kind === "cost")!.a;
      expect(cost(day("2026-12-24"))).toContain(lang === "ur" ? "245,000 روپے" : "PKR 245,000");
      expect(cost(day("2026-12-24"))).not.toMatch(/\{\w+\}/);
      expect(cost(day("2027-04-01"))).not.toMatch(/PKR|روپے/);
    }
  });
});
