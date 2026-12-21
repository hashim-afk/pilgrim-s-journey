import { createFileRoute, Link } from "@tanstack/react-router";
import { madinahSrcSet } from "@/lib/photos";
import { ArrowRight, BadgeCheck, HeartHandshake, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CtaBand, PageHeader, SectionHeading } from "@/components/site-shell";
import { GalleryGrid } from "@/components/gallery";
import { business } from "@/lib/site-data";
import { pageHead } from "@/lib/seo";
import { fmt, useI18n } from "@/i18n/context";
import madinah from "@/assets/madinah.jpg";

export const Route = createFileRoute("/about")({
  head: () => pageHead({
    path: "/about",
    title: "About Karwan-e-Hasnat Travel & Tours | Umrah Agency in Rawalpindi",
    description: "Government-licensed (LHR/7826) Umrah and Hajj agency on 6th Road, Rawalpindi, run by Safdar Abbasi. More than 15 years and 5,000+ pilgrims served.",
    ogTitle: "About Karwan-e-Hasnat Travel & Tours",
    ogDescription: "A licensed Rawalpindi agency supporting families and groups on their pilgrimage journey.",
  }),
  component: About,
});

const icons = [BadgeCheck, HeartHandshake, MessageCircle];

function About() {
  const { t, l } = useI18n();
  const a = t.about;
  const [before, after] = a.story2.split("{ceo}");
  return <>
    <PageHeader title={a.title} intro={a.subtitle} image={madinah} imageSrcSet={madinahSrcSet} imageAlt={t.alt.madinah} />
    <section className="section-space"><div className="page-container grid gap-12 lg:grid-cols-[.65fr_1fr]"><SectionHeading eyebrow={a.storyEyebrow} title={a.storyTitle} /><div className="space-y-5 text-base leading-8 text-muted-foreground"><p>{a.story1}</p><p>{before}<strong className="text-foreground">{l(business.chiefExecutive)}</strong>{after}</p><Button asChild variant="navy" size="lg"><Link to="/contact">{t.common.getInTouch} <ArrowRight className="rtl:-scale-x-100" /></Link></Button></div></div></section>
    <section className="section-space bg-muted/60"><div className="page-container"><SectionHeading eyebrow={a.valuesEyebrow} title={a.valuesTitle} /><div className="mt-9 grid gap-5 md:grid-cols-3">{a.values.map((v, i) => { const Icon = icons[i]; return <div key={v.title} className="card-surface p-7">{Icon && <Icon className="h-[18px] w-[18px] text-muted-foreground" />}<h3 className="mt-4 text-xl font-medium">{v.title}</h3><p className="mt-3 text-sm leading-7 text-muted-foreground">{fmt(v.text, { licence: "\u2066" + business.licence + "\u2069" })}</p></div>; })}</div></div></section>
    <section className="section-space"><div className="page-container"><SectionHeading eyebrow={t.gallery.eyebrow} title={t.gallery.title} text={t.gallery.text} /><div className="mt-9"><GalleryGrid /></div></div></section>
    <CtaBand />
  </>;
}
