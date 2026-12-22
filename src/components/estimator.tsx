import { useState } from "react";
import { Calculator, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { whatsappLink, type HotelDistance, type PackageId, type RoomSharing, type Season } from "@/lib/site-data";
import { fmt, Ltr, useI18n } from "@/i18n/context";
import { useContent } from "@/lib/content";

const packageIds: PackageId[] = ["standard", "extended", "family"];
const hotelIds: HotelDistance[] = ["close", "walking", "shuttle"];
const roomIds: RoomSharing[] = ["double", "triple", "quad"];
const seasonIds: Season[] = ["normal", "ramadan", "winter"];

/** Pakistani-style grouping, e.g. PKR 3,45,000 */
function pkr(n: number, currency = "PKR") {
  return `${currency} ${(Math.round(n / 1000) * 1000).toLocaleString("en-IN")}`;
}

export function CostEstimator() {
  const { t } = useI18n();
  const { estimator } = useContent();
  const e = t.estimator;
  const money = (n: number) => pkr(n, estimator.currency);
  const [pkg, setPkg] = useState<PackageId>("extended");
  const [hotel, setHotel] = useState<HotelDistance>("close");
  const [room, setRoom] = useState<RoomSharing>("double");
  const [season, setSeason] = useState<Season>("normal");
  const [travellers, setTravellers] = useState(2);
  const count = Math.max(1, Math.min(100, travellers || 1));

  const factors = [estimator.baseRates?.[pkg], estimator.hotelMultiplier?.[hotel], estimator.roomMultiplier?.[room], estimator.seasonMultiplier?.[season]];
  const perPerson = factors.every((f) => typeof f === "number" && f > 0) ? (factors as number[]).reduce((a, b) => a * b, 1) : null;
  const spread = typeof estimator.rangeSpread === "number" ? estimator.rangeSpread : 0.08;

  const en = { pkg: { standard: "15 days (Standard)", extended: "21 days (Extended)", family: "Family / private" }[pkg], hotel, room, season: { normal: "Normal", ramadan: "Ramadan", winter: "Winter holidays" }[season] };
  const message = [
    "Assalam-o-Alaikum, I would like a confirmed quote for:",
    `Package: ${en.pkg}`,
    `Hotel distance: ${en.hotel}`,
    `Room sharing: ${en.room}`,
    `Travellers: ${count}`,
    `Season: ${en.season}`,
    perPerson ? `Website estimate: ${money(perPerson * (1 - spread))} – ${money(perPerson * (1 + spread))} per person` : "",
  ].filter(Boolean).join("\n");

  const select = <T extends string>(label: string, value: T, set: (v: T) => void, ids: T[], names: Record<T, string>) => (
    <label className="block text-sm font-semibold">{label}
      <select className="field mt-2 min-h-12" value={value} onChange={(ev) => set(ev.target.value as T)}>
        {ids.map((id) => <option key={id} value={id}>{names[id]}</option>)}
      </select>
    </label>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_.8fr]">
      <div className="card-surface grid gap-5 p-6 sm:grid-cols-2 md:p-8">
        {select(e.package, pkg, setPkg, packageIds, e.packages)}
        {select(e.hotel, hotel, setHotel, hotelIds, e.hotels)}
        {select(e.room, room, setRoom, roomIds, e.rooms)}
        {select(e.season, season, setSeason, seasonIds, e.seasons)}
        <label className="block text-sm font-semibold sm:col-span-2">{e.travellers}
          <input className="field mt-2 min-h-12" type="number" inputMode="numeric" min={1} max={100} value={travellers} onChange={(ev) => setTravellers(Number(ev.target.value))} />
        </label>
      </div>
      <div className="flex flex-col rounded-2xl bg-primary p-6 text-primary-foreground md:p-8" aria-live="polite">
        <Calculator className="h-[18px] w-[18px] text-primary-foreground/70" aria-hidden="true" />
        <h3 className="mt-4 font-display text-2xl">{e.resultTitle}</h3>
        <p className="mt-2 text-sm text-primary-foreground/80">{[e.packages[pkg], `${e.hotel}: ${e.hotels[hotel]}`, `${e.room}: ${e.rooms[room]}`, `${e.season}: ${e.seasons[season]}`, `${e.travellers}: ${count}`].join(t.common.listComma)}</p>
        {perPerson ? (
          <div className="mt-6 space-y-4">
            <div><p className="text-[13px] text-primary-foreground/75">{e.perPerson}</p><p className="mt-1 font-mono text-2xl font-medium tabular-nums"><Ltr>{money(perPerson * (1 - spread))} – {money(perPerson * (1 + spread))}</Ltr></p></div>
            <div><p className="text-[13px] text-primary-foreground/75">{fmt(e.total, { n: count })}</p><p className="mt-1 font-mono text-xl font-medium tabular-nums"><Ltr>{money(perPerson * count * (1 - spread))} – {money(perPerson * count * (1 + spread))}</Ltr></p></div>
            <p className="text-xs leading-5 text-primary-foreground/75">{e.estimateNote}</p>
          </div>
        ) : (
          <p className="mt-6 text-lg leading-8">{e.noRates}</p>
        )}
        <div className="mt-auto pt-8"><Button asChild size="lg" className="w-full bg-card text-foreground hover:bg-muted"><a href={whatsappLink(message)} target="_blank" rel="noreferrer"><MessageCircle /> {e.send}</a></Button></div>
      </div>
    </div>
  );
}
