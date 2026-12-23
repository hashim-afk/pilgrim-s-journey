/**
 * The admin's address (UX audit, Nov 2026): the section, and optionally the open record, live after the #:
 *   #invoices                 the invoices list
 *   #dues                     everyone who still owes money
 *   #invoices/KH-2026-0018    one invoice (by its number; an id also works)
 *   #invoices/new             a new invoice
 *   #tickets/<id>             one ticket;  #tickets/<id>/edit  editing it;  #tickets/new  a new ticket
 *   #agency/<id>              one agency
 *   #enquiries/<id>           one enquiry
 * So Back, Forward, Refresh and a link sent to a colleague all open the same record. Nothing here reads data.
 */
export const ADMIN_TABS = [
  "overview", "enquiries", "dues", "invoices", "agency", "reports", "builder", "tickets",
  "packages", "departures", "estimator", "payment", "gallery", "hotels",
] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];
/** Sections whose records have their own address. */
export const RECORD_TABS: readonly AdminTab[] = ["invoices", "tickets", "agency", "enquiries"];

export type AdminRoute = { tab: AdminTab; record: string | null };

export function parseAdminHash(hash: string): AdminRoute {
  const raw = hash.replace(/^#/, "");
  const slash = raw.indexOf("/");
  const tabPart = slash === -1 ? raw : raw.slice(0, slash);
  const tab = (ADMIN_TABS as readonly string[]).includes(tabPart) ? (tabPart as AdminTab) : "overview";
  if (slash === -1 || !RECORD_TABS.includes(tab)) return { tab, record: null };
  let record = raw.slice(slash + 1);
  try { record = decodeURIComponent(record); } catch { /* keep as typed */ }
  record = record.trim();
  return { tab, record: record || null };
}

export function adminHash(tab: AdminTab, record?: string | null): string {
  if (!record || !RECORD_TABS.includes(tab)) return `#${tab}`;
  // Keep "/" (ticket ".../edit") and the usual invoice-number characters readable.
  return `#${tab}/${record.split("/").map((p) => encodeURIComponent(p)).join("/")}`;
}
