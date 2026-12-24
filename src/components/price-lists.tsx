import { Link } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";
import { SectionHeading } from "@/components/site-shell";
import { detailOf } from "@/lib/hotel-details";
import type { HotelCity } from "@/lib/hotels";
import { currentPriceLists, lowest, pkr } from "@/lib/price-lists";
import { whatsappLink, type PriceHotel, type PriceList, type RoomPrices } from "@/lib/site-data";
import { fmt, Ltr, useI18n } from "@/i18n/context";

const ROOMS = ["sharing", "quad", "triple", "double"] as const;

/** Hotels under the names the Hotels page uses, each leading to its own page when it has one. */
export function HotelNames({ hotels, city }: { hotels: PriceHotel[]; city: HotelCity }) {
  const { t, l } = useI18n();
  const p = t.packages.prices;
  return hotels.map((h, i) => {
    const facts = [
      h.stars && fmt(p.stars, { n: h.stars }),
      h.central && p.central,
      h.metres && fmt(p.metres, { n: h.metres.toLocaleString("en-US") }),
      h.shuttle && p.shuttle,
    ].filter(Boolean);
    const detail = detailOf({ name: h.name, city });
    const name = detail ? l(detail.name) : <Ltr>{h.name}</Ltr>;
    return (
      <span key={h.name}>
        {i > 0 && " / "}
        {detail && detail.photos.length > 0 ? (
          <Link
            to="/hotels/$slug"
            params={{ slug: detail.slug }}
            className="text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
          >
            {name}
          </Link>
        ) : (
          name
        )}{" "}
        <span className="text-sm font-normal text-muted-foreground">
          ({facts.join(t.common.listComma)})
        </span>
      </span>
    );
  });
}

function PriceRow({ days, prices }: { days: number; prices: RoomPrices | undefined }) {
  const { t } = useI18n();
  const p = t.packages.prices;
  return (
    <tr>
      <th scope="row" className="py-1.5 pe-2 text-start text-sm font-normal text-muted-foreground">
        <Ltr>{days}</Ltr>
      </th>
      {prices ? (
        prices.map((n, i) => (
          <td
            key={ROOMS[i]}
            className="px-1 py-1.5 text-end font-mono text-[13px] tabular-nums sm:text-[15px]"
          >
            {n === null ? (
              <span title={p.notOffered}>
                <span aria-hidden="true">–</span>
                <span className="sr-only">{p.notOffered}</span>
              </span>
            ) : (
              <Ltr>{n.toLocaleString("en-US")}</Ltr>
            )}
          </td>
        ))
      ) : (
        <td colSpan={4} className="px-1 py-1.5 text-end text-sm text-muted-foreground">
          {p.onRequest}
        </td>
      )}
    </tr>
  );
}

function PriceTable({ list }: { list: PriceList }) {
  const { t, l, lang } = useI18n();
  const p = t.packages.prices;
  const date = new Date(`${list.updated}T00:00:00Z`).toLocaleDateString(
    lang === "ur" ? "ur-PK-u-nu-latn" : "en-GB",
    { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" },
  ).replace("،", ""); // the browser writes "15 دسمبر، 2026"; Urdu needs no comma there
  return (
    <section
      id={`prices-${list.id}`}
      aria-labelledby={`prices-${list.id}-title`}
      className="scroll-mt-24"
    >
      <h3 id={`prices-${list.id}-title`} className="text-2xl font-medium">
        {l(list.title)}
      </h3>
      <p
        className={`mt-2 font-medium ${list.ticketIncluded ? "text-success" : "text-destructive"}`}
      >
        {l(list.ticket)}
      </p>
      <p className="mt-1 leading-7 text-muted-foreground">{p.included}</p>
      {list.note && <p className="mt-1 leading-7 text-muted-foreground">{l(list.note)}</p>}
      <table className="mt-5 w-full table-fixed border-t border-border">
        <caption className="sr-only">{fmt(p.caption, { title: l(list.title) })}</caption>
        <thead>
          <tr className="border-b border-border text-[13px] text-muted-foreground sm:text-sm">
            <th scope="col" className="w-10 py-2.5 text-start font-normal sm:w-20">
              {p.duration}
            </th>
            {ROOMS.map((r) => (
              <th key={r} scope="col" className="px-1 py-2.5 text-end font-normal">
                {p.rooms[r]}
              </th>
            ))}
          </tr>
        </thead>
        {list.packages.map((pkg, i) => (
          <tbody key={i} className="border-b border-border">
            <tr>
              <th
                scope="rowgroup"
                colSpan={5}
                className="pb-1 pt-4 text-start font-medium leading-7"
              >
                <span className="sr-only">{fmt(p.package, { n: i + 1 })}: </span>
                <span className="block">
                  <span className="font-normal text-muted-foreground">{p.makkah}:</span>{" "}
                  <HotelNames hotels={pkg.makkah} city="makkah" />
                </span>
                <span className="block">
                  <span className="font-normal text-muted-foreground">{p.madinah}:</span>{" "}
                  <HotelNames hotels={pkg.madinah} city="madina" />
                </span>
              </th>
            </tr>
            <PriceRow days={15} prices={pkg.days15} />
            <PriceRow days={21} prices={pkg.days21} />
            <tr aria-hidden="true">
              <td colSpan={5} className="h-3" />
            </tr>
          </tbody>
        ))}
      </table>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">{fmt(p.updated, { date })}</p>
      <a
        href={whatsappLink(
          fmt(t.wa.priceList, { title: l(list.title) }),
        )}
        target="_blank"
        rel="noreferrer"
        className="mt-2 inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline"
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" /> {p.ask}
      </a>
    </section>
  );
}

/** The agency's current price lists as text, so visitors, Google and AI assistants can all read them. */
export function PriceLists() {
  const { t, l } = useI18n();
  const lists = currentPriceLists();
  if (!lists.length) return null;
  const p = t.packages.prices;
  return (
    <section id="prices" className="section-space scroll-mt-20 pt-12 md:pt-16">
      <div className="page-container">
        <SectionHeading title={p.title} />
        <ul className="mt-8 grid gap-3 sm:grid-cols-3">
          {lists.map((list) => {
            const from = lowest(list, "days15");
            return (
              <li key={list.id}>
                <a
                  href={`#prices-${list.id}`}
                  className="block h-full rounded-xl border border-border p-4 transition-colors hover:bg-muted/60"
                >
                  <span className="block font-medium">{l(list.short)}</span>
                  {from !== null && (
                    <span className="mt-1 block text-[15px]">
                      {fmt(p.from, { price: pkr(from, t) })}
                    </span>
                  )}
                  <span className="mt-1 block text-sm text-muted-foreground">{l(list.ticket)}</span>
                </a>
              </li>
            );
          })}
        </ul>
        <div className="mt-14 grid max-w-3xl gap-16">
          {lists.map((list) => (
            <PriceTable key={list.id} list={list} />
          ))}
        </div>
        <p className="mt-10 max-w-3xl leading-7 text-muted-foreground">{p.otherHotels}</p>
      </div>
    </section>
  );
}
