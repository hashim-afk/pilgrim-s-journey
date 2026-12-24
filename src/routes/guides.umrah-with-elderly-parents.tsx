// OWNER: have this guide's content (src/i18n/en.ts + ur.ts → guides.items.elderly) checked before relying on it.
import { createFileRoute } from "@tanstack/react-router";
import { ClosestHotels, GuideLayout, GuideSections, guideHead } from "@/components/guide-layout";
import { dicts, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/umrah-with-elderly-parents")({
  head: ({ match }) => {
    const { lang } = match.context;
    const { title, description } = dicts[lang].guides.items.elderly;
    return guideHead({ path: "/guides/umrah-with-elderly-parents", lang, title, description });
  },
  component: Page,
});

function Page() {
  const g = useI18n().t.guides.items.elderly;
  return <GuideLayout guide="elderly" title={g.title} intro={g.intro} toc={g.sections}><GuideSections sections={g.sections} extra={{ hotel: <ClosestHotels /> }} /></GuideLayout>;
}
