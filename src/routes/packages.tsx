import { createFileRoute, Link } from "@tanstack/react-router";
import { halfSizes, hotelSrcSet } from "@/lib/photos";
import { ArrowRight, BookOpen, Check, Clock3, CreditCard, Hotel, Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CtaBand, PageHeader, SectionHeading } from "@/components/site-shell";
import { PackageRows } from "@/components/package-rows";
import { PriceLists } from "@/components/price-lists";
import { DeparturesList } from "@/components/departures";
import { CostEstimator } from "@/components/estimator";
import { PackagePosters } from "@/components/gallery";
import { whatsappLink } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { pageHead } from "@/lib/seo";
import { dicts, Ltr, useI18n } from "@/i18n/context";
import hotel from "@/assets/hotel.jpg";

export const Route = createFileRoute("/packages")({
  head: ({ match }) => pageHead({ path: "/packages", lang: match.context.lang, ...dicts[match.context.lang].seo.packages }),
  component: Packages,
});

const guideLink = "inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline";
const itineraryIcons = [Plane, Clock3, Hotel, Plane];

function Packages() {
  const { t } = useI18n();
  const { packages, estimator } = useContent();
  // Without a single saved rate the tool can't show a figure, so it stays hidden; the price lists above answer the question.
  const hasRates = Object.values(estimator.baseRates ?? {}).some((r) => typeof r === "number" && r > 0);
  const p = t.packages;
  return <>
    <PageHeader title={p.title} intro={p.intro} />

    <PriceLists />

    <section className="section-space border-t border-border"><div className="page-container">
      <PackageRows packages={packages} />
      <Link to="/contact" hash="how-to-pay" className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"><CreditCard className="h-4 w-4" /> {p.payLink} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></Link>
    </div></section>

    <PackagePosters />

    <section id="departures" className="section-space scroll-mt-20 border-t border-border"><div className="page-container"><SectionHeading eyebrow={p.departuresEyebrow} title={p.departuresTitle} text={p.departuresText} /><div className="mt-10"><DeparturesList /></div></div></section>

    {hasRates && <section id="estimator" className="section-space scroll-mt-20 border-t border-border"><div className="page-container"><SectionHeading eyebrow={t.estimator.eyebrow} title={t.estimator.title} text={t.estimator.text} /><div className="mt-9"><CostEstimator /></div></div></section>}

    <section className="section-space bg-muted/60"><div className="page-container"><SectionHeading eyebrow={p.itineraryEyebrow} title={p.itineraryTitle} /><ol className="mt-10 grid gap-6 sm:grid-cols-2 md:grid-cols-4">{p.itinerary.map((s, i) => { const Icon = itineraryIcons[i]; return <li key={s.title} className="border-t border-foreground/15 pt-5"><div className="flex items-center justify-between"><span className="font-mono text-sm text-muted-foreground"><Ltr>0{i + 1}</Ltr></span>{Icon && <Icon className={`h-[18px] w-[18px] text-muted-foreground rtl:-scale-x-100 ${i === 3 ? "-scale-x-100 rtl:scale-x-100" : ""}`} />}</div><h3 className="mt-3 text-lg font-medium">{s.title}</h3><p className="mt-2 leading-7 text-muted-foreground">{s.text}</p></li>; })}</ol></div></section>

    <section className="section-space"><div className="page-container grid items-center gap-10 lg:grid-cols-2"><div><SectionHeading eyebrow={p.hotelEyebrow} title={p.hotelTitle} text={p.hotelText} /><div className="mt-8 space-y-5">{p.hotels.map((d) => <div key={d.title} className="border-t border-border pt-4"><h3 className="text-lg font-medium">{d.title}</h3><p className="mt-1 text-muted-foreground">{d.text}</p></div>)}</div></div><img src={hotel} srcSet={hotelSrcSet} sizes={halfSizes} alt={t.alt.hotel} width={1600} height={1008} loading="lazy" className="aspect-[4/3] w-full rounded-2xl object-cover" /></div></section>

    <section className="section-space border-t border-border"><div className="page-container grid gap-12 lg:grid-cols-2"><div><h2 className="display-lg">{p.docsTitle}</h2><ul className="mt-6 space-y-4">{p.docs.map((d) => <li key={d} className="flex items-center gap-3"><Check className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />{d}</li>)}</ul><ul className="mt-6"><li><Link to="/guides/umrah-visa-from-pakistan" className={guideLink}><BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" /> {t.guides.items.visa.title}</Link></li><li><Link to="/guides/umrah-packing-list" className={guideLink}><BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" /> {t.guides.items.packing.title}</Link></li><li><Link to="/guides/umrah-step-by-step" className={guideLink}><BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" /> {t.guides.items.stepByStep.title}</Link></li></ul></div><div className="border-t border-border pt-8 lg:border-s lg:border-t-0 lg:ps-12 lg:pt-0"><h2 className="display-lg">{p.hajjEyebrow}</h2><p className="mt-2 text-lg font-medium">{p.hajjTitle}</p><p className="mt-5 leading-8 text-muted-foreground">{p.hajjText}</p><Button asChild variant="quiet" className="mt-6"><a href={whatsappLink(t.wa.hajj)} target="_blank" rel="noreferrer">{p.hajjButton} <ArrowRight className="rtl:-scale-x-100" /></a></Button></div></div></section>
    <CtaBand />
  </>;
}

