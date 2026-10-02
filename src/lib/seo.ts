import { business } from "./site-data";

/** Share image tags, only emitted once `business.siteUrl` is set (crawlers need an absolute URL). */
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

export function pageHead(opts: { path: string; title: string; description: string; ogTitle?: string; ogDescription?: string }) {
  return {
    meta: [
      { title: opts.title },
      { name: "description", content: opts.description },
      { property: "og:title", content: opts.ogTitle ?? opts.title },
      { property: "og:description", content: opts.ogDescription ?? opts.description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: opts.path },
      { name: "twitter:card", content: "summary_large_image" },
      ...shareImageMeta(),
    ],
    links: [{ rel: "canonical", href: opts.path }],
  };
}
