import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen } from "lucide-react";
import { useI18n } from "@/i18n/context";

export function GuideCards() {
  const { t } = useI18n();
  const g = t.guides.items;
  const cards = [
    { to: "/guides/umrah-step-by-step" as const, ...g.stepByStep },
    { to: "/guides/umrah-packing-list" as const, ...g.packing },
    { to: "/guides/umrah-with-elderly-parents" as const, ...g.elderly },
  ];
  return <div className="grid gap-5 md:grid-cols-3">{cards.map((c) => (
    <Link key={c.to} to={c.to} className="card-surface group flex flex-col p-6 transition-colors hover:border-accent">
      <BookOpen className="h-7 w-7 text-secondary" />
      <h3 className="mt-5 font-display text-xl">{c.title}</h3>
      <p className="mt-3 flex-1 text-sm leading-7 text-muted-foreground">{c.intro}</p>
      <span className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-primary group-hover:text-secondary">{t.common.readMore} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></span>
    </Link>
  ))}</div>;
}

