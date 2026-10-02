// OWNER: have this guide's content (src/i18n/en.ts + ur.ts → guides.items.elderly) checked before relying on it.
import { createFileRoute } from "@tanstack/react-router";
import { GuideLayout, GuideSections, guideHead } from "@/components/guide-layout";
import { en } from "@/i18n/en";
import { useI18n } from "@/i18n/context";

export const Route = createFileRoute("/guides/umrah-with-elderly-parents")({
  head: () => guideHead({ path: "/guides/umrah-with-elderly-parents", title: en.guides.items.elderly.title, description: en.guides.items.elderly.description }),
  component: Page,
});

function Page() {
  const g = useI18n().t.guides.items.elderly;
  return <GuideLayout title={g.title} intro={g.intro} toc={g.sections}><GuideSections sections={g.sections} /></GuideLayout>;
}
