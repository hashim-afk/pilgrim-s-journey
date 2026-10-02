// OWNER: have this guide's content (src/i18n/en.ts + ur.ts → guides.items.stepByStep) checked by a scholar.
import { createFileRoute } from "@tanstack/react-router";
import { GuideLayout, GuideSections, guideHead } from "@/components/guide-layout";
import { en } from "@/i18n/en";
import { useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/umrah-step-by-step")({
  head: () => guideHead({ path: "/guides/umrah-step-by-step", title: en.guides.items.stepByStep.title, description: en.guides.items.stepByStep.description }),
  component: Page,
});

function Page() {
  const g = useI18n().t.guides.items.stepByStep;
  return <GuideLayout title={g.title} intro={g.intro} toc={g.sections}><GuideSections sections={g.sections} /></GuideLayout>;
}
