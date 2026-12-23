import { MessageCircle } from "lucide-react";
import { packageWhatsApp } from "@/lib/site-data";
import type { SiteContent } from "@/lib/content";
import { fromPrice, pkr } from "@/lib/price-lists";
import { fmt, useI18n } from "@/i18n/context";

/** The packages as rows (length, name and what is included, price, ask), in place of three equal cards. */
export function PackageRows({ packages, compact = false }: { packages: SiteContent["packages"]; compact?: boolean }) {
  const { t, l } = useI18n();
  return (
    <ul className="border-t border-border">
      {packages.map((item) => {
        const features = item.features.map((f) => l(f)).filter((f) => f.trim());
        const from = fromPrice(item);
        return (
          <li key={item.id} className="grid gap-x-6 gap-y-2 border-b border-border py-6 sm:grid-cols-[7rem_minmax(0,1fr)_auto]">
            <p className="font-mono text-sm text-muted-foreground sm:pt-1.5">{l(item.duration)}</p>
            <div className="min-w-0">
              <h3 className="text-xl font-medium">
                {l(item.name)}
                {item.badge && <span className="ms-3 align-middle text-[13px] font-medium text-secondary">{l(item.badge)}</span>}
              </h3>
              {compact
                ? <p className="mt-1.5 leading-7 text-muted-foreground">{features.slice(0, 3).join(t.common.listComma)}</p>
                : <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-[15px] leading-6 text-muted-foreground md:grid-cols-2">{features.map((f, i) => <li key={i} className="flex gap-2"><span aria-hidden="true" className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />{f}</li>)}</ul>}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:flex-col sm:items-end sm:pt-1">
              <p className="font-medium sm:text-end">
                {from === null ? l(item.price) : fmt(t.packages.prices.from, { price: pkr(from) })}
                {from !== null && <span className="block text-sm font-normal text-muted-foreground">{t.packages.prices.withTicket}</span>}
              </p>
              <a href={packageWhatsApp(item.name.en)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline sm:min-h-0">
                <MessageCircle className="h-4 w-4" aria-hidden="true" /> {t.packages.enquire}
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
