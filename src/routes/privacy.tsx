import { createFileRoute } from "@tanstack/react-router";
import { MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GuideSections } from "@/components/guide-layout";
import { PageHeader } from "@/components/site-shell";
import { business } from "@/lib/site-data";
import { pageHead } from "@/lib/seo";
import { dicts, Ltr, useI18n } from "@/i18n/context";

// OWNER: this page describes what the site does today. Update it (src/i18n/en.ts + ur.ts → privacy) when you add
// visitor analytics, change where enquiries are stored, or let more people sign in to the admin.
export const Route = createFileRoute("/privacy")({
  head: ({ match }) => {
    const { lang } = match.context;
    const { privacy, brand } = dicts[lang];
    return pageHead({
      path: "/privacy",
      lang,
      title: `${privacy.title} | ${brand.name} ${brand.tagline}`,
      description: privacy.description,
    });
  },
  component: Privacy,
});

function Privacy() {
  const { t, l } = useI18n();
  const p = t.privacy;
  return (
    <>
      <PageHeader title={p.title} intro={p.intro} />
      <section className="section-space">
        <div className="page-container">
          <div className="max-w-3xl">
            <GuideSections sections={p.sections} />
            <section id="contact" className="scroll-mt-28 border-t border-border py-8">
              <h2 className="font-display text-2xl md:text-3xl">{p.contactTitle}</h2>
              <p className="mt-4 leading-8 text-foreground/85">{p.contactText}</p>
              <address className="mt-4 not-italic leading-8 text-foreground/85">
                {l(business.office)}
                <br />
                <a
                  className="break-all underline underline-offset-4"
                  href={`mailto:${business.email}`}
                >
                  <Ltr>{business.email}</Ltr>
                </a>
              </address>
              <div className="mt-5 flex flex-wrap gap-3">
                <Button asChild variant="navy" size="lg">
                  <a href={business.whatsappUrl} target="_blank" rel="noreferrer">
                    <MessageCircle /> {t.common.whatsappUs}
                  </a>
                </Button>
                <Button asChild variant="quiet" size="lg">
                  <a href={`tel:${business.phone.replaceAll("-", "")}`}>
                    <Phone /> {t.common.call} <Ltr>{business.phone}</Ltr>
                  </a>
                </Button>
              </div>
            </section>
            <p className="text-sm text-muted-foreground">{p.updated}</p>
          </div>
        </div>
      </section>
    </>
  );
}
