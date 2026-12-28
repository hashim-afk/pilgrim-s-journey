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
  youtube: "https://www.youtube.com/@karwan-e-hasnat",
  /** Shown with their logos on the home page. The logo for each `id` is in src/components/airline-logos.tsx. */
  airlines: [
    { id: "saudia", name: "Saudia" },
    { id: "pia", name: "PIA" },
    { id: "airblue", name: "airblue" },
  ] as const,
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
    name: { en: "Standard Umrah", ur: "15 دن کا عمرہ" },
    duration: { en: "15 days", ur: "15 دن" },
    price: { en: "Price on enquiry", ur: "قیمت کے لیے رابطہ کریں" },
    features: [
      { en: "Umrah visa", ur: "عمرے کا ویزا" },
      { en: "Return flights (not in after-Eid packages)", ur: "آنے جانے کا ٹکٹ (عید کے بعد والے پیکجز میں نہیں)" },
      { en: "Shared hotel rooms in Makkah and Madinah", ur: "مکہ اور مدینہ کے ہوٹل میں شیئرنگ کمرہ" },
      { en: "Group transport and ziyarat", ur: "گروپ کے ساتھ گاڑی اور زیارتیں" },
    ],
  },
  {
    id: "extended",
    name: { en: "Extended Umrah", ur: "21 دن کا عمرہ" },
    duration: { en: "21 days", ur: "21 دن" },
    price: { en: "Price on enquiry", ur: "قیمت کے لیے رابطہ کریں" },
    badge: { en: "Most requested", ur: "سب سے زیادہ اسی کا پوچھا جاتا ہے" },
    featured: true,
    features: [
      { en: "Umrah visa", ur: "عمرے کا ویزا" },
      { en: "Return flights (not in after-Eid packages)", ur: "آنے جانے کا ٹکٹ (عید کے بعد والے پیکجز میں نہیں)" },
      { en: "Choice of hotels, from 350 m to 1,200 m from the Haram", ur: "ہوٹل آپ چنیں، حرم سے 350 میٹر سے 1,200 میٹر تک" },
      { en: "Longer stay in Madinah", ur: "مدینہ منورہ میں زیادہ دن" },
      { en: "Group transport and ziyarat", ur: "گروپ کے ساتھ گاڑی اور زیارتیں" },
    ],
  },
  {
    id: "family",
    name: { en: "Family or private group", ur: "فیملی یا اپنا گروپ" },
    duration: { en: "Flexible dates", ur: "تاریخ آپ کی مرضی کی" },
    price: { en: "Price on enquiry", ur: "قیمت کے لیے رابطہ کریں" },
    features: [
      { en: "Dates that suit your family", ur: "جب گھر والوں کو آسانی ہو، تب جائیں" },
      { en: "Hotel category of your choice", ur: "ہوٹل کا درجہ آپ چنیں" },
      { en: "Private transport option", ur: "چاہیں تو اپنی الگ گاڑی" },
      { en: "Help for elderly travellers", ur: "بزرگوں کے لیے مدد" },
    ],
  },
];

export function packageWhatsApp(nameEn: string) {
  return whatsappLink(`Assalam-o-Alaikum, I would like a current quote for the ${nameEn} package.`);
}

/* ------------------------------------------------------------------ */
/* Price lists (Packages page) — copied from the agency's own posters. */
/* HOW TO UPDATE: change the numbers, `updated` and `showUntil`.       */
/*  - Prices are PKR per person. null = not offered in that room type. */
/*  - A package without `days15`/`days21` shows "Price on request".    */
/*  - Write hotel names as on the poster. src/lib/hotel-details.ts     */
/*    (`match`) turns them into the website name and the hotel page.  */
/*  - After `showUntil` a list hides itself, so old prices never show. */
/* ------------------------------------------------------------------ */
export type RoomPrices = [sharing: number | null, quad: number, triple: number, double: number];
export type PriceHotel = { name: string; metres?: number; stars?: number; shuttle?: boolean; central?: boolean };
export type PricePackage = { makkah: PriceHotel[]; madinah: PriceHotel[]; days15?: RoomPrices; days21?: RoomPrices };
export type PriceList = {
  id: "winter" | "ramadan" | "after-eid";
  title: Localized;
  /** Short name used in links and the cost answer. */
  short: Localized;
  ticket: Localized;
  ticketIncluded: boolean;
  note?: Localized;
  /** Date printed on the poster, YYYY-MM-DD. */
  updated: string;
  /** Last day the list is shown, YYYY-MM-DD (Pakistan time). */
  showUntil: string;
  packages: PricePackage[];
};

const qilaAjyad: PriceHotel = { name: "Qila Ajyad", metres: 1100 };
const jadaKhalil: PriceHotel = { name: "Jada Khalil", metres: 1200 };
const hibaHijra: PriceHotel = { name: "Hiba Hijra 5", metres: 800 };
const loloTouheed: PriceHotel = { name: "Lolo Touheed", metres: 950 };
const jafria: PriceHotel = { name: "Jafria (Masar Al-Aez)", metres: 700 };
const jawraBait: PriceHotel = { name: "Jawra Bait (Arafat Zehbi)", metres: 650 };
const bloraTulDurra: PriceHotel = { name: "Blora Tul Durra", metres: 400 };
const emarAndulusia: PriceHotel = { name: "Emar Andulusia", metres: 350, stars: 3 };
const najoomAlFiddi: PriceHotel = { name: "Najoom Al Fiddi", shuttle: true };
const kinanMadina: PriceHotel = { name: "Kinan Madina", metres: 900 };
const darAjyal: PriceHotel = { name: "Dar Ajyal 1", metres: 800 };
/** 600 m on one poster and 650 m on two; 600 as saved under Admin → Hotels. */
const dyarHijaz: PriceHotel = { name: "Dyar Hijaz", metres: 600 };
const ansarPlus: PriceHotel = { name: "Ansar Plus", metres: 550 };
const ruaKhair: PriceHotel = { name: "Rua Khair", metres: 400 };
const widyar: PriceHotel = { name: "Widyar", metres: 400 };
const ruaTaiba: PriceHotel = { name: "Rua Taiba", metres: 200, central: true };
const novotel: PriceHotel = { name: "Novotel", metres: 150, stars: 4 };

export const priceLists: PriceList[] = [
  {
    id: "winter",
    title: { en: "December 2026 and January 2027", ur: "دسمبر 2026 اور جنوری 2027" },
    short: { en: "December–January", ur: "دسمبر، جنوری" },
    ticket: { en: "Direct flight ticket included", ur: "ڈائریکٹ فلائٹ کا ٹکٹ شامل ہے" },
    ticketIncluded: true,
    updated: "2026-12-15",
    showUntil: "2027-01-31",
    packages: [
      { makkah: [qilaAjyad], madinah: [najoomAlFiddi], days21: [257000, 265000, 281000, 311000], days15: [245000, 251000, 262000, 282000] },
      { makkah: [jadaKhalil], madinah: [kinanMadina], days21: [261000, 271000, 287000, 319000], days15: [248000, 254000, 265000, 289000] },
      { makkah: [hibaHijra], madinah: [darAjyal], days21: [273000, 283000, 304000, 347000], days15: [257000, 264000, 279000, 308000] },
      { makkah: [loloTouheed], madinah: [dyarHijaz], days21: [277000, 283000, 312000, 358000], days15: [261000, 268000, 285000, 317000] },
      { makkah: [jafria], madinah: [ansarPlus], days21: [283000, 294000, 319000, 369000], days15: [264000, 272000, 289000, 324000] },
      { makkah: [jawraBait], madinah: [ruaKhair, widyar], days21: [304000, 314000, 345000, 408000], days15: [278000, 285000, 307000, 349000] },
      { makkah: [jawraBait], madinah: [ruaTaiba], days21: [331000, 351000, 395000, 482000], days15: [295000, 308000, 337000, 397000] },
      { makkah: [bloraTulDurra], madinah: [ruaTaiba], days21: [368000, 384000, 439000, 548000], days15: [322000, 332000, 371000, 445000] },
      { makkah: [emarAndulusia], madinah: [novotel], days21: [null, 431000, 484000, 611000], days15: [null, 367000, 403000, 491000] },
    ],
  },
  {
    id: "ramadan",
    title: { en: "Ramadan 2027, first and second ashra", ur: "رمضان 2027، پہلا اور دوسرا عشرہ" },
    short: { en: "Ramadan 2027", ur: "رمضان 2027" },
    ticket: { en: "Saudia flight ticket included", ur: "سعودیہ ایئرلائن کا ٹکٹ شامل ہے" },
    ticketIncluded: true,
    note: { en: "Prices for the last ten nights are not on this list. Ask us on WhatsApp.", ur: "آخری عشرے کی قیمتیں اس فہرست میں نہیں ہیں، وہ واٹس ایپ پر پوچھ لیں۔" },
    updated: "2026-12-15",
    showUntil: "2027-02-27",
    packages: [
      { makkah: [{ name: "Ajwa Ziafa", shuttle: true }], madinah: [najoomAlFiddi], days21: [276000, 289000, 309000, 349000], days15: [262000, 271000, 284000, 312000] },
      { makkah: [{ ...qilaAjyad, shuttle: true }], madinah: [darAjyal], days21: [291000, 303000, 327000, 376000], days15: [272000, 280000, 297000, 331000] },
      { makkah: [loloTouheed], madinah: [dyarHijaz], days21: [324000, 343000, 379000, 454000], days15: [297000, 310000, 337000, 389000] },
      { makkah: [jafria], madinah: [ansarPlus], days21: [327000, 343000, 381000, 457000], days15: [298000, 310000, 336000, 390000] },
      { makkah: [{ ...jawraBait, name: "Jawra Bait" }], madinah: [ruaKhair, widyar], days21: [340000, 357000, 400000, 486000], days15: [307000, 319000, 349000, 409000] },
      { makkah: [bloraTulDurra], madinah: [ruaTaiba], days21: [377000, 390000, 443000, 551000], days15: [332000, 341000, 379000, 454000] },
      { makkah: [emarAndulusia], madinah: [ruaTaiba], days21: [null, 424000, 481000, 608000], days15: [null, 367000, 408000, 497000] },
      { makkah: [{ name: "Voco", stars: 5, shuttle: true }], madinah: [{ name: "Novotel", stars: 4 }, { name: "Zawar International", stars: 3, metres: 200 }] },
    ],
  },
  {
    id: "after-eid",
    title: { en: "March 2027, after Eid", ur: "مارچ 2027، عید کے بعد" },
    short: { en: "After Eid, March 2027", ur: "عید کے بعد، مارچ 2027" },
    ticket: { en: "Flight ticket not included", ur: "ہوائی ٹکٹ شامل نہیں" },
    ticketIncluded: false,
    // Season dates: Saudi Ministry of Hajj and Umrah calendar for 1448 AH (haj.gov.sa, 17 May 2026).
    note: { en: "Saudi Arabia issues the last Umrah visas of the season on 9 March 2027. Pilgrims must arrive by 23 March and leave by 7 April. Send your documents well before Eid.", ur: "اس سیزن کے آخری عمرہ ویزے 9 مارچ 2027 کو لگیں گے۔ 23 مارچ تک سعودی عرب پہنچنا اور 7 اپریل تک وہاں سے نکلنا ضروری ہے۔ کاغذات عید سے کافی پہلے دے دیں۔" },
    updated: "2026-12-22",
    showUntil: "2027-03-08",
    packages: [
      { makkah: [qilaAjyad], madinah: [najoomAlFiddi], days21: [69000, 74000, 84000, 104000], days15: [61000, 65000, 72000, 86000] },
      { makkah: [jadaKhalil], madinah: [kinanMadina], days21: [76000, 81000, 93000, 117000], days15: [66000, 69000, 78000, 94000] },
      { makkah: [hibaHijra], madinah: [darAjyal], days21: [92000, 102000, 121000, 159000], days15: [78000, 84000, 98000, 125000] },
      { makkah: [loloTouheed], madinah: [dyarHijaz], days21: [93000, 103000, 123000, 163000], days15: [78000, 85000, 99000, 127000] },
      { makkah: [jafria], madinah: [ansarPlus], days21: [101000, 111000, 133000, 177000], days15: [84000, 91000, 106000, 138000] },
      { makkah: [jawraBait], madinah: [ruaKhair, widyar], days21: [111000, 123000, 149000, 202000], days15: [91000, 99000, 117000, 154000] },
      { makkah: [jawraBait], madinah: [ruaTaiba], days21: [119000, 132000, 161000, 220000], days15: [96000, 105000, 125000, 165000] },
      { makkah: [bloraTulDurra], madinah: [ruaTaiba], days21: [143000, 152000, 189000, 261000], days15: [114000, 119000, 145000, 196000] },
      { makkah: [emarAndulusia], madinah: [novotel] },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Umrah season dates, set by the Saudi Ministry of Hajj and Umrah      */
/* (announcement for 1448 AH). Used by the visa guide. For a new season */
/* change these and the guide's text in src/i18n/en.ts and ur.ts.       */
/* ------------------------------------------------------------------ */
export const umrahSeason = { lastVisa: "2027-03-09", lastEntry: "2027-03-23", lastExit: "2027-04-07" };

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
    note: { en: "Popular with families during school holidays.", ur: "بچوں کی چھٹیاں ہوتی ہیں، اس لیے خاندان زیادہ تر انہی دنوں جاتے ہیں۔" },
  },
  {
    name: { en: "Ramadan group (first and second ashra)", ur: "رمضان گروپ (پہلا اور دوسرا عشرہ)" },
    season: { en: "Ramadan", ur: "رمضان المبارک" },
    approxMonth: { en: "February 2027", ur: "فروری 2027" },
    durations: [15, 21],
    departureCity: fromIslamabadOrLahore,
    status: "Booking open",
    note: { en: "Saudia flight ticket included.", ur: "سعودیہ ایئرلائن کا ٹکٹ شامل ہے۔" },
  },
  {
    name: { en: "Ramadan group (last ten nights)", ur: "رمضان گروپ (آخری عشرہ)" },
    season: { en: "Ramadan", ur: "رمضان المبارک" },
    approxMonth: { en: "February – March 2027", ur: "فروری – مارچ 2027" },
    durations: [15, 21],
    departureCity: fromIslamabadOrLahore,
    status: "Dates to be announced",
    note: { en: "The last ten nights fill first, so please register interest early.", ur: "نشستیں سب سے پہلے اسی گروپ کی بھرتی ہیں، جلد رابطہ کریں۔" },
  },
  {
    name: { en: "Shawwal group", ur: "شوال گروپ" },
    season: { en: "Shawwal", ur: "شوال" },
    approxMonth: { en: "March 2027", ur: "مارچ 2027" },
    durations: [15, 21],
    departureCity: fromIslamabadOrLahore,
    status: "Booking open",
    note: { en: "After Eid ul-Fitr. Flight ticket not included. Visas must be issued by 9 March 2027, and you must arrive by 23 March.", ur: "عید الفطر کے بعد۔ ہوائی ٹکٹ شامل نہیں۔ ویزا 9 مارچ 2027 تک لگ جائے اور آپ 23 مارچ تک پہنچ جائیں، یہ ضروری ہے۔" },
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
