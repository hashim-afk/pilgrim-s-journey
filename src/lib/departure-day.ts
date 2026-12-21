/**
 * A departure's exact date for the admin's Today card (Dec 2026 fix). The Group dates form asks for the date as text
 * ("14 December 2026"), and the card used to add "T00:00:00" to it, which showed "Invalid Date". This reads an ISO date
 * or a written-out date alike, and shows the text as typed when neither reads.
 */
export function departureDay(text: string, lang: "en" | "ur"): string {
  const v = text.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v);
  if (Number.isNaN(d.getTime())) return text;
  return d.toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { day: "numeric", month: "short" });
}
