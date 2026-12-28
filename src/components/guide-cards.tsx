import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/i18n/context";

export function GuideCards() {
  const { t } = useI18n();
  const g = t.guides.items;
  const cards = [
    { to: "/guides/umrah-visa-from-pakistan" as const, ...g.visa },
    { to: "/guides/umrah-step-by-step" as const, ...g.stepByStep },
    { to: "/guides/umrah-packing-list" as const, ...g.packing },
    { to: "/guides/umrah-with-elderly-parents" as const, ...g.elderly },
  ];
  return <div className="grid gap-5 md:grid-cols-2">{cards.map((c) => (
    <Link key={c.to} to={c.to} className="card-surface group flex flex-col p-6 transition-colors hover:border-foreground/30">
      <h3 className="font-display text-2xl leading-tight">{c.title}</h3>
      <p className="mt-3 flex-1 text-sm leading-7 text-muted-foreground">{c.intro}</p>
      <span className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-primary underline-offset-4 group-hover:underline">{t.common.readMore} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" /></span>
    </Link>
  ))}</div>;
}

