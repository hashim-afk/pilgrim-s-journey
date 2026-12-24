import { business } from "@/lib/site-data";
import { Ltr } from "@/i18n/context";
import { cn } from "@/lib/utils";
import airblue from "@/assets/airlines/airblue.svg";
import pia from "@/assets/airlines/pia.svg";
import saudia from "@/assets/airlines/saudia.svg";

/** Widths and heights are set per logo so that a tall emblem and a long wordmark look the same size. */
const logos: Record<
  (typeof business.airlines)[number]["id"],
  { src: string; width: number; height: number; className: string }
> = {
  saudia: { src: saudia, width: 64, height: 80, className: "h-20" },
  pia: { src: pia, width: 192, height: 40, className: "h-10" },
  airblue: { src: airblue, width: 145, height: 30, className: "h-[30px]" },
};

/** The airlines we book, each logo with its name under it. Equal columns on wide screens keep the middle one on the page centre. The logos belong to the airlines and must not be recoloured. */
export function AirlineLogos({ className }: { className?: string }) {
  return (
    <ul className={cn("flex flex-wrap items-end justify-center gap-x-16 gap-y-8", className)}>
      {business.airlines.map(({ id, name }) => {
        const { className: size, ...logo } = logos[id];
        return (
          <li key={id} className="flex flex-col items-center gap-3 md:w-48">
            <span className="flex h-20 items-center">
              {/* The name is written underneath, so the picture itself stays silent for screen readers. */}
              <img {...logo} alt="" loading="lazy" className={cn("w-auto", size)} />
            </span>
            <span className="text-[15px] font-medium">
              <Ltr>{name}</Ltr>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
