import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check, Clock3, CreditCard, FileText, Hotel, MessageCircle, Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CtaBand, SectionHeading } from "@/components/site-shell";
import { DeparturesList } from "@/components/departures";
import { CostEstimator } from "@/components/estimator";
import { PackagesGallery } from "@/components/gallery";
import { packageWhatsApp, whatsappLink } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { pageHead } from "@/lib/seo";
import { Ltr, useI18n } from "@/i18n/context";
import hotel from "@/assets/hotel.jpg";

export const Route = createFileRoute("/packages")({
  head: () => pageHead({
    path: "/packages",
    title: "15 & 21 Day Umrah Packages from Rawalpindi | Karwan-e-Hasnat",
    description: "15-day, 21-day and private family Umrah packages from Rawalpindi and Islamabad, upcoming group dates for Ramadan, Shawwal and winter, and a cost estimator.",
    ogTitle: "Umrah Packages | Karwan-e-Hasnat",
    ogDescription: "Compare Standard, Extended and Family Umrah packages, see upcoming departures and request a current quote.",
  }),
  component: Packages,
});

const itineraryIcons = [Plane, Clock3, Hotel, Plane];

function Packages() {
  const { t, l } = useI18n();
  const { packages } = useContent();
  const p = t.packages;
  return <>
    <section className="bg-primary text-primary-foreground"><div className="page-container py-16 md:py-24"><p className="eyebrow text-accent">{p.eyebrow}</p><h1 className="mt-4 max-w-3xl font-display text-4xl md:text-6xl">{p.title}</h1><p className="mt-5 max-w-2xl leading-8 text-primary-foreground/80">{p.intro}</p></div></section>

    <section className="section-space"><div className="page-container"><div className="grid gap-5 md:grid-cols-3">{packages.map((item) => <div key={item.id} className={`card-surface relative flex flex-col p-7 md:p-8 ${item.featured ? "border-2 border-accent" : ""}`}><div className="min-h-7">{item.badge && <span className="rounded-sm bg-accent px-3 py-1 text-xs font-bold text-accent-foreground">{l(item.badge)}</span>}</div><p className="mt-6 text-xs font-bold text-secondary">{l(item.duration)}</p><h2 className="mt-2 font-display text-2xl leading-snug">{l(item.name)}</h2><p className="mt-4 font-semibold text-primary">{l(item.price)}</p><div className="my-6 h-px bg-border" /><ul className="flex-1 space-y-4">{item.features.map((f, fi) => <li key={fi} className="flex gap-3 text-sm leading-6"><Check className="mt-1 h-4 w-4 shrink-0 text-success" />{l(f)}</li>)}</ul><Button asChild variant={item.featured ? "gold" : "navy"} className="mt-9 w-full"><a href={packageWhatsApp(item.name.en)} target="_blank" rel="noreferrer"><MessageCircle /> {p.enquire}</a></Button></div>)}</div>
      <Link to="/contact" hash="how-to-pay" className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-primary hover:text-secondary"><CreditCard className="h-4 w-4" /> {p.payLink} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link>
    </div></section>

    <PackagesGallery />

    <section id="departures" className="section-space scroll-mt-20 bg-muted"><div className="page-container"><SectionHeading eyebrow={p.departuresEyebrow} title={p.departuresTitle} text={p.departuresText} /><div className="mt-9"><DeparturesList /></div></div></section>

    <section id="estimator" className="section-space scroll-mt-20"><div className="page-container"><SectionHeading eyebrow={t.estimator.eyebrow} title={t.estimator.title} text={t.estimator.text} /><div className="mt-9"><CostEstimator /></div></div></section>

    <section className="section-space bg-muted"><div className="page-container"><SectionHeading eyebrow={p.itineraryEyebrow} title={p.itineraryTitle} /><ol className="mt-10 grid gap-6 sm:grid-cols-2 md:grid-cols-4">{p.itinerary.map((s, i) => { const Icon = itineraryIcons[i]; return <li key={s.title} className="border-t-2 border-accent pt-5"><div className="flex items-center justify-between"><span className="font-display text-2xl text-accent"><Ltr>0{i + 1}</Ltr></span>{Icon && <Icon className={`h-5 w-5 text-secondary rtl:-scale-x-100 ${i === 3 ? "-scale-x-100 rtl:scale-x-100" : ""}`} />}</div><h3 className="mt-5 font-display text-xl">{s.title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{s.text}</p></li>; })}</ol></div></section>

    <section className="section-space"><div className="page-container grid items-center gap-10 lg:grid-cols-2"><div><SectionHeading eyebrow={p.hotelEyebrow} title={p.hotelTitle} text={p.hotelText} /><div className="mt-8 space-y-5">{p.hotels.map((d) => <div key={d.title} className="border-s-2 border-accent ps-5"><h3 className="font-display text-xl">{d.title}</h3><p className="mt-1 text-sm text-muted-foreground">{d.text}</p></div>)}</div></div><img src={hotel} alt={t.alt.hotel} width={1600} height={1008} loading="lazy" className="aspect-[4/3] w-full rounded-md object-cover" /></div></section>

    <section className="section-space bg-muted"><div className="page-container grid gap-12 lg:grid-cols-2"><div><FileText className="h-8 w-8 text-secondary" /><h2 className="mt-4 font-display text-3xl">{p.docsTitle}</h2><ul className="mt-6 space-y-4">{p.docs.map((d) => <li key={d} className="flex items-center gap-3"><Check className="h-5 w-5 shrink-0 text-success" />{d}</li>)}</ul></div><div className="border-t border-border pt-8 lg:border-s lg:border-t-0 lg:ps-12 lg:pt-0"><p className="eyebrow text-secondary">{p.hajjEyebrow}</p><h2 className="mt-3 font-display text-3xl">{p.hajjTitle}</h2><p className="mt-5 leading-8 text-muted-foreground">{p.hajjText}</p><Button asChild variant="outline" className="mt-6"><a href={whatsappLink("Assalam-o-Alaikum, I would like guidance on Hajj registration.")} target="_blank" rel="noreferrer">{p.hajjButton} <ArrowRight className="rtl:-scale-x-100" /></a></Button></div></div></section>
    <CtaBand />
  </>;
}

