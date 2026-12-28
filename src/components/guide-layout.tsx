/*
 * Guide pages. OWNER: please have the guide content (in src/i18n/en.ts and ur.ts,
 * under `guides.items`) checked by a qualified scholar before relying on it.
 */
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, ExternalLink, Info, MessageCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { business } from "@/lib/site-data";
import { absUrl, pageHead, SITE_NAME } from "@/lib/seo";
import type { SiteLang } from "@/lib/site-paths";
import { HotelNames } from "@/components/price-lists";
import { closestHotels } from "@/lib/related";
import { dicts, useI18n } from "@/i18n/context";

type GuideKey = "visa" | "stepByStep" | "packing" | "elderly";
const guidePaths = { visa: "/guides/umrah-visa-from-pakistan", stepByStep: "/guides/umrah-step-by-step", packing: "/guides/umrah-packing-list", elderly: "/guides/umrah-with-elderly-parents" } as const;

/** Official pages only. Checked on 23 December 2026, the visa ones on 28 December 2026; replace the health link when a newer edition comes out. */
const officialPages = {
  health: "https://www.moh.gov.sa/en/HealthAwareness/Pilgrims-Health/Documents/Health-Regulations-Umrah-EN.pdf",
  nusuk: "https://www.nusuk.sa/",
  ministry: "https://www.haj.gov.sa/",
  season: "https://haj.gov.sa/en/Media-Center/Ministry-News/2026/Ministry-of-Hajj-and-Umrah-Announces-the-Umrah-Season-Calendar-for-1448-AH",
  housing: "https://www.spa.gov.sa/en/N2338406",
  yearVisa: "https://www.spa.gov.sa/en/N2637600",
  allVisas: "https://www.spa.gov.sa/en/N2414747",
} as const;
const sourcesFor: Record<GuideKey, (keyof typeof officialPages)[]> = { visa: ["season", "housing", "yearVisa", "allVisas", "nusuk", "health"], stepByStep: ["nusuk", "ministry"], packing: ["health", "ministry"], elderly: ["health", "nusuk"] };

function GuideSources({ guide }: { guide: GuideKey }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="official" className="mt-12">
      <h2 id="official" className="font-display text-2xl">{t.guides.officialTitle}</h2>
      <ul className="mt-3">{sourcesFor[guide].map((k) => <li key={k}><a href={officialPages[k]} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center gap-2 py-1 text-primary underline-offset-4 hover:underline">{t.guides.official[k]} <ExternalLink className="h-4 w-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" /></a></li>)}</ul>
    </section>
  );
}

function GuideNext({ guide }: { guide: GuideKey }) {
  const { t } = useI18n();
  const row = "flex min-h-14 items-center justify-between gap-4 border-b border-border py-3 font-medium text-primary underline-offset-4 hover:underline";
  const arrow = <ArrowRight className="h-4 w-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" />;
  const others = (Object.keys(guidePaths) as GuideKey[]).filter((k) => k !== guide);
  return (
    <section aria-labelledby="next" className="mt-12">
      <h2 id="next" className="font-display text-2xl">{t.guides.nextTitle}</h2>
      <ul className="mt-4 border-t border-border">
        <li><Link to="/packages" className={row}>{t.guides.nextPackages} {arrow}</Link></li>
        <li><Link to="/hotels" className={row}>{t.guides.nextHotels} {arrow}</Link></li>
        {others.map((k) => <li key={k}><Link to={guidePaths[k]} className={row}>{t.guides.items[k].title} {arrow}</Link></li>)}
        <li><Link to="/contact" className={row}>{t.guides.nextContact} {arrow}</Link></li>
      </ul>
    </section>
  );
}

/** Hotels nearest the Haram on the current price lists. Shows nothing once every list has expired. */
export function ClosestHotels() {
  const { t } = useI18n();
  const p = t.packages.prices;
  const makkah = closestHotels("makkah", 3);
  const madinah = closestHotels("madina", 3);
  if (!makkah.length || !madinah.length) return null;
  return (
    <div className="mt-6 rounded-xl border border-border p-5 leading-8">
      <h3 className="text-lg font-medium">{t.guides.closestTitle}</h3>
      <p className="mt-2"><span className="text-muted-foreground">{p.makkah}:</span> <HotelNames hotels={makkah} city="makkah" /></p>
      <p className="mt-1"><span className="text-muted-foreground">{p.madinah}:</span> <HotelNames hotels={madinah} city="madina" /></p>
      <p className="mt-2 text-sm text-muted-foreground">{t.guides.closestNote}</p>
    </div>
  );
}

/** `note` replaces the general note about religious rulings, for a guide on another subject. */
export function GuideLayout({ guide, title, intro, note, toc, children }: { guide: GuideKey; title: string; intro: string; note?: string; toc: { id: string; title: string }[]; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      <section className="border-b border-border">
        <div className="page-container py-14 md:py-20">
          <Link to="/guides" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"><ArrowLeft className="h-4 w-4 rtl:-scale-x-100" /> {t.guides.back}</Link>
          <h1 className="display-xl mt-4 max-w-3xl">{title}</h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-muted-foreground">{intro}</p>
        </div>
      </section>
      <section className="section-space">
        <div className="page-container grid gap-12 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="hidden lg:block">
            <nav aria-label={t.guides.toc} className="sticky top-28">
              <p className="text-sm font-medium text-muted-foreground">{t.guides.toc}</p>
              <ol className="mt-4 space-y-1 border-s border-border">
                {toc.map((item) => <li key={item.id}><a href={`#${item.id}`} className="-ms-px block border-s-2 border-transparent py-1.5 ps-4 text-sm text-muted-foreground hover:border-accent hover:text-primary">{item.title}</a></li>)}
              </ol>
            </nav>
          </aside>
          <article className="guide-prose min-w-0 max-w-3xl">
            {children}
            <GuideSources guide={guide} />
            <p className="mt-12 flex gap-3 rounded-xl bg-muted p-4 text-sm leading-6 text-foreground"><Info className="mt-0.5 h-5 w-5 shrink-0 text-secondary" />{note ?? t.guides.disclaimer}</p>
            <div className="mt-8 rounded-2xl border border-border bg-muted/60 p-6 md:p-8">
              <h2 className="font-display text-2xl">{t.guides.ctaTitle}</h2>
              <p className="mt-2 text-muted-foreground">{t.guides.ctaText}</p>
              <Button asChild variant="navy" size="lg" className="mt-5"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.common.whatsappUs}</a></Button>
            </div>
            <GuideNext guide={guide} />
          </article>
        </div>
      </section>
    </>
  );
}

type Section = { id: string; title: string; body: string[]; points?: string[]; after?: string[] };

/** `extra` adds something at the end of a section, by its id. */
export function GuideSections({ sections, extra }: { sections: Section[]; extra?: Record<string, ReactNode> }) {
  return <>{sections.map((s) => (
    <section key={s.id} id={s.id} className="scroll-mt-28 border-b border-border py-8 first:pt-0 last:border-0">
      <h2 className="font-display text-2xl md:text-3xl">{s.title}</h2>
      {s.body.map((p) => <p key={p} className="mt-4 leading-8 text-foreground/85">{p}</p>)}
      {s.points && <ul className="mt-4 list-disc space-y-2 ps-6 leading-7 marker:text-accent">{s.points.map((p) => <li key={p}>{p}</li>)}</ul>}
      {s.after?.map((p) => <p key={p} className="mt-4 leading-8 text-foreground/85">{p}</p>)}
      {extra?.[s.id]}
    </section>
  ))}</>;
}

export function guideHead(opts: { path: string; lang: SiteLang; title: string; description: string }) {
  const url = absUrl(opts.path, opts.lang);
  const agency = { "@id": `${business.siteUrl}/#agency`, "@type": "Organization", name: SITE_NAME };
  return pageHead({
    ...opts,
    title: `${opts.title} | ${dicts[opts.lang].brand.name}`,
    type: "article",
    jsonLd: [{ "@context": "https://schema.org", "@type": "Article", headline: opts.title, description: opts.description, url, mainEntityOfPage: url, inLanguage: opts.lang, author: agency, publisher: agency }],
  });
}
