/*
 * Guide pages. OWNER: please have the guide content (in src/i18n/en.ts and ur.ts,
 * under `guides.items`) checked by a qualified scholar before relying on it.
 */
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Info, MessageCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { business } from "@/lib/site-data";
import { absUrl, shareImageMeta } from "@/lib/seo";
import { useI18n } from "@/i18n/context";

export function GuideLayout({ title, intro, toc, children }: { title: string; intro: string; toc: { id: string; title: string }[]; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      <section className="bg-primary text-primary-foreground">
        <div className="page-container py-14 md:py-20">
          <Link to="/guides" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline"><ArrowLeft className="h-4 w-4 rtl:-scale-x-100" /> {t.guides.back}</Link>
          <h1 className="mt-4 max-w-3xl font-display text-4xl md:text-5xl">{title}</h1>
          <p className="mt-5 max-w-2xl leading-8 text-primary-foreground/80">{intro}</p>
        </div>
      </section>
      <section className="section-space">
        <div className="page-container grid gap-12 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="hidden lg:block">
            <nav aria-label={t.guides.toc} className="sticky top-28">
              <p className="eyebrow text-secondary">{t.guides.toc}</p>
              <ol className="mt-4 space-y-1 border-s border-border">
                {toc.map((item) => <li key={item.id}><a href={`#${item.id}`} className="-ms-px block border-s-2 border-transparent py-1.5 ps-4 text-sm text-muted-foreground hover:border-accent hover:text-primary">{item.title}</a></li>)}
              </ol>
            </nav>
          </aside>
          <article className="guide-prose min-w-0 max-w-3xl">
            {children}
            <p className="mt-12 flex gap-3 rounded-md bg-muted p-4 text-sm leading-6 text-foreground"><Info className="mt-0.5 h-5 w-5 shrink-0 text-secondary" />{t.guides.disclaimer}</p>
            <div className="mt-8 rounded-lg bg-primary p-6 text-primary-foreground md:p-8">
              <h2 className="font-display text-2xl">{t.guides.ctaTitle}</h2>
              <p className="mt-2 text-primary-foreground/80">{t.guides.ctaText}</p>
              <Button asChild variant="gold" size="lg" className="mt-5"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.common.whatsappUs}</a></Button>
            </div>
          </article>
        </div>
      </section>
    </>
  );
}

type Section = { id: string; title: string; body: string[]; points?: string[] };

export function GuideSections({ sections }: { sections: Section[] }) {
  return <>{sections.map((s) => (
    <section key={s.id} id={s.id} className="scroll-mt-28 border-b border-border py-8 first:pt-0 last:border-0">
      <h2 className="font-display text-2xl md:text-3xl">{s.title}</h2>
      {s.body.map((p) => <p key={p} className="mt-4 leading-8 text-foreground/85">{p}</p>)}
      {s.points && <ul className="mt-4 list-disc space-y-2 ps-6 leading-7 marker:text-accent">{s.points.map((p) => <li key={p}>{p}</li>)}</ul>}
    </section>
  ))}</>;
}

export function guideHead(opts: { path: string; title: string; description: string }) {
  const fullTitle = `${opts.title} | Karwan-e-Hasnat`;
  return {
    meta: [
      { title: fullTitle },
      { name: "description", content: opts.description },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: opts.description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: absUrl(opts.path) },
      { name: "twitter:card", content: "summary_large_image" },
      ...shareImageMeta(),
    ],
    links: [{ rel: "canonical", href: absUrl(opts.path) }],
    scripts: [{
      type: "application/ld+json",
      children: JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: opts.title, description: opts.description, url: absUrl(opts.path), mainEntityOfPage: absUrl(opts.path), inLanguage: "en", author: { "@id": `${business.siteUrl}/#agency`, "@type": "Organization", name: business.name }, publisher: { "@id": `${business.siteUrl}/#agency`, "@type": "Organization", name: business.name } }),
    }],
  };
}
