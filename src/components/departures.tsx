import { CalendarDays, MessageCircle, PlaneTakeoff, Timer, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { whatsappLink, type DepartureStatus } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { fmt, Ltr, useI18n } from "@/i18n/context";

const statusStyles: Record<DepartureStatus, string> = {
  "Booking open": "bg-success/12 text-success border-success/30",
  "Few seats left": "bg-accent/15 text-primary border-accent/50",
  Full: "bg-destructive/10 text-destructive border-destructive/30",
  "Dates to be announced": "bg-secondary/10 text-primary border-secondary/30",
};

export function DeparturesList({ limit }: { limit?: number }) {
  const { t, l } = useI18n();
  const { departures } = useContent();
  const items = limit ? departures.slice(0, limit) : departures;
  if (!items.length) return <p className="card-surface p-6 text-muted-foreground">{t.departures.empty}</p>;

  return (
    <div className={`grid gap-5 ${limit ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
      {items.map((d) => (
        <article key={d.name.en} className="card-surface flex flex-col p-6">
          <span className={`w-fit rounded-full border px-3 py-1 text-xs font-bold ${statusStyles[d.status] ?? statusStyles["Dates to be announced"]}`}>{t.departures.status[d.status] ?? d.status}</span>
          <h3 className="mt-4 font-display text-2xl">{l(d.name)}</h3>
          <dl className="mt-5 flex-1 space-y-3 text-sm">
            <div className="flex items-start gap-3"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-secondary" /><div><dt className="sr-only">{t.departures.date}</dt><dd>{d.exactDate ? <strong className="text-primary"><Ltr>{d.exactDate}</Ltr></strong> : <>{t.departures.approx} {l(d.approxMonth)}</>}</dd></div></div>
            <div className="flex items-start gap-3"><Timer className="mt-0.5 h-4 w-4 shrink-0 text-secondary" /><div><dt className="sr-only">{t.departures.duration}</dt><dd><Ltr>{d.durations.join(" / ")}</Ltr> {t.common.days}</dd></div></div>
            <div className="flex items-start gap-3"><PlaneTakeoff className="mt-0.5 h-4 w-4 shrink-0 text-secondary rtl:-scale-x-100" /><div><dt className="sr-only">{t.departures.from}</dt><dd>{t.departures.from}: {l(d.departureCity)}</dd></div></div>
            {typeof d.seatsLeft === "number" && <div className="flex items-start gap-3"><Users className="mt-0.5 h-4 w-4 shrink-0 text-secondary" /><dd className="font-semibold">{fmt(t.departures.seatsLeft, { n: d.seatsLeft })}</dd></div>}
          </dl>
          {d.note && <p className="mt-4 border-t border-border pt-4 text-sm leading-6 text-muted-foreground">{l(d.note)}</p>}
          <Button asChild variant="navy" className="mt-6 w-full"><a href={whatsappLink(`Assalam-o-Alaikum, please share details about the "${d.name.en}" (${d.approxMonth.en}).`)} target="_blank" rel="noreferrer"><MessageCircle /> {t.departures.ask}</a></Button>
        </article>
      ))}
    </div>
  );
}
