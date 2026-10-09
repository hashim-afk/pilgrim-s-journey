/**
 * How dates are written in the admin panel: "7 Oct 2026", never 07/10/2026,
 * which could be read as 7 October or 10 July.
 */
export const DATE: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
export const DATE_TIME: Intl.DateTimeFormatOptions = { ...DATE, hour: "numeric", minute: "2-digit" };
