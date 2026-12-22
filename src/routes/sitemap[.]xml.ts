import { createFileRoute } from "@tanstack/react-router";
import { business } from "@/lib/site-data";

const paths = ["/", "/about", "/packages", "/hotels", "/contact", "/gallery", "/privacy", "/guides", "/guides/umrah-step-by-step", "/guides/umrah-packing-list", "/guides/umrah-with-elderly-parents"];

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const base = business.siteUrl || new URL(request.url).origin;
        const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${base}${p}</loc></url>`).join("")}</urlset>`;
        return new Response(body, { headers: { "Content-Type": "application/xml" } });
      },
    },
  },
});
