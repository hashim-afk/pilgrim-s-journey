import { business } from "./site-data";
import { langPath, type SiteLang } from "./site-paths";

/** The name as people write it. business.name keeps the letterhead's capitals for invoices. */
export const SITE_NAME = "Karwan-e-Hasnat Travel & Tours";

/** Absolute URL for a page, e.g. "/packages" -> "https://…/packages", or "https://…/ur/packages" in Urdu. */
export function absUrl(path: string, lang: SiteLang = "en") {
  return `${business.siteUrl}${langPath(path, lang)}`;
}

/** Tells Google which address holds which language of the same page. */
export function languageLinks(path: string) {
  return [
    { rel: "alternate", hrefLang: "en", href: absUrl(path, "en") },
    { rel: "alternate", hrefLang: "ur", href: absUrl(path, "ur") },
    { rel: "alternate", hrefLang: "x-default", href: absUrl(path, "en") },
  ];
}

/** Share image tags (crawlers need an absolute URL). */
export function shareImageMeta() {
  if (!business.siteUrl) return [];
  const url = `${business.siteUrl}/og-image.jpg`;
  return [
    { property: "og:image", content: url },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { name: "twitter:image", content: url },
  ];
}

export function pageHead(opts: { path: string; lang: SiteLang; title: string; description: string; type?: "website" | "article"; jsonLd?: object[] }) {
  const { path, lang } = opts;
  return {
    meta: [
      { title: opts.title },
      { name: "description", content: opts.description },
      { property: "og:title", content: opts.title },
      { property: "og:description", content: opts.description },
      { property: "og:type", content: opts.type ?? "website" },
      { property: "og:url", content: absUrl(path, lang) },
      { property: "og:locale", content: lang === "ur" ? "ur_PK" : "en_PK" },
      { property: "og:locale:alternate", content: lang === "ur" ? "en_PK" : "ur_PK" },
      { name: "twitter:card", content: "summary_large_image" },
      ...shareImageMeta(),
    ],
    links: [{ rel: "canonical", href: absUrl(path, lang) }, ...languageLinks(path)],
    scripts: (opts.jsonLd ?? []).map((data) => ({ type: "application/ld+json", children: JSON.stringify(data) })),
  };
}

/** Telephone in international format for structured data: 051-4853348 -> +92-51-4853348. */
function intlPhone(local: string) {
  return `+92-${local.replace(/^0/, "")}`;
}

/** Business details for Google, Bing and AI assistants (schema.org TravelAgency). */
export function businessSchema() {
  const site = business.siteUrl;
  return {
    "@context": "https://schema.org",
    "@type": "TravelAgency",
    "@id": `${site}/#agency`,
    name: SITE_NAME,
    alternateName: ["Karwan e Hasnat Travel and Tours", "Karwan-e-Hasnat", business.nameUr],
    description: `Umrah and Hajj travel agency on 6th Road, Rawalpindi, Pakistan. 15-day and 21-day group Umrah packages, family and private Umrah, Umrah visas, flights from Islamabad and Lahore, hotels in Makkah and Madinah, transport and ziyarat.`,
    url: `${site}/`,
    logo: `${site}/apple-touch-icon.png`,
    image: `${site}/og-image.jpg`,
    telephone: intlPhone(business.phone),
    email: business.email,
    address: {
      "@type": "PostalAddress",
      streetAddress: "Flat #2, 1st Floor, Al-Mustafa Plaza, Near Midway Centrum, 6th Road",
      addressLocality: "Rawalpindi",
      addressRegion: "Punjab",
      addressCountry: "PK",
    },
    hasMap: business.directions,
    areaServed: [
      { "@type": "City", name: "Rawalpindi" },
      { "@type": "City", name: "Islamabad" },
      { "@type": "City", name: "Murree" },
      { "@type": "Place", name: "Kashmir" },
      { "@type": "Country", name: "Pakistan" },
    ],
    knowsLanguage: ["en", "ur"],
    contactPoint: business.whatsapp.map((n) => ({
      "@type": "ContactPoint",
      telephone: intlPhone(n),
      contactType: "customer service",
      availableLanguage: ["English", "Urdu"],
    })),
    employee: { "@type": "Person", name: business.chiefExecutive.en, jobTitle: "Chief Executive" },
    sameAs: [business.facebook, business.instagram, business.youtube].filter(Boolean),
    makesOffer: ["15-day group Umrah package", "21-day group Umrah package", "Family and private Umrah", "Umrah visa processing", "Hajj registration guidance"].map((name) => ({
      "@type": "Offer",
      itemOffered: { "@type": "Service", name },
    })),
  };
}

export function websiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${business.siteUrl}/#website`,
    url: `${business.siteUrl}/`,
    name: SITE_NAME,
    inLanguage: ["en", "ur"],
    publisher: { "@id": `${business.siteUrl}/#agency` },
  };
}

export function faqSchema(faqs: Array<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}
