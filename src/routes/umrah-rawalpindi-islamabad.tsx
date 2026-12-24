import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GuideSections } from "@/components/guide-layout";
import { CtaBand, PageHeader } from "@/components/site-shell";
import { business } from "@/lib/site-data";
import { pageHead } from "@/lib/seo";
import { lowestWithTicket, pkr } from "@/lib/price-lists";
import { dicts, fmt, useI18n } from "@/i18n/context";

// One page for the cities near the office, so people searching from there find something useful. Keep it one page:
// Google treats a near-copy per city as spam ("doorway abuse").
export const Route = createFileRoute("/umrah-rawalpindi-islamabad")({
  head: ({ match }) => {
    const { lang } = match.context;
    const { seoTitle, description } = dicts[lang].local;
    return pageHead({ path: "/umrah-rawalpindi-islamabad", lang, title: seoTitle, description });
  },
  component: LocalPage,
});

function LocalPage() {
  const { t, l } = useI18n();
  const p = t.local;
  const from = lowestWithTicket();
  return (
    <>
      <PageHeader title={p.title} intro={p.intro} />
      <section className="section-space">
        <div className="page-container">
          <div className="max-w-3xl">
            <GuideSections sections={p.sections} />
            {from && <p className="mb-8 text-lg leading-8">{fmt(t.packages.prices.localLine, { d15: pkr(from.d15, t), d21: pkr(from.d21, t) })}</p>}
            <address className="border-t border-border pt-8 not-italic leading-8">
              {l(business.office)}
            </address>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button asChild variant="navy" size="lg">
                <a href={business.directions} target="_blank" rel="noreferrer">
                  <MapPin /> {t.contact.directions}
                </a>
              </Button>
              <Button
                asChild
                variant="quiet"
                size="lg"
                className="h-auto min-h-12 whitespace-normal py-2"
              >
                <Link to="/packages">
                  {p.packagesLink} <ArrowRight className="rtl:-scale-x-100" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
      <CtaBand />
    </>
  );
}
