// OWNER: have this guide's content (src/i18n/en.ts + ur.ts → guides.items.stepByStep) checked by a scholar.
import { createFileRoute } from "@tanstack/react-router";
import { GuideLayout, GuideSections, guideHead } from "@/components/guide-layout";
import { dicts, useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/umrah-step-by-step")({
  head: ({ match }) => {
    const { lang } = match.context;
    const { title, description } = dicts[lang].guides.items.stepByStep;
    return guideHead({ path: "/guides/umrah-step-by-step", lang, title, description });
  },
  component: Page,
});

function Page() {
  const g = useI18n().t.guides.items.stepByStep;
  return <GuideLayout guide="stepByStep" title={g.title} intro={g.intro} toc={g.sections}><GuideSections sections={g.sections} /></GuideLayout>;
}
