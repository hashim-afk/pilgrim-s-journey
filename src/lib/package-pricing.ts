/**
 * Package price per person:
 *   [ (Makkah rate × nights) + (Madinah rate × nights) + visa ] × riyal rate + ticket (+ optional extra)
 * Hotel and visa amounts are in Saudi riyals (SAR); riyal rate is PKR per SAR; ticket and extra are in PKR.
 * A hotel rate can be "per room" (divided by the number of people sharing the room) or "per person".
 */

export const ROOM_TYPES = ["sharing", "quint", "quad", "triple", "double"] as const;
export type RoomType = (typeof ROOM_TYPES)[number];
/** People per room for each room type. "Sharing" is treated as 5 per room unless the rate is per person. */
export const ROOM_OCCUPANCY: Record<RoomType, number> = { sharing: 5, quint: 5, quad: 4, triple: 3, double: 2 };
export type RateBasis = "room" | "person";

export type HotelStay = {
  hotel_id: string | null;
  hotel_name: string;
  room_type: RoomType;
  rate_sar: number; // per night
  basis: RateBasis;
  nights: number;
};

export type PackageInputs = {
  makkah: HotelStay;
  madinah: HotelStay;
  visa_sar: number;
  riyal_rate: number; // PKR per 1 SAR
  ticket_pkr: number; // per person
  ticket_id: string | null;
  extra_pkr: number; // optional, per person (e.g. transport, ziyarat or margin)
};

export type PackageBreakdown = {
  makkahPerNightSar: number;
  makkahSar: number;
  madinahPerNightSar: number;
  madinahSar: number;
  visaSar: number;
  subtotalSar: number;
  subtotalPkr: number;
  ticketPkr: number;
  extraPkr: number;
  perPersonPkr: number;
  totalPkr: number;
  totalNights: number;
};

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : Math.max(0, Number(v) || 0));

/** Hotel cost per person per night in SAR. */
export function perPersonNight(stay: HotelStay): number {
  const rate = n(stay.rate_sar);
  return stay.basis === "room" ? rate / ROOM_OCCUPANCY[stay.room_type] : rate;
}

export function calculatePackage(inp: PackageInputs, travellers = 1): PackageBreakdown {
  const makkahPerNightSar = perPersonNight(inp.makkah);
  const madinahPerNightSar = perPersonNight(inp.madinah);
  const makkahSar = makkahPerNightSar * n(inp.makkah.nights);
  const madinahSar = madinahPerNightSar * n(inp.madinah.nights);
  const visaSar = n(inp.visa_sar);
  const subtotalSar = makkahSar + madinahSar + visaSar;
  const subtotalPkr = subtotalSar * n(inp.riyal_rate);
  const ticketPkr = n(inp.ticket_pkr);
  const extraPkr = n(inp.extra_pkr);
  const perPersonPkr = Math.round(subtotalPkr + ticketPkr + extraPkr);
  return {
    makkahPerNightSar, makkahSar, madinahPerNightSar, madinahSar, visaSar, subtotalSar, subtotalPkr,
    ticketPkr, extraPkr, perPersonPkr, totalPkr: perPersonPkr * Math.max(1, Math.floor(n(travellers)) || 1),
    totalNights: n(inp.makkah.nights) + n(inp.madinah.nights),
  };
}

export const emptyStay = (): HotelStay => ({ hotel_id: null, hotel_name: "", room_type: "quad", rate_sar: 0, basis: "room", nights: 0 });
export const emptyPackage = (): PackageInputs => ({
  makkah: { ...emptyStay(), nights: 10 }, madinah: { ...emptyStay(), nights: 5 },
  visa_sar: 0, riyal_rate: 0, ticket_pkr: 0, ticket_id: null, extra_pkr: 0,
});

/** Read saved inputs defensively (older or partial records). */
export function normalisePackageInputs(v: unknown): PackageInputs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const stay = (s: unknown, fallbackNights: number): HotelStay => {
    const x = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    const rt = String(x["room_type"] ?? "quad") as RoomType;
    return {
      hotel_id: typeof x["hotel_id"] === "string" ? x["hotel_id"] : null,
      hotel_name: String(x["hotel_name"] ?? ""),
      room_type: (ROOM_TYPES as readonly string[]).includes(rt) ? rt : "quad",
      rate_sar: n(x["rate_sar"]),
      basis: x["basis"] === "person" ? "person" : "room",
      nights: x["nights"] === undefined ? fallbackNights : n(x["nights"]),
    };
  };
  return {
    makkah: stay(o["makkah"], 10), madinah: stay(o["madinah"], 5),
    visa_sar: n(o["visa_sar"]), riyal_rate: n(o["riyal_rate"]), ticket_pkr: n(o["ticket_pkr"]),
    ticket_id: typeof o["ticket_id"] === "string" ? o["ticket_id"] : null, extra_pkr: n(o["extra_pkr"]),
  };
}
