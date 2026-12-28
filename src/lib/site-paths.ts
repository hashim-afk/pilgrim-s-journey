/** Hotels with their own page, /hotels/<name>. A test keeps this in step with src/lib/hotel-details.ts. */
export const hotelSlugs = [
  "qila-ajyad", "luluat-al-tawheed", "masar-al-aez", "voco-makkah", "arafat-al-dhahbiya", "jadda-al-khalil",
  "jawharat-diyar-al-matar", "tara-al-jawhara", "blora-moazan",
  "novotel-madinah", "rua-taiba", "widyar-al-madina", "rua-al-khair", "ansar-plus", "diyar-al-hijaz", "dar-ajyal-1",
  "rua-al-salam", "kinan-madina", "rua-zehbi", "karam-golden",
];

/**
 * Public page addresses. Each page has an English address (/about) and an Urdu one (/ur/about), so Google can list
 * both. Routes are written once, without /ur: src/router.tsx removes the prefix when reading an address and adds it
 * when building one. Add new public pages here; the sitemap and the language links come from this list.
 */
export const publicPaths = [
  "/",
  "/about",
  "/packages",
  "/hotels",
  ...hotelSlugs.map((slug) => `/hotels/${slug}`),
  "/contact",
  "/umrah-rawalpindi-islamabad",
  "/gallery",
  "/privacy",
  "/guides",
  "/guides/umrah-visa-from-pakistan",
  "/guides/umrah-step-by-step",
  "/guides/umrah-packing-list",
  "/guides/umrah-with-elderly-parents",
];

export type SiteLang = "en" | "ur";

/** "/ur/about" -> Urdu, "/about". Anything that isn't an Urdu public page (e.g. /ur/admin) is left as it is. */
export function splitLang(pathname: string): { lang: SiteLang; path: string } {
  const m = /^\/ur(\/.*)?$/.exec(pathname);
  if (m) {
    const path = m[1] || "/";
    if (publicPaths.includes(path.replace(/(.)\/$/, "$1"))) return { lang: "ur", path };
  }
  return { lang: "en", path: pathname };
}

/** The address of a page in a language: ("/about", "ur") -> "/ur/about". Pages without an Urdu version keep theirs. */
export function langPath(path: string, lang: SiteLang): string {
  if (lang === "en" || !publicPaths.includes(path.replace(/(.)\/$/, "$1"))) return path;
  return path === "/" ? "/ur" : `/ur${path}`;
}

/** Language of a full address such as "/ur/packages?x=1#departures". */
export function langOfHref(href: string): SiteLang {
  return splitLang(href.split(/[?#]/)[0] ?? "/").lang;
}
