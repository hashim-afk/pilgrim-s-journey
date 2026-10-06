import { describe, expect, it } from "vitest";
import { calculatePackage, emptyPackage, normalisePackageInputs, type PackageInputs } from "./package-pricing";
import { buildQuoteMessage } from "@/components/admin-packages";

const base = (): PackageInputs => ({
  ...emptyPackage(),
  makkah: { hotel_id: null, hotel_name: "Hilton Suites", room_type: "quad", rate_sar: 400, basis: "room", nights: 10 },
  madinah: { hotel_id: null, hotel_name: "Taiba Front", room_type: "quad", rate_sar: 320, basis: "room", nights: 5 },
  visa_sar: 500, riyal_rate: 75, ticket_pkr: 180000, extra_pkr: 0,
});

describe("package formula", () => {
  it("[(Makkah × nights) + (Madinah × nights) + visa] × riyal rate + ticket, per person", () => {
    const b = calculatePackage(base(), 4);
    // quad room: 400/4 = 100 SAR pp/night × 10 = 1000; Madinah 320/4 = 80 × 5 = 400; + visa 500 = 1900 SAR
    expect(b.makkahSar).toBe(1000);
    expect(b.madinahSar).toBe(400);
    expect(b.subtotalSar).toBe(1900);
    expect(b.subtotalPkr).toBe(142500);
    expect(b.perPersonPkr).toBe(322500);
    expect(b.totalPkr).toBe(1290000);
  });

  it("uses the rate as-is when it is per person, and adds the optional extra", () => {
    const i = base();
    i.makkah.basis = "person"; i.makkah.rate_sar = 100;
    i.madinah.basis = "person"; i.madinah.rate_sar = 80;
    i.extra_pkr = 15000;
    expect(calculatePackage(i).perPersonPkr).toBe(322500 + 15000);
  });

  it("divides room rates by room size", () => {
    const i = base();
    i.makkah.room_type = "double"; // 400 / 2 = 200 × 10 = 2000
    expect(calculatePackage(i).makkahSar).toBe(2000);
  });

  it("ignores negative or empty numbers and reads partial saved data", () => {
    const i = normalisePackageInputs({ makkah: { rate_sar: -5, nights: "3" }, riyal_rate: "74.5" });
    expect(i.makkah.rate_sar).toBe(0);
    expect(i.makkah.nights).toBe(3);
    expect(i.madinah.nights).toBe(5);
    expect(i.riyal_rate).toBe(74.5);
    expect(calculatePackage(i).perPersonPkr).toBe(0);
  });

  it("writes a customer quote without showing riyal costs", () => {
    const msg = buildQuoteMessage("en", { title: "15-night Umrah", customer: "Ali", travellers: 4, inp: base(), perPerson: 322500, total: 1290000 });
    expect(msg).toContain("Hilton Suites — 10 nights (4-bed room)");
    expect(msg).toContain("PKR 322,500");
    expect(msg).toContain("Total for 4 people: PKR 1,290,000");
    expect(msg).not.toContain("SAR");
    expect(buildQuoteMessage("ur", { title: "x", customer: "", travellers: 1, inp: base(), perPerson: 1, total: 1 })).toContain("فی کس");
  });
});
