import { createFileRoute } from "@tanstack/react-router";
import { CtaBand } from "@/components/site-shell";
import { GuideCards } from "@/components/guide-cards";
import { pageHead } from "@/lib/seo";
import { useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/")({
  head: () => pageHead({
    path: "/guides",
    title: "Umrah Guides for Pakistani Pilgrims | Karwan-e-Hasnat",
    description: "Free Umrah guides for pilgrims from Pakistan: how to perform Umrah step by step, a packing checklist, and Umrah with elderly parents.",
  }),
  component: GuidesIndex,
});

function GuidesIndex() {
  const { t } = useI18n();
  return <>
    <section className="bg-primary text-primary-foreground"><div className="page-container py-16 md:py-20"><p className="eyebrow text-accent">{t.guides.eyebrow}</p><h1 className="mt-4 max-w-3xl font-display text-4xl md:text-6xl">{t.guides.title}</h1><p className="mt-5 max-w-2xl leading-8 text-primary-foreground/80">{t.guides.intro}</p></div></section>
    <section className="section-space"><div className="page-container"><GuideCards /></div></section>
    <CtaBand />
  </>;
}
