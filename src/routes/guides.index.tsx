import { createFileRoute } from "@tanstack/react-router";
import { CtaBand, PageHeader } from "@/components/site-shell";
import { GuideCards } from "@/components/guide-cards";
import { pageHead } from "@/lib/seo";
import { dicts, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/")({
  head: ({ match }) => pageHead({ path: "/guides", lang: match.context.lang, ...dicts[match.context.lang].seo.guides }),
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
