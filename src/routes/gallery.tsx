import { createFileRoute } from "@tanstack/react-router";
import { CtaBand, PageHeader } from "@/components/site-shell";
import { GalleryGrid } from "@/components/gallery";
import { pageHead } from "@/lib/seo";
import { useI18n } from "@/i18n/context";

export const Route = createFileRoute("/gallery")({
  head: () => pageHead({
    path: "/gallery",
    title: "Our Umrah Groups Gallery | Karwan-e-Hasnat Travel & Tours",
    description: "Photos from Karwan-e-Hasnat Travel & Tours Umrah groups in Makkah and Madinah.",
  }),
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
