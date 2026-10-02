import { business } from "./site-data";

/** Absolute URL for a path, e.g. "/packages" -> "https://…/packages". */
export function absUrl(path: string) {
  return `${business.siteUrl}${path === "/" ? "/" : path}`;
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

export function pageHead(opts: { path: string; title: string; description: string; ogTitle?: string; ogDescription?: string; jsonLd?: object[] }) {
  return {
    meta: [
      { title: opts.title },
      { name: "description", content: opts.description },
      { property: "og:title", content: opts.ogTitle ?? opts.title },
      { property: "og:description", content: opts.ogDescription ?? opts.description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: absUrl(opts.path) },
      { property: "og:locale", content: "en_PK" },
      { property: "og:locale:alternate", content: "ur_PK" },
      { name: "twitter:card", content: "summary_large_image" },
      ...shareImageMeta(),
    ],
    links: [{ rel: "canonical", href: absUrl(opts.path) }],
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
    name: business.name,
    alternateName: ["Karwan-e-Hasnat Travel & Tours", "Karwan e Hasnat Travel and Tours", "Karwan-e-Hasnat", business.nameUr],
    description: `Government-licensed (licence ${business.licence}) Umrah and Hajj travel agency on 6th Road, Rawalpindi, Pakistan, operating for more than 15 years and sending around 400 pilgrims for Umrah every year. 15-day and 21-day group Umrah packages, family and private Umrah, Umrah visas, flights from Islamabad and Lahore, hotels in Makkah and Madinah, transport and ziyarat.`,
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
    sameAs: [business.facebook],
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
    name: "Karwan-e-Hasnat Travel & Tours",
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
