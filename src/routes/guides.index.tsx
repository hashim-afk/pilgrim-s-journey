import { createFileRoute } from "@tanstack/react-router";
import { CtaBand, PageHeader } from "@/components/site-shell";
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
    <PageHeader title={t.guides.title} intro={t.guides.intro} />
    <section className="section-space"><div className="page-container"><GuideCards /></div></section>
    <CtaBand />
  </>;
}
