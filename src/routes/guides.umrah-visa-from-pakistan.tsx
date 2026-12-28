// OWNER: visa rules change. Recheck this guide (src/i18n/en.ts + ur.ts → guides.items.visa) and its "checked" date each season.
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { GuideLayout, GuideSections, guideHead } from "@/components/guide-layout";
import { umrahSeason } from "@/lib/site-data";
import { seasonPhase } from "@/lib/umrah-season";
import { dicts, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/umrah-visa-from-pakistan")({
  head: ({ match }) => {
    const { lang } = match.context;
    const { title, description } = dicts[lang].guides.items.visa;
    return guideHead({ path: "/guides/umrah-visa-from-pakistan", lang, title, description });
  },
  component: Page,
});

const moreLink =
  "mt-4 inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline";
const arrow = <ArrowRight className="h-4 w-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" />;

/** The three dates, then what they mean today: the text changes by itself as each date passes. */
function SeasonDates() {
  const { t, lang } = useI18n();
  const s = t.guides.items.visa.season;
  const day = (iso: string) =>
    new Date(`${iso}T00:00:00Z`)
      .toLocaleDateString(lang === "ur" ? "ur-PK-u-nu-latn" : "en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
      .replace("،", "");
  return (
    <>
      <table className="mt-6 w-full border-t border-border text-start">
        <caption className="sr-only">{s.caption}</caption>
        <tbody>
          {(["lastVisa", "lastEntry", "lastExit"] as const).map((k) => (
            <tr key={k} className="border-b border-border">
              <th
                scope="row"
                className="py-3 pe-4 text-start font-normal leading-7 text-foreground/85"
              >
                {s.rows[k]}
              </th>
              <td className="whitespace-nowrap py-3 text-end font-medium">{day(umrahSeason[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {s[seasonPhase()].map((p) => (
        <p key={p} className="mt-4 leading-8 text-foreground/85">
          {p}
        </p>
      ))}
      <Link to="/packages" className={moreLink}>
        {t.guides.nextPackages} {arrow}
      </Link>
    </>
  );
}

function Page() {
  const { t } = useI18n();
  const g = t.guides.items.visa;
  // To add a video to a section later, add it here under that section's id.
  const extra = {
    "last-dates": <SeasonDates />,
    vaccination: (
      <Link to="/guides/umrah-packing-list" className={moreLink}>
        {t.guides.items.packing.title} {arrow}
      </Link>
    ),
  };
  return (
    <GuideLayout guide="visa" title={g.title} intro={g.intro} note={g.note} toc={g.sections}>
      <p className="mb-8 text-sm leading-6 text-muted-foreground">{g.checked}</p>
      <GuideSections sections={g.sections} extra={extra} />
    </GuideLayout>
  );
}
