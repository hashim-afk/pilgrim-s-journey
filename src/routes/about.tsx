import { createFileRoute, Link } from "@tanstack/react-router";
import { madinahSrcSet } from "@/lib/photos";
import { ArrowRight, BadgeCheck, HeartHandshake, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CtaBand, PageHeader, SectionHeading } from "@/components/site-shell";
import { GalleryGrid } from "@/components/gallery";
import { business } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { pageHead } from "@/lib/seo";
import { dicts, fmt, useI18n } from "@/i18n/context";
import madinah from "@/assets/madinah.jpg";

export const Route = createFileRoute("/about")({
  head: ({ match }) => pageHead({ path: "/about", lang: match.context.lang, ...dicts[match.context.lang].seo.about }),
  component: About,
});

const icons = [BadgeCheck, HeartHandshake, MessageCircle];

function About() {
  const { t, l } = useI18n();
  const { gallery } = useContent();
  const a = t.about;
  const [before, after] = a.story2.split("{ceo}");
  return <>
    <PageHeader title={a.title} intro={a.subtitle} image={madinah} imageSrcSet={madinahSrcSet} imageAlt={t.alt.madinah} />
    <section className="section-space"><div className="page-container grid gap-12 lg:grid-cols-[.65fr_1fr]"><SectionHeading eyebrow={a.storyEyebrow} title={a.storyTitle} /><div className="space-y-5 text-base leading-8 text-muted-foreground"><p>{a.story1}</p><p>{before}<strong className="text-foreground">{l(business.chiefExecutive)}</strong>{after}</p><Button asChild variant="navy" size="lg"><Link to="/contact">{t.common.getInTouch} <ArrowRight className="rtl:-scale-x-100" /></Link></Button><p><Link to="/umrah-rawalpindi-islamabad" className=" inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline">{t.local.title} <ArrowRight className="h-4 w-4 shrink-0 rtl:-scale-x-100" /></Link></p></div></div></section>
    <section className="section-space bg-muted/60"><div className="page-container"><SectionHeading eyebrow={a.valuesEyebrow} title={a.valuesTitle} /><div className="mt-9 grid gap-5 md:grid-cols-3">{a.values.map((v, i) => { const Icon = icons[i]; return <div key={v.title} className="card-surface p-7">{Icon && <Icon className="h-[18px] w-[18px] text-muted-foreground" />}<h3 className="mt-4 text-xl font-medium">{v.title}</h3><p className="mt-3 text-sm leading-7 text-muted-foreground">{fmt(v.text, { licence: "\u2066" + business.licence + "\u2069" })}</p></div>; })}</div></div></section>
    {gallery.length > 0 && <section className="section-space"><div className="page-container"><SectionHeading eyebrow={t.gallery.eyebrow} title={t.gallery.title} text={t.gallery.text} /><div className="mt-9"><GalleryGrid /></div></div></section>}
    <CtaBand />
  </>;
}
