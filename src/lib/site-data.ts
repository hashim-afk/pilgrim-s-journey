/**
 * SINGLE SOURCE OF TRUTH for all business details shown on the website.
 * Edit values here and every page updates automatically.
 *
 * Text that visitors read in both languages uses `{ en: "...", ur: "..." }`.
 * RULE: never add invented facts (prices, dates, seat counts, account numbers).
 * Leave a value empty / null and the site shows a friendly "ask us" fallback.
 */

export type Localized = { en: string; ur: string };

export const business = {
  name: "Karwan-e-Hasnat Travel & TOURS",
  nameUr: "کاروانِ حسنات ٹریول اینڈ ٹورز",
  licence: "LHR/7826",
  chiefExecutive: { en: "Safdar Abbasi", ur: "صفدر عباسی" } as Localized,
  whatsapp: ["0315-4488600", "0300-5003232"],
  whatsappUrl: "https://wa.me/923154488600",
  whatsappAltUrl: "https://wa.me/923005003232",
  phone: "051-4853348",
  email: "karwanehasnattravel@gmail.com",
  office: {
    en: "Flat #2, 1st Floor, Al-Mustafa Plaza, Near Midway Centrum, 6th Road, Rawalpindi",
    ur: "فلیٹ نمبر 2، پہلی منزل، المصطفیٰ پلازہ، نزد مڈوے سینٹرم، سکستھ روڈ، راولپنڈی",
  } as Localized,
  directions:
    "https://www.google.com/maps/search/?api=1&query=Al-Mustafa+Plaza+Midway+Centrum+6th+Road+Rawalpindi",
  /** Social pages, linked from the footer and the contact page. Leave one empty to hide its link. */
  facebook: "https://www.facebook.com/karwaneHasnat3232/",
  instagram: "https://www.instagram.com/karwanehasnat/",
  airlines: ["Saudia (Saudi Arabian Airlines)", "PIA", "airblue", "SereneAir"],
  /**
   * Full public website address (no trailing slash). Used for Google canonical links,
   * the sitemap, share previews and business details for search engines.
   * The old karwan-e-hasnat.vercel.app address still opens the site, but search engines are pointed here.
   */
  siteUrl: "https://karwanehasnat.com",
  /** Google Analytics measurement ID (G-…). Leave empty to switch visitor statistics off. See src/lib/analytics.ts. */
  googleAnalyticsId: "G-GR8VHQ4FR0",
  /** Tax number (NTN) printed on invoices. Leave empty to hide it. */
  ntn: "",
};

export function whatsappLink(text: string, url: string = business.whatsappUrl) {
  return `${url}?text=${encodeURIComponent(text)}`;
}

/* ------------------------------------------------------------------ */
/* Packages — add real prices to `price` when ready                    */
/* ------------------------------------------------------------------ */
export type PackageId = "standard" | "extended" | "family";

export const packages: Array<{
  id: PackageId;
  name: Localized;
  duration: Localized;
  price: Localized;
  badge?: Localized;
  featured?: boolean;
  features: Localized[];
}> = [
  {
    id: "standard",
    name: { en: "Standard Umrah", ur: "اسٹینڈرڈ عمرہ" },
    duration: { en: "15 days", ur: "15 دن" },
    price: { en: "Price on enquiry", ur: "قیمت رابطہ کرنے پر" },
    features: [
      { en: "Visa & insurance", ur: "ویزا اور انشورنس" },
      { en: "Return flights", ur: "آنے جانے کی پروازیں" },
      { en: "Shared hotel rooms in Makkah and Madinah", ur: "مکہ اور مدینہ میں شیئرنگ ہوٹل کمرے" },
      { en: "Group transport and ziyarat", ur: "گروپ ٹرانسپورٹ اور زیارات" },
    ],
  },
  {
    id: "extended",
    name: { en: "Extended Umrah", ur: "ایکسٹینڈڈ عمرہ" },
    duration: { en: "21 days", ur: "21 دن" },
    price: { en: "Price on enquiry", ur: "قیمت رابطہ کرنے پر" },
    badge: { en: "Most requested", ur: "سب سے زیادہ پسندیدہ" },
    featured: true,
    features: [
      { en: "Visa & insurance", ur: "ویزا اور انشورنس" },
      { en: "Return flights", ur: "آنے جانے کی پروازیں" },
      { en: "Hotel near the Haram", ur: "حرم کے قریب ہوٹل" },
      { en: "Longer stay in Madinah", ur: "مدینہ منورہ میں زیادہ قیام" },
      { en: "Group transport and ziyarat", ur: "گروپ ٹرانسپورٹ اور زیارات" },
    ],
  },
  {
    id: "family",
    name: { en: "Family or private group", ur: "فیملی یا پرائیویٹ گروپ" },
    duration: { en: "Flexible dates", ur: "حسبِ سہولت تاریخیں" },
    price: { en: "Price on enquiry", ur: "قیمت رابطہ کرنے پر" },
    features: [
      { en: "Dates that suit your family", ur: "آپ کی فیملی کی سہولت کے مطابق تاریخیں" },
      { en: "Hotel category of your choice", ur: "اپنی پسند کے ہوٹل کا انتخاب" },
      { en: "Private transport option", ur: "پرائیویٹ ٹرانسپورٹ کی سہولت" },
      { en: "Help for elderly travellers", ur: "بزرگ مسافروں کے لیے خصوصی معاونت" },
    ],
  },
];

export function packageWhatsApp(nameEn: string) {
  return whatsappLink(`Assalam-o-Alaikum, I would like a current quote for the ${nameEn} package.`);
}

/* ------------------------------------------------------------------ */
/* Upcoming departures                                                 */
/* HOW TO EDIT AN ENTRY:                                               */
/*  - Change `status` to one of the four allowed values below.         */
/*  - When a date is confirmed, add  exactDate: "14 December 2026".    */
/*  - When seats are known, add  seatsLeft: 8  (shown only if filled). */
/*  - Remove an entry once the group has departed.                     */
/*  The first three entries are shown on the Home page.                */
/* ------------------------------------------------------------------ */
export type DepartureStatus = "Booking open" | "Few seats left" | "Full" | "Dates to be announced";

export type Departure = {
  name: Localized;
  season: Localized;
  approxMonth: Localized;
  durations: number[];
  departureCity: Localized;
  status: DepartureStatus;
  exactDate?: string;
  seatsLeft?: number;
  note?: Localized;
};

const fromIslamabadOrLahore: Localized = { en: "Islamabad or Lahore", ur: "اسلام آباد یا لاہور" };

export const departures: Departure[] = [
  {
    name: { en: "Winter holidays group", ur: "سردیوں کی چھٹیوں کا گروپ" },
    season: { en: "Winter holidays", ur: "سردیوں کی چھٹیاں" },
    approxMonth: { en: "December 2026 – January 2027", ur: "دسمبر 2026 – جنوری 2027" },
    durations: [15, 21],
    departureCity: fromIslamabadOrLahore,
    status: "Booking open",
    note: { en: "Popular with families during school holidays.", ur: "اسکول کی چھٹیوں میں فیملیز کا پسندیدہ وقت۔" },
  },
  {
    name: { en: "Ramadan group (last ten nights)", ur: "رمضان گروپ (آخری عشرہ)" },
    season: { en: "Ramadan", ur: "رمضان المبارک" },
    approxMonth: { en: "February – March 2027", ur: "فروری – مارچ 2027" },
    durations: [15, 21],
    departureCity: fromIslamabadOrLahore,
    status: "Dates to be announced",
    note: { en: "The last ten nights fill first, so please register interest early.", ur: "آخری عشرے کی نشستیں سب سے پہلے بھرتی ہیں، اس لیے جلد رابطہ فرمائیں۔" },
  },
  {
    name: { en: "Shawwal group", ur: "شوال گروپ" },
    season: { en: "Shawwal", ur: "شوال" },
    approxMonth: { en: "March 2027", ur: "مارچ 2027" },
    durations: [15, 21],
    departureCity: fromIslamabadOrLahore,
    status: "Dates to be announced",
    note: { en: "Straight after Eid ul-Fitr.", ur: "عید الفطر کے فوراً بعد۔" },
  },
  {
    name: { en: "12 Rabi ul-Awwal in Madinah", ur: "12 ربیع الاول، مدینہ منورہ میں" },
    season: { en: "Rabi ul-Awwal", ur: "ربیع الاول" },
    approxMonth: { en: "August 2027", ur: "اگست 2027" },
    durations: [15, 21],
    departureCity: fromIslamabadOrLahore,
    status: "Dates to be announced",
  },
];

/* ------------------------------------------------------------------ */
/* Cost estimator (Packages page)                                      */
/* Fill in real PKR figures. While any needed value is null, visitors  */
/* see "Send your selection on WhatsApp" instead of a number.          */
/*  - baseRates: price PER PERSON for a double room, "close" hotel,    */
/*    normal season.                                                   */
/*  - multipliers: 1 = same as base, 0.9 = 10% cheaper, 1.3 = 30% more */
/*  - rangeSpread: 0.08 shows a range of ±8% around the estimate.      */
/* ------------------------------------------------------------------ */
export type HotelDistance = "close" | "walking" | "shuttle";
export type RoomSharing = "double" | "triple" | "quad";
export type Season = "normal" | "ramadan" | "winter";

export const estimator: {
  currency: string;
  baseRates: Record<PackageId, number | null>;
  hotelMultiplier: Record<HotelDistance, number | null>;
  roomMultiplier: Record<RoomSharing, number | null>;
  seasonMultiplier: Record<Season, number | null>;
  rangeSpread: number;
} = {
  currency: "PKR",
  baseRates: { standard: null, extended: null, family: null },
  hotelMultiplier: { close: 1, walking: null, shuttle: null },
  roomMultiplier: { double: 1, triple: null, quad: null },
  seasonMultiplier: { normal: 1, ramadan: null, winter: null },
  rangeSpread: 0.08,
};

/* ------------------------------------------------------------------ */
/* Gallery — REAL photos from your own groups only.                    */
/* Put image files in /public/gallery/ and add entries like:           */
/*  { src: "/gallery/ramadan-2026-1.jpg",                              */
/*    caption: { en: "Our group in Madinah", ur: "مدینہ میں ہمارا گروپ" }, */
/*    season: "Ramadan 2026" }                                         */
/* ------------------------------------------------------------------ */
export const gallery: Array<{ src: string; caption: Localized; season: string }> = [];

/* Umrah package advertisements (posters with prices, dates, hotels).   */
/* Uploaded at /admin → Gallery and shown on the Packages page.         */
/* Separate from the group photos above, which are shown on About.      */
export const posters: Array<{ src: string; title: string }> = [];

/* ------------------------------------------------------------------ */
/* Payment details — fill in ONLY verified account details.            */
/* Empty fields are hidden. If all are empty, visitors are asked to    */
/* request details on WhatsApp.                                        */
/* ------------------------------------------------------------------ */
export const payment = {
  bankName: "",
  accountTitle: "",
  accountNumber: "",
  iban: "",
  jazzCash: "",
  easypaisa: "",
  instalmentNote: { en: "", ur: "" } as Localized,
};
