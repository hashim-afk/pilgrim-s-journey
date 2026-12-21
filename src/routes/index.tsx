import { createFileRoute, Link } from "@tanstack/react-router";
import { groupSrcSet, halfSizes, heroSrcSet } from "@/lib/photos";
import { ArrowRight, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { CtaBand, SectionHeading } from "@/components/site-shell";
import { DeparturesList, NextGroupPass } from "@/components/departures";
import { PackageRows } from "@/components/package-rows";
import { GuideCards } from "@/components/guide-cards";
import { business } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { faqSchema, pageHead } from "@/lib/seo";
import { en } from "@/i18n/en";
import { Ltr, useI18n } from "@/i18n/context";
import hero from "@/assets/haram-hero.jpg";
import group from "@/assets/group-departure.jpg";

export const Route = createFileRoute("/")({
  head: () => pageHead({
    path: "/",
    title: "Umrah Packages from Rawalpindi & Islamabad | Karwan-e-Hasnat",
    description: "Licensed Umrah agency in Rawalpindi for 15+ years (LHR/7826), 5,000+ pilgrims served. 15 and 21-day group Umrah, family packages, visa, flights, hotels.",
    ogTitle: "Umrah Packages from Rawalpindi | Karwan-e-Hasnat Travel & Tours",
    ogDescription: "15 and 21-day group Umrah or your own family dates. Visa, flights from Islamabad or Lahore, hotels in Makkah and Madinah, transport and ziyarat.",
    jsonLd: [faqSchema(en.home.faqs)],
  }),
  component: Home,
});

function Home() {
  const { t } = useI18n();
  const { packages } = useContent();
  const h = t.home;
  return <>
    <section className="page-container grid items-center gap-x-12 gap-y-16 pb-24 pt-12 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div className="min-w-0">
        <h1 className="display-xl max-w-[12ch]">{h.title}</h1>
        <p className="mt-6 max-w-md text-lg leading-8 text-muted-foreground md:text-xl md:leading-8">{h.subtitle}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild variant="navy" size="lg"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.cta.whatsapp}</a></Button>
          <Button asChild variant="quiet" size="lg"><Link to="/packages">{t.common.seePackages}</Link></Button>
        </div>
        <dl className="mt-12 flex flex-wrap gap-x-10 gap-y-4 border-t border-border pt-5">
          <div><dt className="text-[13px] text-muted-foreground">{h.factLicence}</dt><dd className="mt-1 text-[15px] font-medium"><Ltr className="font-mono">{business.licence}</Ltr></dd></div>
          <div><dt className="text-[13px] text-muted-foreground">{h.factYears}</dt><dd className="mono-latin mt-1 font-mono text-[15px] font-medium">{h.factYearsValue}</dd></div>
          <div><dt className="text-[13px] text-muted-foreground">{h.factPilgrims}</dt><dd className="mt-1 text-[15px] font-medium"><Ltr className="font-mono">5,000+</Ltr></dd></div>
        </dl>
      </div>
      <div className="relative min-w-0">
        <img src={hero} srcSet={heroSrcSet} sizes="(min-width: 1024px) 58vw, 100vw" alt={t.alt.hero} width={1920} height={1088} fetchPriority="high" className="h-[clamp(260px,42vw,560px)] w-full rounded-2xl object-cover object-[62%_center]" />
        <NextGroupPass className="relative mx-3 -mt-14 sm:absolute sm:-bottom-10 sm:start-6 sm:mx-0 sm:mt-0 sm:w-[min(23rem,calc(100%-3rem))]" />
      </div>
    </section>

    <section className="border-y border-border bg-muted/50"><div className="page-container grid gap-6 py-8 text-sm md:grid-cols-[auto_1fr] md:items-center md:gap-10">
      <p className="text-muted-foreground">{h.trustAirlines}</p>
      <p className="flex flex-wrap gap-x-8 gap-y-2 text-[15px] font-medium">{business.airlines.map((a) => <Ltr key={a}>{a}</Ltr>)}</p>
    </div></section>

    <section className="section-space"><div className="page-container grid gap-12 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.6fr)]">
      <SectionHeading title={h.servicesTitle} text={h.servicesText} />
      <ol className="grid gap-x-10 sm:grid-cols-2">{h.services.map((s, i) => <li key={s.title} className="border-t border-border py-6"><span className="font-mono text-sm text-muted-foreground"><Ltr>0{i + 1}</Ltr></span><h3 className="mt-2 text-xl font-medium">{s.title}</h3><p className="mt-2 leading-7 text-muted-foreground">{s.text}</p></li>)}</ol>
    </div></section>

    <section className="section-space border-t border-border"><div className="page-container">
      <div className="flex flex-wrap items-end justify-between gap-4"><SectionHeading title={h.departuresTitle} /><Link to="/packages" hash="departures" className="inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline">{h.departuresAll} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link></div>
      <div className="mt-10"><DeparturesList limit={4} /></div>
    </div></section>

    <section className="section-space border-t border-border"><div className="page-container grid gap-12 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.6fr)]">
      <div><SectionHeading title={h.packagesTitle} /><Link to="/packages" className="mt-6 inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline">{h.packagesAll} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link></div>
      <PackageRows packages={packages} compact />
    </div></section>

    <section className="section-space bg-muted/60"><div className="page-container">
      <SectionHeading title={h.stepsTitle} />
      <ol className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">{h.steps.map((step, i) => <li key={step.title} className="border-t border-foreground/15 pt-5"><span className="font-mono text-sm text-muted-foreground"><Ltr>0{i + 1}</Ltr></span><h3 className="mt-2 text-lg font-medium">{step.title}</h3><p className="mt-2 leading-7 text-muted-foreground">{step.text}</p></li>)}</ol>
    </div></section>

    <section className="section-space"><div className="page-container grid items-center gap-12 lg:grid-cols-2">
      <img src={group} srcSet={groupSrcSet} sizes={halfSizes} alt={t.alt.group} width={1600} height={1008} loading="lazy" className="aspect-[4/3] w-full rounded-2xl object-cover" />
      <div><SectionHeading title={h.groupsTitle} text={h.groupsText} /><dl className="mt-8 grid gap-x-8 sm:grid-cols-2">{h.seasons.map((s) => <div key={s.title} className="border-t border-border py-4"><dt className="font-medium">{s.title}</dt><dd className="mt-1 text-muted-foreground">{s.text}</dd></div>)}</dl></div>
    </div></section>

    {h.testimonials.length > 0 && <section className="section-space border-t border-border"><div className="page-container"><SectionHeading title={h.testimonialsTitle} /><div className="mt-10 grid gap-5 md:grid-cols-3">{h.testimonials.map((r, i) => <figure key={i} className="card-surface p-6"><blockquote className="leading-7">{r.quote}</blockquote><figcaption className="mt-5 text-sm"><strong className="font-medium">{r.name}</strong><span className="block text-muted-foreground">{r.place}</span></figcaption></figure>)}</div></div></section>}

    <section className="section-space border-t border-border"><div className="page-container"><div className="flex flex-wrap items-end justify-between gap-4"><SectionHeading title={h.guidesTitle} /><Link to="/guides" className="inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline">{h.guidesAll} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link></div><div className="mt-10"><GuideCards /></div></div></section>

    <section className="section-space border-t border-border"><div className="page-container grid gap-10 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.6fr)]"><SectionHeading title={h.faqTitle} /><Accordion type="single" collapsible className="border-t border-border">{h.faqs.map((f, i) => <AccordionItem key={i} value={`faq-${i}`} className="border-border"><AccordionTrigger className="min-h-14 text-start text-base font-medium">{f.q}</AccordionTrigger><AccordionContent className="text-base leading-7 text-muted-foreground">{f.a}</AccordionContent></AccordionItem>)}</Accordion></div></section>

    <CtaBand />
  </>;
}
