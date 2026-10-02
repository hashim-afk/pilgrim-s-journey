import { createFileRoute } from "@tanstack/react-router";
import { CtaBand } from "@/components/site-shell";
import { GalleryGrid } from "@/components/gallery";
import { pageHead } from "@/lib/seo";
import { useI18n } from "@/i18n/context";

export const Route = createFileRoute("/gallery")({
  head: () => pageHead({
    path: "/gallery",
    title: "Our Umrah Groups Gallery | Karwan-e-Hasnat Travel & Tours",
    description: "Photos from Karwan-e-Hasnat Umrah groups travelling from Rawalpindi to Makkah and Madinah.",
  }),
  component: GalleryPage,
});

function GalleryPage() {
  const { t } = useI18n();
  return <>
    <section className="bg-primary text-primary-foreground"><div className="page-container py-16 md:py-20"><p className="eyebrow text-accent">{t.gallery.eyebrow}</p><h1 className="mt-4 font-display text-4xl md:text-6xl">{t.gallery.title}</h1><p className="mt-5 max-w-2xl leading-8 text-primary-foreground/80">{t.gallery.text}</p></div></section>
    <section className="section-space"><div className="page-container"><GalleryGrid /></div></section>
    <CtaBand />
  </>;
}
