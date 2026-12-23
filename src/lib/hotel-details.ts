/**
 * What the website adds to the hotels saved under Admin → Hotels: their own page, photos, area and facilities.
 *
 * OWNER: everything here comes from the hotel files shared in December 2026 (photo files and the two map lists).
 *  - `area` and `map` are copied from the map lists; a hotel without them was not on the list.
 *  - `seen` lists only what is visible in that hotel's own photos. Don't add a facility the photos don't show.
 *  - Distance, shuttle and category are NOT here: they come from the admin and stay editable there.
 *
 * A hotel is matched by its saved name and city, so if you rename one in the admin, add the new name to `match`.
 * Photos are public/hotel-photos/<slug>/<number>-<width>.webp, in the order of `photos` (the first is the cover).
 */
import { fetchHotels, type HotelCity, type HotelImage, type SiteHotel } from "./hotels";

type Localized = { en: string; ur: string };
export type PhotoKind = "exterior" | "lobby" | "room" | "dining" | "prayer" | "shop" | "lifts" | "bathroom";
export type Facility = "lounge" | "lifts" | "dining" | "prayer" | "shop" | "kitchen" | "ac" | "tv" | "fridge" | "kettle" | "hairdryer" | "accessible";

export type HotelDetail = {
  slug: string; city: HotelCity; match: string[]; name: Localized;
  area?: Localized; map?: string;
  /**
   * Metres, when the saved distance is an estimate (other agencies' published figures checked against map pins, Dec 2026).
   * Shown as "About …" while the admin still holds this number; type in a confirmed distance and "About" goes away.
   */
  estimate?: number;
  about?: Localized; seen: Facility[]; photos: PhotoKind[];
};

const ibrahimKhalil = { en: "Main Ibrahim Khalil Road, Misfalah", ur: "مین ابراہیم خلیل روڈ، مسفلہ" };
const qurban = { en: "Main Qurban Road, Bilal Masjid side", ur: "مین قربان روڈ، مسجد بلال کی طرف" };
const babSalam = { en: "Bab Salam side, Markazia", ur: "بابِ سلام کی طرف، مرکزیہ" };

export const hotelDetails: HotelDetail[] = [
  /* Makkah */
  {
    slug: "qila-ajyad", city: "makkah", match: ["QILA AJYAD"], name: { en: "Qila Ajyad", ur: "قلعہ اجیاد" },
    area: { en: "Main Ajyad Road", ur: "مین اجیاد روڈ" },
    about: {
      en: "A tall hotel on Ajyad Road, with the Clock Tower in view from the street outside. It has a wide marble lobby and family-size rooms with three or more beds.",
      ur: "اجیاد روڈ پر ایک بلند عمارت، جس کے باہر سڑک سے کلاک ٹاور نظر آتا ہے۔ لابی کشادہ اور سنگِ مرمر کی ہے، اور کمروں میں تین یا اس سے زیادہ بستر ہیں۔",
    },
    seen: ["lounge", "lifts", "dining", "ac", "tv", "fridge", "kettle"],
    photos: ["exterior", "lobby", "lobby", "room", "room", "room", "dining", "lifts"],
  },
  {
    slug: "luluat-al-tawheed", city: "makkah", match: ["LOLO TOUHEED", "LULUAT AL TAWHEED"], name: { en: "Luluat Al Tawheed", ur: "لؤلؤۃ التوحید" },
    area: ibrahimKhalil,
    about: {
      en: "Bright, newly furnished rooms with reading lights by the beds, a double-height lobby and a snack counter downstairs. Some bathrooms have grab rails.",
      ur: "روشن کمرے، نیا فرنیچر اور ہر بستر کے ساتھ لیمپ۔ نیچے اونچی چھت والی لابی اور کھانے پینے کی چیزوں کا کاؤنٹر ہے۔ کچھ غسل خانوں میں سہارے کے ہینڈل بھی لگے ہیں۔",
    },
    seen: ["lounge", "lifts", "dining", "shop", "tv", "fridge", "accessible"],
    photos: ["exterior", "lobby", "room", "room", "room", "dining", "shop", "bathroom", "bathroom"],
  },
  {
    slug: "masar-al-aez", city: "makkah", match: ["JAFRIA (MASAR AL-AEZ)", "MASAR AL AEZ"], name: { en: "Masar Al Aez", ur: "مسار العز" },
    area: { en: "Hijra Road, Misfalah", ur: "ہجرہ روڈ، مسفلہ" },
    about: {
      en: "Simple rooms with separate single beds, and a large sitting area by the entrance where a group can gather.",
      ur: "سادہ کمرے جن میں سب کے الگ الگ بستر ہیں، اور داخلے کے پاس کھلی نشست گاہ جہاں پورا گروپ اکٹھا بیٹھ سکتا ہے۔",
    },
    seen: ["lounge", "lifts", "dining", "ac", "hairdryer"],
    photos: ["lobby", "exterior", "room", "room", "room", "dining", "lifts", "bathroom"],
  },
  {
    slug: "voco-makkah", city: "makkah", match: ["VOVO", "VOCO", "VOCO MAKKAH"], name: { en: "voco Makkah", ur: "ووکو مکہ" },
    about: {
      en: "A polished modern hotel with a grand lobby, a buffet restaurant and well-finished rooms with a writing desk. Suites have a separate sitting area.",
      ur: "جدید اور نفیس ہوٹل: شاندار لابی، بوفے ریستوران اور عمدہ کمرے جن میں لکھنے کی میز بھی ہے۔ سوئٹ میں بیٹھنے کی الگ جگہ ہے۔",
    },
    seen: ["lounge", "dining", "tv"],
    photos: ["exterior", "lobby", "lobby", "room", "room", "room", "dining", "bathroom"],
  },
  // One hotel, two names: the agency's posters write "Jawra Bait (Arafat Zehbi)"; the sign on the building says Arafat Al Dhahbiya.
  {
    slug: "arafat-al-dhahbiya", city: "makkah", match: ["JAWRA BAIT", "JAWRA BAIT (ARAFAT ZEHBI)", "ARAFAT AL DHAHBIYA"], name: { en: "Jawra Bait (Arafat Al Dhahbiya)", ur: "جورہ بیت (عرفات الذہبیہ)" },
    area: ibrahimKhalil,
    about: {
      en: "Warm wood-panelled interiors with a quiet carpeted lounge, a dining hall and rooms with single beds.",
      ur: "لکڑی کے کام سے سجا ہوٹل، جس میں قالین والی پُرسکون نشست گاہ، کھانے کا ہال اور سنگل بستروں والے کمرے ہیں۔",
    },
    seen: ["lounge", "lifts", "dining", "tv", "fridge"],
    photos: ["lobby", "exterior", "lobby", "room", "room", "room", "dining", "lifts", "bathroom"],
  },
  {
    slug: "jadda-al-khalil", city: "makkah", match: ["JADDA AL KHALIL"], name: { en: "Jadda Al Khalil", ur: "جادۃ الخلیل" },
    area: ibrahimKhalil,
    about: {
      en: "A high-rise with several lifts, two sitting areas and a buffet-style dining room. Rooms are plain, with separate single beds.",
      ur: "کئی لفٹوں والی بلند عمارت، بیٹھنے کی دو جگہیں اور بوفے طرز کا کھانے کا کمرہ۔ کمرے سادہ ہیں اور بستر الگ الگ۔",
    },
    seen: ["lounge", "lifts", "dining", "tv", "fridge"],
    photos: ["exterior", "lobby", "lobby", "room", "room", "room", "dining", "lifts", "bathroom"],
  },
  {
    slug: "jawharat-diyar-al-matar", estimate: 1300, city: "makkah", match: ["JAWHARAT DIYAR AL MATAR"], name: { en: "Jawharat Diyar Al Matar", ur: "جوہرۃ دیار المطر" },
    area: { en: "Ibrahim Khalil Road, Misfalah", ur: "ابراہیم خلیل روڈ، مسفلہ" },
    about: {
      en: "A straightforward stay with a large carpeted prayer room inside the hotel, a roomy lobby and rooms with several beds.",
      ur: "سادہ اور آرام دہ قیام۔ ہوٹل کے اندر ہی نماز کے لیے بڑا کمرہ ہے، ساتھ کھلی لابی اور کئی بستروں والے کمرے۔",
    },
    seen: ["lounge", "lifts", "prayer", "dining", "ac", "tv", "fridge"],
    photos: ["exterior", "lobby", "room", "room", "room", "prayer", "dining", "bathroom"],
  },
  {
    slug: "tara-al-jawhara", estimate: 800, city: "makkah", match: ["TARA AL JAWHARA"], name: { en: "Tara Al Jawhara", ur: "تارا الجوہرہ" },
    about: {
      en: "A marble lobby with plenty of seating, a grocery shop off the lobby, and a carpeted prayer hall and dining hall inside the hotel.",
      ur: "سنگِ مرمر کی لابی میں بیٹھنے کی کافی جگہ، ساتھ ہی ضرورت کی چیزوں کی دکان، اور ہوٹل کے اندر نماز اور کھانے کے الگ ہال۔",
    },
    seen: ["lounge", "lifts", "dining", "prayer", "shop", "tv"],
    photos: ["lobby", "exterior", "lobby", "room", "room", "dining", "prayer", "shop", "bathroom"],
  },
  {
    slug: "blora-moazan", estimate: 400, city: "makkah", match: ["BLORA MOAZAN"], name: { en: "Blora Moazan", ur: "بلورہ موذن" },
    about: {
      en: "Modern rooms with soft lighting, including larger rooms with four or more beds, and a long sitting area by the lifts.",
      ur: "ہلکی روشنی والے جدید کمرے، جن میں چار یا زیادہ بستروں والے بڑے کمرے بھی ہیں، اور لفٹوں کے پاس بیٹھنے کی لمبی جگہ۔",
    },
    seen: ["lounge", "lifts", "ac", "tv", "fridge", "kettle"],
    photos: ["room", "room", "lobby", "room", "room", "room", "lifts", "bathroom"],
  },
  // No photos were in the files for these: they are listed by name, with their area when it was on the map list.
  { slug: "bullorah-aldurrah", city: "makkah", match: ["BLORA TUR DURRA", "BLORA TUL DURRA"], name: { en: "Bullorah Aldurrah", ur: "بلورۃ الدرہ" }, area: ibrahimKhalil, seen: [], photos: [] },
  { slug: "emaar-andalusia", city: "makkah", match: ["EMAR ANDULUSIA"], name: { en: "Emaar Andalusia", ur: "اعمار اندلسیہ" }, area: ibrahimKhalil, seen: [], photos: [] },
  { slug: "multaqa-ibadat", estimate: 800, city: "makkah", match: ["MULTAQA IBADAT"], name: { en: "Multaqa Ibadat", ur: "ملتقیٰ عبادات" }, area: { en: "Hijra Road, Misfalah", ur: "ہجرہ روڈ، مسفلہ" }, seen: [], photos: [] },
  { slug: "kiswa-tower", city: "makkah", match: ["KISWA TOWER"], name: { en: "Al Kiswah Towers", ur: "الکسوہ ٹاورز" }, seen: [], photos: [] },
  { slug: "ajwa-ziafa", city: "makkah", match: ["AJWA ZIAFA"], name: { en: "Ajwa Ziafa", ur: "عجوہ ضیافہ" }, seen: [], photos: [] },
  { slug: "hiba-hijra-5", city: "makkah", match: ["HIBA HIJRA 5"], name: { en: "Hiba Hijra 5", ur: "ہبہ ہجرہ 5" }, seen: [], photos: [] },

  /* Madinah */
  {
    slug: "novotel-madinah", city: "madina", match: ["NOVOTEL", "NOVOTEL MADINAH"], name: { en: "Novotel Madinah", ur: "نووٹیل مدینہ" },
    area: { en: "Gharbia side", ur: "غربیہ کی طرف" }, map: "https://maps.app.goo.gl/RWjLizY5fBWUDqXJA",
    about: {
      en: "A modern landmark lit in amber after dark, with Masjid an-Nabawi close behind it. Rooms are calm and well finished, and several have a sofa.",
      ur: "رات کو سنہری روشنیوں میں نمایاں جدید عمارت، جس کے قریب ہی مسجدِ نبوی ہے۔ کمرے پُرسکون اور نفیس ہیں، اور کئی میں صوفہ بھی ہے۔",
    },
    seen: ["tv"],
    photos: ["exterior", "exterior", "room", "room", "room", "room", "room"],
  },
  {
    slug: "rua-taiba", city: "madina", match: ["RUA TAIBA"], name: { en: "Rua Taiba", ur: "رؤیٰ طیبہ" },
    area: { en: "Markazia, behind Masjid Ghamama", ur: "مرکزیہ، مسجد غمامہ کے پیچھے" }, map: "https://maps.app.goo.gl/dFK7P8vvZvUzgWBH8",
    about: {
      en: "An elegant lobby with patterned marble, and warm wood-panelled rooms with a desk, armchair and tea tray.",
      ur: "نقش دار سنگِ مرمر کی خوبصورت لابی، اور لکڑی کے کام والے کمرے جن میں میز، کرسی اور چائے کا سامان موجود ہے۔",
    },
    seen: ["lounge", "lifts", "tv", "kettle"],
    photos: ["lobby", "exterior", "lobby", "room", "room", "room", "room", "lifts", "bathroom"],
  },
  {
    slug: "widyar-al-madina", city: "madina", match: ["WIDYAR", "WIDYAR AL MADINA"], name: { en: "Widyar Al Madina", ur: "ودیار المدینہ" },
    area: babSalam, map: "https://maps.app.goo.gl/9CR3LPfEw2EtN7G59",
    about: {
      en: "A double-height lobby under a crystal chandelier, large rooms with several beds, and recently renovated washrooms.",
      ur: "بڑے فانوس والی اونچی لابی، کئی بستروں والے کھلے کمرے، اور حال ہی میں نئے بنے غسل خانے۔",
    },
    seen: ["lounge", "lifts", "shop", "ac", "tv", "fridge", "hairdryer"],
    photos: ["lobby", "exterior", "lobby", "room", "room", "room", "lifts", "shop", "bathroom", "bathroom"],
  },
  {
    slug: "rua-al-khair", city: "madina", match: ["RUA KHAIR", "RUA AL KHAIR"], name: { en: "Rua Al Khair", ur: "رؤیٰ الخیر" },
    area: babSalam, map: "https://maps.app.goo.gl/rfX2LHeRy839EfH99",
    about: {
      en: "Neat rooms in blue and white with three or four single beds, a long marble lounge, a snack counter and a large dining hall for groups.",
      ur: "نیلے اور سفید رنگ کے صاف ستھرے کمرے جن میں تین یا چار بستر ہیں، سنگِ مرمر کی لمبی نشست گاہ، کھانے پینے کا کاؤنٹر اور گروپ کے لیے بڑا ڈائننگ ہال۔",
    },
    seen: ["lounge", "dining", "shop", "ac", "tv", "fridge"],
    photos: ["lobby", "lobby", "room", "room", "room", "room", "dining", "bathroom"],
  },
  {
    slug: "ansar-plus", city: "madina", match: ["ASAR PLUS", "ANSAR PLUS"], name: { en: "Ansar Plus", ur: "انصار پلس" },
    area: qurban, map: "https://maps.app.goo.gl/jDX7AArRfXXeX2Qh6",
    about: {
      en: "Homely rooms with a wardrobe, desk and small table, and a kitchen with a dining table: a good fit for families.",
      ur: "گھر جیسا ماحول: کمروں میں الماری، میز اور کرسیاں، اور کھانے کی میز کے ساتھ باورچی خانہ۔ فیملی کے لیے اچھا انتخاب۔",
    },
    seen: ["kitchen", "ac", "fridge"],
    photos: ["room", "room", "room", "room", "dining", "bathroom"],
  },
  {
    slug: "diyar-al-hijaz", city: "madina", match: ["DYAR HIJAZ", "DIYAR AL HIJAZ"], name: { en: "Diyar Al Hijaz Diamond", ur: "دیار الحجاز ڈائمنڈ" },
    area: qurban,
    about: {
      en: "Comfortable double and multi-bed rooms with patterned headboards, a wardrobe and a dressing table, plus a small lounge on the ground floor.",
      ur: "ڈبل بیڈ اور کئی بستروں والے آرام دہ کمرے، جن میں الماری اور سنگھار میز ہے، اور نیچے بیٹھنے کی چھوٹی سی جگہ۔",
    },
    seen: ["lounge", "ac", "tv", "fridge"],
    photos: ["room", "exterior", "room", "room", "lobby", "bathroom"],
  },
  {
    slug: "dar-ajyal-1", city: "madina", match: ["DAR AJYAL 1"], name: { en: "Dar Ajyal 1", ur: "دار اجیال 1" },
    area: { en: "Shumalia, ladies’ gate side", ur: "شمالیہ، خواتین کے گیٹ کی طرف" }, map: "https://maps.app.goo.gl/Xb6JFSP3NBYDDtdF6",
    about: {
      en: "Generous rooms, from doubles to four beds, and a bright dining room. An accessible bathroom has a shower seat and grab rails.",
      ur: "ڈبل بیڈ سے لے کر چار بستروں تک کے کشادہ کمرے اور روشن ڈائننگ روم۔ ایک غسل خانے میں نہانے کی نشست اور سہارے کے ہینڈل بھی ہیں۔",
    },
    seen: ["dining", "ac", "tv", "fridge", "kettle", "accessible"],
    photos: ["room", "dining", "room", "room", "room", "bathroom", "bathroom"],
  },
  {
    slug: "rua-al-salam", city: "madina", match: ["ROU AL SALAM", "RUA AL SALAM"], name: { en: "Rua Al Salam", ur: "رؤیٰ السلام" },
    area: { en: "Behind Widyar Al Madina hotel", ur: "ودیار المدینہ ہوٹل کے پیچھے" }, map: "https://www.google.com/maps?q=24.4619152,39.5976177",
    about: {
      en: "A fresh, light-filled lounge with a coffee counter, a small dining area and well-kept rooms with full-length curtains.",
      ur: "روشن اور کھلی نشست گاہ جس میں کافی کاؤنٹر ہے، کھانے کی چھوٹی جگہ، اور لمبے پردوں والے صاف ستھرے کمرے۔",
    },
    seen: ["lounge", "lifts", "dining", "shop", "tv", "fridge", "kettle", "hairdryer"],
    photos: ["lobby", "lobby", "room", "room", "room", "dining", "shop", "bathroom"],
  },
  {
    slug: "kinan-madina", city: "madina", match: ["KINAN MADINA"], name: { en: "Kinan Madina", ur: "کنان مدینہ" },
    area: qurban, map: "https://maps.app.goo.gl/LehBcTCZXPZPSD4UA",
    about: {
      en: "Simple group rooms with four or more single beds and tiled bathrooms, for pilgrims who want the basics.",
      ur: "گروپ کے لیے سادہ کمرے جن میں چار یا زیادہ سنگل بستر ہیں، اور ٹائلوں والے غسل خانے۔ ان کے لیے جو سادہ قیام چاہتے ہیں۔",
    },
    seen: ["ac", "tv", "hairdryer"],
    photos: ["room", "room", "room", "room", "bathroom", "bathroom"],
  },
  {
    slug: "rua-zehbi", estimate: 550, city: "madina", match: ["RUA ZEHBI"], name: { en: "Rua Zehbi", ur: "رؤیٰ ذہبی" },
    area: { en: "Qurban Road, Bilal Masjid side", ur: "قربان روڈ، مسجد بلال کی طرف" },
    about: {
      en: "A gleaming lobby and new-looking rooms with a desk, wardrobe and a table for two. The dining hall seats a whole group.",
      ur: "چمکتی ہوئی لابی اور نئے طرز کے کمرے جن میں میز، الماری اور دو کرسیاں ہیں۔ ڈائننگ ہال میں پورا گروپ بیٹھ سکتا ہے۔",
    },
    seen: ["lounge", "lifts", "dining", "ac", "tv", "fridge", "kettle", "hairdryer"],
    photos: ["lobby", "lobby", "room", "room", "room", "room", "dining", "lifts", "bathroom"],
  },
  {
    slug: "karam-golden", estimate: 300, city: "madina", match: ["KARAM GOLDEN"], name: { en: "Karam Golden", ur: "کرم گولڈن" },
    // The map list's "Karam Dhabia" on Qurban Road is a different hotel, so no area is given here.
    about: {
      en: "Four-bed rooms with panelled walls and soft ceiling lights, and modern bathrooms with a glass shower screen.",
      ur: "چار بستروں والے کمرے، دیواروں پر خوبصورت پینل اور چھت میں ہلکی روشنی، اور شیشے کے پردے والے جدید غسل خانے۔",
    },
    seen: ["lifts", "ac", "tv", "hairdryer"],
    photos: ["room", "room", "room", "lifts", "bathroom", "bathroom"],
  },
  // Named on the December 2026 package posters; no photos or area yet.
  { slug: "zawar-international", city: "madina", match: ["ZAWAR INTERNATIONAL"], name: { en: "Zawar International", ur: "زوار انٹرنیشنل" }, seen: [], photos: [] },
  { slug: "najoom-al-fiddi", city: "madina", match: ["NAJOOM AL FIDDI"], name: { en: "Najoom Al Fiddi", ur: "نجوم الفضی" }, seen: [], photos: [] },
];

/** "Jafria (Masar  al-Aez)" and "JAFRIA (MASAR AL-AEZ)" are the same hotel. */
const key = (city: HotelCity, name: string) => `${city}:${name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
const byName = new Map(hotelDetails.flatMap((d) => d.match.map((n) => [key(d.city, n), d] as const)));

export const detailOf = (h: Pick<SiteHotel, "name" | "city">): HotelDetail | null => byName.get(key(h.city, h.name)) ?? null;

/** The hotels known here, without the admin's distances, shuttle and category. Shown only when the saved list can't be read. */
export const builtInHotels = (): SiteHotel[] =>
  hotelDetails.map((d, i) => ({ id: d.slug, name: d.match[0]!, city: d.city, category: "none", distance_m: null, shuttle: false, images: [], cover: null, sort_order: i, created_at: "", updated_at: "" }));

export async function loadHotels(): Promise<{ hotels: SiteHotel[]; failed: boolean }> {
  const saved = await fetchHotels();
  return saved.failed ? { hotels: builtInHotels(), failed: true } : saved;
}

/** The hotel at /hotels/<slug>, if it has a page and is in the list. */
export function hotelAt(slug: string, list: SiteHotel[]): SiteHotel | null {
  const detail = hotelDetails.find((d) => d.slug === slug && d.photos.length > 0);
  return (detail && list.find((h) => detailOf(h) === detail)) ?? null;
}

export type HotelPhoto = { src: string; srcSet?: string; full: string; kind: PhotoKind | null };

const uploaded = (i: HotelImage): HotelPhoto => ({ src: i.url, full: i.url, kind: null });

/**
 * The photos shown for a hotel, cover first. Photos the office uploads in the admin lead, followed by the ones in
 * public/hotel-photos. Pictures copied from booking sites (they carry a `source`) are used only when there is nothing better.
 */
export function photosOf(h: Pick<SiteHotel, "images" | "cover">, detail: HotelDetail | null): HotelPhoto[] {
  const cover = h.cover ? h.images.find((i) => i.path === h.cover) : undefined;
  const saved = cover ? [cover, ...h.images.filter((i) => i !== cover)] : [];
  const own = (detail?.photos ?? []).map((kind, i): HotelPhoto => {
    const base = `/hotel-photos/${detail!.slug}/${String(i + 1).padStart(2, "0")}`;
    return { src: `${base}-640.webp`, srcSet: `${base}-640.webp 640w, ${base}-1280.webp 1280w`, full: `${base}-1280.webp`, kind };
  });
  return own.length ? [...saved.filter((i) => !i.source).map(uploaded), ...own] : saved.map(uploaded);
}
