import { Fragment } from "react";
import { ArrowRight, MessageCircle } from "lucide-react";
import { whatsappLink, type Departure, type DepartureStatus } from "@/lib/site-data";
import { useContent } from "@/lib/content";
import { fmt, Ltr, useI18n } from "@/i18n/context";

/** Status as a coloured word, not a pill: green when open, the ink when nearly full, red when full, muted otherwise. */
const statusTone: Record<DepartureStatus, string> = {
  "Booking open": "text-success",
  "Few seats left": "text-foreground",
  Full: "text-destructive",
  "Dates to be announced": "text-muted-foreground",
};

/** Airport codes for the cities a group flies from, so a route reads ISB, LHE (the site's signature keycaps). */
const CITY_CODES: Array<[RegExp, string]> = [
  [/islamabad|اسلام آباد/i, "ISB"],
  [/lahore|لاہور/i, "LHE"],
  [/karachi|کراچی/i, "KHI"],
  [/peshawar|پشاور/i, "PEW"],
  [/multan|ملتان/i, "MUX"],
  [/sialkot|سیالکوٹ/i, "SKT"],
  [/faisalabad|فیصل آباد/i, "LYP"],
];

export function cityCodes(d: Departure): string[] {
  const text = `${d.departureCity.en} ${d.departureCity.ur}`;
  return CITY_CODES.filter(([re]) => re.test(text)).map(([, code]) => code);
}

function useAskLink() {
  const { t, l } = useI18n();
  return (d: Departure) => whatsappLink(fmt(t.wa.departure, { name: l(d.name), month: l(d.approxMonth) }));
}

/** "15 / 21 days", "15 یا 21 دن": kept on one line. */
function Days({ d }: { d: Departure }) {
  const { t } = useI18n();
  return <span className="whitespace-nowrap">{d.durations.map((n, i) => <Fragment key={n}>{i > 0 && t.common.or}<Ltr>{n}</Ltr></Fragment>)} {t.common.days}</span>;
}

function Route({ d }: { d: Departure }) {
  const { l } = useI18n();
  const codes = cityCodes(d);
  if (!codes.length) return <>{l(d.departureCity)}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" title={l(d.departureCity)}>
      <span className="sr-only">{l(d.departureCity)}</span>
      {codes.map((c) => <span key={c} className="keycap" aria-hidden="true"><Ltr>{c}</Ltr></span>)}
    </span>
  );
}

function When({ d }: { d: Departure }) {
  const { t, l } = useI18n();
  return d.exactDate ? <strong className="font-medium"><Ltr>{d.exactDate}</Ltr></strong> : <>{t.departures.approx} {l(d.approxMonth)}</>;
}

/** Group departures as a departure board: one row per group. */
export function DeparturesList({ limit }: { limit?: number }) {
  const { t, l } = useI18n();
  const { departures } = useContent();
  const askLink = useAskLink();
  const items = limit ? departures.slice(0, limit) : departures;
  if (!items.length) return <p className="card-surface p-6 text-muted-foreground">{t.departures.empty}</p>;

  return (
    <div>
      <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,.8fr)_minmax(0,.8fr)_minmax(0,1fr)_auto] gap-4 border-b border-border pb-3 text-sm text-muted-foreground md:grid" aria-hidden="true">
        <span>{t.departures.group}</span><span>{t.departures.when}</span><span>{t.departures.duration}</span><span>{t.departures.route}</span><span>{t.departures.statusLabel}</span><span />
      </div>
      <ul className="divide-y divide-border border-b border-border md:border-t-0">
        {items.map((d) => (
          <li key={d.name.en} className="grid gap-x-4 gap-y-2 py-5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,.8fr)_minmax(0,.8fr)_minmax(0,1fr)_auto] md:items-center">
            <div className="min-w-0">
              <h3 className="text-lg font-medium leading-snug">{l(d.name)}</h3>
              {d.note && <p className="mt-1 text-sm leading-6 text-muted-foreground">{l(d.note)}</p>}
            </div>
            <dl className="contents text-[15px]">
              <div><dt className="sr-only md:hidden">{t.departures.when}</dt><dd><When d={d} /></dd></div>
              <div><dt className="sr-only">{t.departures.duration}</dt><dd className="font-mono text-sm"><Days d={d} /></dd></div>
              <div><dt className="sr-only">{t.departures.from}</dt><dd><Route d={d} /></dd></div>
              <div><dt className="sr-only">{t.departures.statusLabel}</dt><dd className={`font-medium ${statusTone[d.status] ?? statusTone["Dates to be announced"]}`}>{t.departures.status[d.status] ?? d.status}{typeof d.seatsLeft === "number" && d.status !== "Full" && <span className="block text-sm font-normal text-muted-foreground">{fmt(t.departures.seatsLeft, { n: d.seatsLeft })}</span>}</dd></div>
            </dl>
            <a href={askLink(d)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg px-1 text-sm font-medium text-primary underline-offset-4 hover:underline md:justify-end md:whitespace-nowrap">
              <MessageCircle className="h-4 w-4" aria-hidden="true" /> {t.departures.ask}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The next group that still takes bookings, drawn as a boarding pass (the hero's one moment). */
export function NextGroupPass({ className = "" }: { className?: string }) {
  const { t, l } = useI18n();
  const { departures } = useContent();
  const askLink = useAskLink();
  const d = departures.find((x) => x.status !== "Full");
  if (!d) return null;
  const codes = cityCodes(d);
  return (
    <a href={askLink(d)} target="_blank" rel="noreferrer" aria-label={`${t.home.nextGroup}: ${l(d.name)}. ${t.departures.ask}`} className={`group flex overflow-hidden rounded-[14px] bg-card text-foreground shadow-[0_8px_24px_rgb(31_27_22/.12)] transition-transform duration-150 active:scale-[.98] ${className}`}>
      <div className="min-w-0 flex-1 p-5">
        <p className="text-[13px] text-muted-foreground">{t.home.nextGroup}</p>
        <p className="mt-1 font-display text-2xl leading-tight">{l(d.name)}</p>
        {codes.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-1.5" aria-hidden="true">
            {codes.map((c, i) => <span key={c} className="contents">{i > 0 && <span className="text-[13px] text-muted-foreground">/</span>}<span className="keycap"><Ltr>{c}</Ltr></span></span>)}
            <ArrowRight className="mx-0.5 h-4 w-4 text-muted-foreground rtl:-scale-x-100" />
            <span className="keycap"><Ltr>JED</Ltr></span>
          </p>
        )}
        <p className="mt-3 text-sm text-muted-foreground"><When d={d} />{t.common.listComma}<Days d={d} /></p>
      </div>
      <div className="flex w-28 shrink-0 flex-col items-center justify-center gap-1 border-s-2 border-dashed border-border bg-muted/70 p-3 text-center">
        <span className="text-xs text-muted-foreground">{t.departures.statusLabel}</span>
        <span className={`text-sm font-semibold leading-5 ${statusTone[d.status] ?? ""}`}>{t.departures.status[d.status] ?? d.status}</span>
        {typeof d.seatsLeft === "number" && <span className="text-xs text-muted-foreground">{fmt(t.departures.seatsLeft, { n: d.seatsLeft })}</span>}
      </div>
    </a>
  );
}
