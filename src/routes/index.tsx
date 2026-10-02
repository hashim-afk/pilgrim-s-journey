import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, BookOpen, CalendarDays, Check, FileCheck2, Hotel, MessageCircle, Plane, Quote, Route as RouteIcon, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { CtaBand, SectionHeading } from "@/components/site-shell";
import { DeparturesList } from "@/components/departures";
import { business, packages, packageWhatsApp } from "@/lib/site-data";
import { pageHead } from "@/lib/seo";
import { Ltr, useI18n } from "@/i18n/context";
import hero from "@/assets/haram-hero.jpg";
import group from "@/assets/group-departure.jpg";

export const Route = createFileRoute("/")({
  head: () => pageHead({
    path: "/",
    title: "Umrah Packages from Rawalpindi | Karwan-e-Hasnat Travel & Tours",
    description: "Licensed Umrah and Hajj travel agency in Rawalpindi. Visa, flights, hotels near the Haram, transport and guided ziyarat. Enquire about group departures.",
    ogTitle: "Umrah Packages from Rawalpindi | Karwan-e-Hasnat",
    ogDescription: "Plan your Umrah with a licensed Rawalpindi agency. Flights, hotels, visa and group travel arranged from start to finish.",
  }),
  component: Home,
});

const serviceIcons = [FileCheck2, Plane, Hotel, RouteIcon];

export function GuideCards() {
  const { t } = useI18n();
  const g = t.guides.items;
  const cards = [
    { to: "/guides/umrah-step-by-step" as const, ...g.stepByStep },
    { to: "/guides/umrah-packing-list" as const, ...g.packing },
    { to: "/guides/umrah-with-elderly-parents" as const, ...g.elderly },
  ];
  return <div className="grid gap-5 md:grid-cols-3">{cards.map((c) => (
    <Link key={c.to} to={c.to} className="card-surface group flex flex-col p-6 transition-colors hover:border-accent">
      <BookOpen className="h-7 w-7 text-secondary" />
      <h3 className="mt-5 font-display text-xl">{c.title}</h3>
      <p className="mt-3 flex-1 text-sm leading-7 text-muted-foreground">{c.intro}</p>
      <span className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-primary group-hover:text-secondary">{t.common.readMore} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></span>
    </Link>
  ))}</div>;
}

function Home() {
  const { t, l, lang } = useI18n();
  const h = t.home;
  return <>
    <section className="relative isolate flex min-h-[600px] items-center overflow-hidden text-primary-foreground md:min-h-[680px]">
      <img src={hero} alt={t.alt.hero} width={1920} height={1088} fetchPriority="high" className="absolute inset-0 -z-20 h-full w-full object-cover object-[58%_center]" />
      <div className="hero-shade absolute inset-0 -z-10" />
      <div className="page-container py-16 md:py-20"><div className="max-w-2xl">
        {lang === "en" && <><p className="font-urdu text-xl leading-loose text-accent" lang="ur" dir="rtl">{h.urduLine}</p><div className="mt-5 h-px w-12 bg-accent" /></>}
        <h1 className="mt-7 font-display text-4xl leading-[1.16] sm:text-5xl md:text-[4.2rem]">{h.title}</h1>
        <p className="mt-6 max-w-xl text-base leading-8 text-primary-foreground/90 md:text-lg">{h.subtitle}</p>
        <div className="mt-9 flex flex-wrap gap-3"><Button asChild variant="gold" size="lg"><Link to="/packages">{t.common.seePackages} <ArrowRight className="rtl:-scale-x-100" /></Link></Button><Button asChild variant="heroOutline" size="lg"><a href={business.whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle /> {t.contact.whatsapp} <Ltr>{business.whatsapp[0]}</Ltr></a></Button></div>
        <p className="mt-9 inline-flex items-center gap-2 text-sm font-semibold text-primary-foreground/90"><BadgeCheck className="h-5 w-5 text-accent" /> {t.common.licence} <Ltr>{business.licence}</Ltr></p>
      </div></div>
    </section>

    <section className="border-b border-border bg-card"><div className="page-container grid gap-5 py-6 text-sm md:grid-cols-3 md:gap-8">
      <div className="flex items-center gap-3"><ShieldCheck className="h-6 w-6 shrink-0 text-accent" /><span><strong className="block text-primary">{h.trustLicensed}</strong><span className="text-muted-foreground">{h.trustLicence} <Ltr>{business.licence}</Ltr></span></span></div>
      <div className="flex items-center gap-3"><Plane className="h-6 w-6 shrink-0 text-accent rtl:-scale-x-100" /><span><strong className="block text-primary">{h.trustAirlines}</strong><Ltr className="text-muted-foreground">{business.airlines.join(" · ")}</Ltr></span></div>
      <div className="flex items-center gap-3"><CalendarDays className="h-6 w-6 shrink-0 text-accent" /><span><strong className="block text-primary">{h.trustGroups}</strong><span className="text-muted-foreground">{h.trustGroupsText}</span></span></div>
    </div></section>

    <section className="section-space"><div className="page-container"><SectionHeading eyebrow={h.servicesEyebrow} title={h.servicesTitle} text={h.servicesText} /><div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{h.services.map((s, i) => { const Icon = serviceIcons[i]; return <div key={s.title} className="card-surface p-6"><span className="inline-flex h-12 w-12 items-center justify-center rounded-md bg-secondary/10 text-secondary"><Icon className="h-6 w-6" /></span><h3 className="mt-6 font-display text-xl">{s.title}</h3><p className="mt-3 text-sm leading-7 text-muted-foreground">{s.text}</p></div>; })}</div></div></section>

    <section className="section-space bg-muted"><div className="page-container"><SectionHeading eyebrow={h.stepsEyebrow} title={h.stepsTitle} /><ol className="mt-10 grid gap-8 sm:grid-cols-2 md:grid-cols-4">{h.steps.map((step, i) => <li key={step.title} className="border-t border-border pt-5"><span className="font-display text-3xl text-accent"><Ltr>0{i + 1}</Ltr></span><h3 className="mt-4 font-display text-xl">{step.title}</h3><p className="mt-3 text-sm leading-7 text-muted-foreground">{step.text}</p></li>)}</ol></div></section>

    <section className="section-space"><div className="page-container"><div className="flex flex-wrap items-end justify-between gap-4"><SectionHeading eyebrow={h.packagesEyebrow} title={h.packagesTitle} /><Link to="/packages" className="inline-flex min-h-11 items-center gap-2 font-bold text-primary hover:text-secondary">{h.packagesAll} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link></div><div className="mt-9 grid gap-5 md:grid-cols-3">{packages.map((item) => <div key={item.id} className={`card-surface flex flex-col p-7 ${item.featured ? "border-accent" : ""}`}><div className="min-h-7">{item.badge && <span className="rounded-sm bg-accent px-3 py-1 text-xs font-bold text-accent-foreground">{l(item.badge)}</span>}</div><p className="mt-5 text-xs font-bold text-secondary">{l(item.duration)}</p><h3 className="mt-2 font-display text-2xl">{l(item.name)}</h3><p className="mt-3 text-sm text-muted-foreground">{l(item.price)}</p><ul className="mt-6 flex-1 space-y-3 border-t border-border pt-6">{item.features.slice(0, 3).map((f) => <li key={f.en} className="flex gap-2 text-sm leading-6"><Check className="mt-1 h-4 w-4 shrink-0 text-success" />{l(f)}</li>)}</ul><Button asChild variant={item.featured ? "gold" : "navy"} className="mt-7 w-full"><a href={packageWhatsApp(item.name.en)} target="_blank" rel="noreferrer"><MessageCircle /> {t.packages.enquire}</a></Button></div>)}</div></div></section>

    <section className="section-space bg-muted"><div className="page-container"><div className="flex flex-wrap items-end justify-between gap-4"><SectionHeading eyebrow={h.departuresEyebrow} title={h.departuresTitle} /><Link to="/packages" hash="departures" className="inline-flex min-h-11 items-center gap-2 font-bold text-primary hover:text-secondary">{h.departuresAll} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link></div><div className="mt-9"><DeparturesList limit={3} /></div></div></section>

    <section className="section-space"><div className="page-container grid items-center gap-10 lg:grid-cols-2"><img src={group} alt={t.alt.group} width={1600} height={1008} loading="lazy" className="aspect-[4/3] w-full rounded-md object-cover" /><div><SectionHeading eyebrow={h.groupsEyebrow} title={h.groupsTitle} text={h.groupsText} /><div className="mt-8 grid gap-4 sm:grid-cols-2">{h.seasons.map((s) => <div key={s.title} className="border-s-2 border-accent ps-4"><h3 className="font-display text-lg">{s.title}</h3><p className="mt-1 text-sm text-muted-foreground">{s.text}</p></div>)}</div></div></div></section>

    <section className="section-space bg-muted"><div className="page-container"><SectionHeading eyebrow={h.testimonialsEyebrow} title={h.testimonialsTitle} /><p className="mt-3 text-sm font-semibold text-primary">{h.testimonialsNote}</p><div className="mt-9 grid gap-5 md:grid-cols-3">{h.testimonials.map((r, i) => <figure key={i} className="card-surface border-dashed p-6"><div className="flex items-center justify-between"><Quote className="h-7 w-7 text-accent rtl:-scale-x-100" /><span className="rounded-sm border border-border px-2 py-0.5 text-xs font-bold text-muted-foreground">{h.sampleBadge}</span></div><blockquote className="mt-4 leading-7 text-foreground/85">{r.quote}</blockquote><figcaption className="mt-5 text-sm"><strong>{r.name}</strong> · <span className="text-muted-foreground">{r.place}</span></figcaption></figure>)}</div></div></section>

    <section className="section-space"><div className="page-container"><div className="flex flex-wrap items-end justify-between gap-4"><SectionHeading eyebrow={h.guidesEyebrow} title={h.guidesTitle} /><Link to="/guides" className="inline-flex min-h-11 items-center gap-2 font-bold text-primary hover:text-secondary">{h.guidesAll} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link></div><div className="mt-9"><GuideCards /></div></div></section>

    <section className="section-space bg-muted"><div className="page-container grid gap-10 lg:grid-cols-[.7fr_1fr]"><SectionHeading eyebrow={h.faqEyebrow} title={h.faqTitle} /><Accordion type="single" collapsible className="card-surface px-6">{h.faqs.map((f, i) => <AccordionItem key={i} value={`faq-${i}`}><AccordionTrigger className="min-h-14 text-start text-base font-bold">{f.q}</AccordionTrigger><AccordionContent className="text-base leading-7 text-muted-foreground">{f.a}</AccordionContent></AccordionItem>)}</Accordion></div></section>

    <CtaBand />
  </>;
}
