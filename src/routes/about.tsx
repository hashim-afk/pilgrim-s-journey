import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, HeartHandshake, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CtaBand, SectionHeading } from "@/components/site-shell";
import { GalleryGrid } from "@/components/gallery";
import { business } from "@/lib/site-data";
import { pageHead } from "@/lib/seo";
import { fmt, useI18n } from "@/i18n/context";
import madinah from "@/assets/madinah.jpg";

export const Route = createFileRoute("/about")({
  head: () => pageHead({
    path: "/about",
    title: "About Karwan-e-Hasnat Travel & Tours | Umrah Agency in Rawalpindi",
    description: "Karwan-e-Hasnat Travel & Tours is a government-licensed (LHR/7826) Umrah and Hajj agency near Midway Centrum, 6th Road, Rawalpindi, run by Safdar Abbasi.",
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
    <section className="relative isolate flex min-h-[380px] items-end overflow-hidden text-primary-foreground md:min-h-[480px]"><img src={madinah} alt={t.alt.madinah} width={1600} height={1008} fetchPriority="high" className="absolute inset-0 -z-20 h-full w-full object-cover" /><div className="hero-shade absolute inset-0 -z-10" /><div className="page-container pb-14 pt-24"><p className="eyebrow text-accent">{a.eyebrow}</p><h1 className="mt-4 max-w-2xl font-display text-4xl md:text-6xl">{a.title}</h1><p className="mt-4 max-w-xl leading-7 text-primary-foreground/90">{a.subtitle}</p></div></section>
    <section className="section-space"><div className="page-container grid gap-12 lg:grid-cols-[.65fr_1fr]"><SectionHeading eyebrow={a.storyEyebrow} title={a.storyTitle} /><div className="space-y-5 text-base leading-8 text-muted-foreground"><p>{a.story1}</p><p>{before}<strong className="text-foreground">{l(business.chiefExecutive)}</strong>{after}</p><Button asChild variant="gold" size="lg"><Link to="/contact">{t.common.getInTouch} <ArrowRight className="rtl:-scale-x-100" /></Link></Button></div></div></section>
    <section className="section-space bg-muted"><div className="page-container"><SectionHeading eyebrow={a.valuesEyebrow} title={a.valuesTitle} /><div className="mt-9 grid gap-5 md:grid-cols-3">{a.values.map((v, i) => { const Icon = icons[i]; return <div key={v.title} className="card-surface p-7">{Icon && <Icon className="h-8 w-8 text-secondary" />}<h3 className="mt-6 font-display text-2xl">{v.title}</h3><p className="mt-3 text-sm leading-7 text-muted-foreground">{fmt(v.text, { licence: "\u2066" + business.licence + "\u2069" })}</p></div>; })}</div></div></section>
    <section className="section-space"><div className="page-container"><SectionHeading eyebrow={t.gallery.eyebrow} title={t.gallery.title} text={t.gallery.text} /><div className="mt-9"><GalleryGrid /></div></div></section>
    <CtaBand />
  </>;
}
