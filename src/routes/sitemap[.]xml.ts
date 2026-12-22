import { createFileRoute } from "@tanstack/react-router";
import { absUrl, languageLinks } from "@/lib/seo";
import { publicPaths } from "@/lib/site-paths";

/** Every public page in English and Urdu, each listing its other-language address. */
export function sitemapXml() {
  const urls = publicPaths.flatMap((path) => {
    const alternates = languageLinks(path)
      .map((l) => `<xhtml:link rel="alternate" hreflang="${l.hrefLang}" href="${l.href}"/>`)
      .join("");
    return (["en", "ur"] as const).map(
      (lang) => `<url><loc>${absUrl(path, lang)}</loc>${alternates}</url>`,
    );
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join("")}</urlset>`;
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: () => new Response(sitemapXml(), { headers: { "Content-Type": "application/xml" } }),
    },
  },
});
