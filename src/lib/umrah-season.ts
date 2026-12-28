import { pakistanToday } from "./price-lists";
import { umrahSeason } from "./site-data";

/** Where the Umrah season stands today: visas open, entry only, waiting for the last departure, or over. */
export function seasonPhase(now?: Date): "open" | "entry" | "leave" | "over" {
  const today = pakistanToday(now);
  if (today <= umrahSeason.lastVisa) return "open";
  if (today <= umrahSeason.lastEntry) return "entry";
  return today <= umrahSeason.lastExit ? "leave" : "over";
}
