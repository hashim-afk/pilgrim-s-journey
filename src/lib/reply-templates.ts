import type { SiteContent } from "./content";

/**
 * Ready-made WhatsApp replies for website enquiries, in English and Urdu.
 * NOTE: the Urdu wording should be checked by a native speaker.
 */
export const REPLY_KINDS = ["thanks", "details", "docs", "followup", "blank"] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];
export type ReplyLang = "en" | "ur";

type EnquiryLike = { name: string; package: string | null; travellers: number | null; preferred_month: string | null };

const MONTHS = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  ur: ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"],
};

/** "2026-12" (from the form's month picker) -> "December 2026" / "دسمبر 2026". Other text is kept as typed. */
/** "2026-12" → "December 2026" (or the Urdu month); anything else is shown as written. */
export function formatMonth(value: string | null, lang: ReplyLang): string {
  if (!value) return "";
  const m = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!m) return value.trim();
  const name = MONTHS[lang][Number(m[2]) - 1];
  return name ? `${name} ${m[1]}` : value.trim();
}

function packageName(raw: string | null, lang: ReplyLang, packages: SiteContent["packages"]): string {
  if (!raw || raw === "Not sure yet") return "";
  if (raw === "Hajj guidance") return lang === "ur" ? "حج رہنمائی" : "Hajj guidance";
  if (lang === "en") return raw;
  return packages.find((p) => p.name.en === raw)?.name.ur || raw;
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name.trim();
}

export function buildReply(kind: ReplyKind, lang: ReplyLang, e: EnquiryLike, packages: SiteContent["packages"]): string {
  if (kind === "blank") return "";
  const name = firstName(e.name);
  const pkg = packageName(e.package, lang, packages);
  const month = formatMonth(e.preferred_month, lang);
  const n = e.travellers ?? 0;

  if (lang === "ur") {
    const pkgLine = pkg ? ` آپ نے ${n ? `${n} مسافروں کے لیے ` : ""}${pkg}${month ? ` (${month})` : ""} کے بارے میں دریافت کیا ہے۔` : "";
    switch (kind) {
      case "thanks":
        return `السلام علیکم ${name}،\n\nکاروانِ حسنات ٹریول اینڈ ٹورز سے رابطہ کرنے کا شکریہ۔${pkgLine} ہمیں آپ کی تفصیلات موصول ہو گئی ہیں، ہم جلد ہی موجودہ پیکجز اور قیمتیں آپ کو بھیج دیں گے۔\n\nجزاک اللہ خیر،\nکاروانِ حسنات ٹریول اینڈ ٹورز\n051-4853348`;
      case "details":
        return `السلام علیکم ${name}،\n\nکاروانِ حسنات سے رابطہ کرنے کا شکریہ۔ درست قیمت بتانے کے لیے براہِ کرم یہ معلومات بھیج دیں:\n1. سفر کی پسندیدہ تاریخیں\n2. بڑوں اور بچوں کی تعداد\n3. ہوٹل کی ترجیح (حرم کے قریب، پیدل فاصلے پر یا شٹل)\n4. روانگی کا شہر (اسلام آباد یا لاہور)\n\nجزاک اللہ خیر۔`;
      case "docs":
        return `السلام علیکم ${name}،\n\nعمرہ ویزا کے لیے ہمیں صرف آپ کا پاسپورٹ چاہیے، جس کی میعاد میں کم از کم 7 ماہ باقی ہوں۔ براہِ کرم پہلے صفحے کی واضح تصویر بھیج دیں۔\n\nسفر کے لیے پولیو اور گردن توڑ بخار (میننجائٹس) کی ویکسین کا نادرا سرٹیفکیٹ بھی ضروری ہے۔\n\nآپ تصویر یہیں واٹس ایپ پر بھیج سکتے ہیں یا پاسپورٹ لے کر المصطفیٰ پلازہ، سکستھ روڈ، راولپنڈی میں ہمارے دفتر تشریف لا سکتے ہیں۔`;
      case "followup":
        return `السلام علیکم ${name}،\n\nآپ کی عمرہ انکوائری${pkg ? ` (${pkg})` : ""} کے سلسلے میں یاد دہانی۔ آنے والے گروپس میں نشستیں محدود ہیں، اگر آپ نشست محفوظ کروانا چاہیں یا کوئی سوال ہو تو ضرور بتائیں۔\n\nجزاک اللہ خیر،\nکاروانِ حسنات ٹریول اینڈ ٹورز`;
    }
  }

  const about = pkg ? ` about the ${pkg}${n ? ` for ${n} traveller${n === 1 ? "" : "s"}` : ""}${month ? ` in ${month}` : ""}` : "";
  switch (kind) {
    case "thanks":
      return `Assalam-o-Alaikum ${name},\n\nThank you for your enquiry with Karwan-e-Hasnat Travel & Tours${about}. We have received your details and will share the current package options and prices shortly.\n\nJazakAllah khair,\nKarwan-e-Hasnat Travel & Tours\n051-4853348`;
    case "details":
      return `Assalam-o-Alaikum ${name},\n\nThank you for contacting Karwan-e-Hasnat. To prepare an accurate quote, could you please confirm:\n1. Your preferred travel dates\n2. Number of adults and children\n3. Hotel preference (close to the Haram, walking distance or shuttle)\n4. Departure city (Islamabad or Lahore)\n\nJazakAllah khair.`;
    case "docs":
      return `Assalam-o-Alaikum ${name},\n\nFor the Umrah visa, we only need your passport, valid for at least 7 more months. Please send a clear photo of the first page.\n\nTo travel, you will also need a NADRA vaccination certificate for polio and meningitis.\n\nYou can send the photo here on WhatsApp or bring your passport to our office at Al-Mustafa Plaza, 6th Road, Rawalpindi.`;
    case "followup":
      return `Assalam-o-Alaikum ${name},\n\nJust following up on your Umrah enquiry${pkg ? ` for the ${pkg}` : ""}. Seats on the coming groups are limited, so please let us know if you would like us to reserve a place or if you have any questions.\n\nJazakAllah khair,\nKarwan-e-Hasnat Travel & Tours`;
  }
  return "";
}

/** Pakistani mobile numbers to WhatsApp's international format: 0300… -> 92300… */
export function waNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("92")) return digits;
  if (digits.startsWith("0")) return `92${digits.slice(1)}`;
  return digits;
}

export function whatsappReplyUrl(phone: string, text: string) {
  return `https://wa.me/${waNumber(phone)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
