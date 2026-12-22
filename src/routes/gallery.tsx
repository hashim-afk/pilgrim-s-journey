import { createFileRoute } from "@tanstack/react-router";
import { CtaBand, PageHeader } from "@/components/site-shell";
import { GalleryGrid } from "@/components/gallery";
import { pageHead } from "@/lib/seo";
import { dicts, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/gallery")({
  head: ({ match }) => pageHead({ path: "/gallery", lang: match.context.lang, ...dicts[match.context.lang].seo.gallery }),
  component: GalleryPage,
});

function GalleryPage() {
  const { t } = useI18n();
  return <>
    <PageHeader title={t.gallery.title} intro={t.gallery.text} />
    <section className="section-space"><div className="page-container"><GalleryGrid /></div></section>
    <CtaBand />
  </>;
}
