/**
 * An in-memory stand-in for the Supabase project, used by the browser tests (e2e/*.spec.ts).
 * The app is started with VITE_SUPABASE_URL set to a fake host (e2e/fake-env.ts); every request it makes to that
 * host is answered here. Requests to a real Supabase project are blocked and fail the test (e2e/test.ts).
 *
 * It understands the small part of PostgREST the admin uses (select with eq/like/in filters, insert, upsert,
 * update, delete, single-object responses), the database functions the admin calls, storage for the gallery
 * and proofs buckets, and the two email functions. The database rules that matter to the tests are copied from
 * the live triggers and the 2026-10-12 migrations (receipt numbers, invoice totals, balance checks, history).
 */
import type { Page, Route } from "@playwright/test";
import { FAKE_SUPABASE_URL } from "./fake-env";

/** The fake project's address – the same value the test server gets as VITE_SUPABASE_URL (playwright.config.ts). */
export const ORIGIN = FAKE_SUPABASE_URL;
export const ADMIN_EMAIL = "admin@example.com";

type Row = Record<string, unknown>;
export type Db = Record<string, Row[]>;
export type Options = {
  /** Tables (or "rpc:<name>", "storage:<bucket>") that answer with a server error. */
  fail?: Set<string>;
  /** Pretend the 2026-10-12 migrations are not applied (record_invoice_payment / undo_quote_approval missing). */
  oldDatabase?: boolean;
  /**
   * Storage files a removal silently leaves in place (answers OK, but doesn't list them as removed) – like real
   * storage does when a file can't be removed, e.g. without permission. Tests can change it at any time.
   */
  keepFiles?: Set<string>;
  /** The signed-in account is not on the admin list (is_admin answers false). */
  notAdmin?: boolean;
  /** Password sign-in is refused as wrong email/password. Without it, any password signs in as the admin. */
  rejectPassword?: boolean;
};

let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
const now = () => new Date().toISOString();
const pad = (n: number) => String(n).padStart(4, "0");
const year = (d?: unknown) => String(d ?? new Date().toISOString()).slice(0, 4);
const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-US")}`;

export function seed(): Db {
  const ym = new Date().toISOString().slice(0, 7);
  const g = (n: string) => `${ORIGIN}/storage/v1/object/public/gallery/${n}`;
  return {
    site_content: [
      {
        key: "payment",
        value: {
          bankName: "Meezan Bank",
          accountTitle: "Karwan-e-Hasnat",
          accountNumber: "0101",
          iban: "",
          jazzCash: "",
          easypaisa: "",
          instalmentNote: { en: "", ur: "" },
        },
        updated_at: "2026-10-10T10:00:00+00:00",
      },
      {
        key: "gallery",
        value: [
          { src: g("keep.jpg"), caption: { en: "Leaving Islamabad", ur: "" }, season: "" },
          { src: g("old-shared.jpg"), caption: { en: "Madinah", ur: "" }, season: "" },
        ],
        updated_at: "2026-10-10T10:00:00+00:00",
      },
      { key: "posters", value: [], updated_at: "2026-10-10T10:00:00+00:00" },
    ],
    site_content_history: [
      // An older gallery version that still shows a picture whose file has since been deleted.
      {
        id: 1,
        key: "gallery",
        value: [
          { src: g("keep.jpg"), caption: { en: "Leaving Islamabad", ur: "" }, season: "" },
          { src: g("deleted-long-ago.jpg"), caption: { en: "Gone", ur: "" }, season: "" },
        ],
        saved_at: "2026-09-01T10:00:00+00:00",
        saved_by_email: ADMIN_EMAIL,
      },
      {
        id: 2,
        key: "gallery",
        value: [
          { src: g("keep.jpg"), caption: { en: "Leaving Islamabad", ur: "" }, season: "" },
          { src: g("old-shared.jpg"), caption: { en: "Madinah", ur: "" }, season: "" },
        ],
        saved_at: "2026-10-10T10:00:00+00:00",
        saved_by_email: ADMIN_EMAIL,
      },
    ],
    "storage:gallery": [
      { name: "keep.jpg" },
      { name: "old-shared.jpg" },
      { name: "hotels/sh1/front.jpg" },
    ],
    "storage:proofs": [],
    enquiries: [
      {
        id: "e1",
        created_at: `${ym}-01T09:00:00Z`,
        name: "Farah Qureshi",
        phone: "0333-5127764",
        package: "Extended Umrah",
        travellers: 5,
        preferred_month: "2026-12",
        message: "Family group",
        language: "en",
        status: "new",
        admin_note: null,
      },
    ],
    invoices: [
      {
        id: "i1",
        number: "KH-2026-0015",
        enquiry_id: null,
        customer_name: "Hamza Ali",
        customer_phone: "0300-1234567",
        customer_email: "",
        group_name: "Rabi ul Awal group",
        issue_date: `${ym}-02`,
        due_date: null,
        items: [{ description: "21-day Umrah", qty: 1, unit_price: 707500 }],
        discount: 0,
        total: 707500,
        notes: "",
        cancelled: false,
        created_at: `${ym}-02T10:00:00Z`,
        last_reminded_at: null,
      },
    ],
    invoice_payments: [
      {
        id: "p1",
        invoice_id: "i1",
        receipt_number: "KH-RC-2026-0025",
        paid_on: `${ym}-05`,
        amount: 300000,
        method: "jazzcash",
        reference: "",
        created_at: `${ym}-05T10:00:00Z`,
        request_id: null,
      },
    ],
    agencies: [
      {
        id: "ag1",
        name: "Al-Noor Hotels & Visa",
        kind: "package",
        contact: "Mr. Waqas",
        phone: "0321-5550142",
        email: "accounts@alnoor-example.pk",
        address: "",
        notes: "",
        created_at: "2026-10-01T00:00:00Z",
      },
      {
        id: "ag2",
        name: "Fly Jinnah Desk",
        kind: "ticketing",
        contact: "",
        phone: "",
        email: "",
        address: "",
        notes: "",
        created_at: "2026-10-01T00:00:00Z",
      },
    ],
    agency_bills: [
      {
        id: "b1",
        agency_id: "ag1",
        source: "manual",
        ticket_id: null,
        quote_id: null,
        invoice_id: "i1",
        bill_date: `${ym}-03`,
        description: "Hotels + visa – Hamza Ali",
        amount: 520000,
        created_at: "",
      },
    ],
    agency_payments: [],
    agency_payment_allocations: [],
    attachments: [],
    hotels: [
      {
        id: "h1",
        city: "makkah",
        name: "Elaf Ajyad",
        distance: "350 m",
        rate_basis: "room",
        rates: { "5": 1100, "4": 900, "3": 780, "2": 650 },
        notes: "",
      },
      {
        id: "h2",
        city: "madinah",
        name: "Dar Al Taqwa",
        distance: "200 m",
        rate_basis: "room",
        rates: { "5": 900, "4": 800, "3": 700, "2": 600 },
        notes: "",
      },
    ],
    package_quotes: [],
    tickets: [],
    ticket_payments: [],
    // The website's Hotels page (Admin → Hotels), separate from the package builder's "hotels" rate sheet.
    site_hotels: [
      {
        id: "sh1",
        name: "KISWA TOWER",
        city: "makkah",
        category: "4_star",
        distance_m: 1000,
        shuttle: true,
        images: [{ path: "hotels/sh1/front.jpg", url: g("hotels/sh1/front.jpg") }],
        cover: "hotels/sh1/front.jpg",
        sort_order: 1,
        created_at: "2026-10-18T10:00:00+00:00",
        updated_at: "2026-10-18T10:00:00+00:00",
      },
      {
        id: "sh2",
        name: "QILA AJYAD",
        city: "makkah",
        category: "none",
        distance_m: 1100,
        shuttle: true,
        images: [],
        cover: null,
        sort_order: 2,
        created_at: "2026-10-18T10:00:00+00:00",
        updated_at: "2026-10-18T10:00:00+00:00",
      },
      {
        id: "sh3",
        name: "NOVOTEL",
        city: "madina",
        category: "4_star",
        distance_m: 150,
        shuttle: false,
        images: [],
        cover: null,
        sort_order: 1,
        created_at: "2026-10-18T10:00:00+00:00",
        updated_at: "2026-10-18T10:00:00+00:00",
      },
    ],
  };
}

function parseFilters(url: URL) {
  const out: Array<[string, string, string]> = [];
  for (const [k, v] of url.searchParams) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    const i = v.indexOf(".");
    out.push([k, v.slice(0, i), decodeURIComponent(v.slice(i + 1))]);
  }
  return out;
}
function matches(row: Row, filters: Array<[string, string, string]>) {
  return filters.every(([col, op, val]) => {
    const cell = row[col];
    const s = cell === null || cell === undefined ? null : String(cell);
    if (op === "eq") return s === val;
    if (op === "neq") return s !== val;
    if (op === "is")
      return val === "null" ? cell === null || cell === undefined : String(cell) === val;
    if (op === "in")
      return val
        .replace(/^\(|\)$/g, "")
        .split(",")
        .map((x) => x.replace(/^"|"$/g, ""))
        .includes(String(cell));
    if (op === "like" || op === "ilike")
      return new RegExp(
        `^${val.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
        op === "ilike" ? "i" : "",
      ).test(String(cell ?? ""));
    return true;
  });
}
function sortRows(rows: Row[], order: string | null) {
  if (!order) return rows;
  const keys = order.split(",").map((o) => {
    const [col, dir] = o.split(".");
    return { col: col!, desc: dir === "desc" };
  });
  return [...rows].sort((a, b) => {
    for (const k of keys) {
      const x = String(a[k.col] ?? ""),
        y = String(b[k.col] ?? "");
      if (x !== y) return (x < y ? -1 : 1) * (k.desc ? -1 : 1);
    }
    return 0;
  });
}

export class FakeBackend {
  db: Db;
  log: string[] = [];
  constructor(
    public opts: Options = {},
    db?: Db,
  ) {
    this.db = db ?? seed();
  }
  paid(invoiceId: string) {
    return (this.db.invoice_payments ?? [])
      .filter((p) => p.invoice_id === invoiceId)
      .reduce((s, p) => s + Number(p.amount), 0);
  }

  /** The database rules that run on writes (copied from the live triggers + 2026-10-12 migrations). */
  private beforeWrite(table: string, row: Row, old: Row | null): string | null {
    if (table === "invoices") {
      if (!old) {
        row.number ??= `KH-${year(row.issue_date)}-${pad(100 + (this.db.invoices?.length ?? 0))}`;
        row.created_at ??= now();
      }
      const items = (row.items as Array<{ qty: number; unit_price: number }>) ?? [];
      row.total = Math.max(
        0,
        Math.round(
          (items.reduce((s, i) => s + Number(i.qty) * Number(i.unit_price), 0) -
            Number(row.discount ?? 0)) *
            100,
        ) / 100,
      );
      if (
        old &&
        Number(row.total) < Number(old.total) &&
        Number(row.total) + 0.005 < this.paid(String(row.id))
      )
        return `The new invoice total (${pkr(Number(row.total))}) is less than the ${pkr(this.paid(String(row.id)))} the customer has already paid. Edit or delete payments first.`;
    }
    if (table === "invoice_payments") {
      if (!old) {
        row.receipt_number = `KH-RC-${year(row.paid_on)}-${pad(100 + (this.db.invoice_payments?.length ?? 0))}`;
        row.created_at = now();
        row.request_id ??= null;
      } else {
        row.invoice_id = old.invoice_id;
        row.receipt_number = old.receipt_number;
        row.request_id = old.request_id;
      }
      if (!(Number(row.amount) > 0)) return "Enter an amount more than zero.";
      if (!this.opts.oldDatabase && (!old || Number(row.amount) > Number(old.amount))) {
        const inv = this.db.invoices!.find((i) => i.id === row.invoice_id);
        if (!inv) return "Invoice not found.";
        if (inv.cancelled)
          return "This invoice is cancelled. Restore it before recording a payment.";
        const others = this.db
          .invoice_payments!.filter((p) => p.invoice_id === row.invoice_id && p.id !== row.id)
          .reduce((s, p) => s + Number(p.amount), 0);
        if (others + Number(row.amount) > Number(inv.total) + 0.005)
          return `Payment cannot exceed the remaining balance of ${pkr(Math.max(Number(inv.total) - others, 0))}.`;
      }
    }
    if (table === "package_quotes" && !old) {
      row.quote_number ??= `KH-Q-2026-${pad(10 + (this.db.package_quotes?.length ?? 0))}`;
      row.status ??= "draft";
      row.ticket_mode ??= "none";
      row.created_at ??= now();
    }
    if (table === "agency_payments" && !old) {
      row.voucher_number = `KH-PV-2026-${pad(20 + (this.db.agency_payments?.length ?? 0))}`;
      row.created_at = now();
      row.legacy ??= false;
      row.explicit_allocation ??= false;
      row.request_id ??= null;
    }
    if (table === "agency_payment_allocations" && !old) {
      // The live allocation trigger: a bill can't be paid more than its amount.
      const b = this.db.agency_bills!.find((x) => x.id === row.bill_id);
      const used = this.db
        .agency_payment_allocations!.filter((x) => x.bill_id === row.bill_id)
        .reduce((t, x) => t + Number(x.amount), 0);
      if (b && used + Number(row.amount) > Number(b.amount) + 0.005)
        return `Payment cannot exceed the remaining agency balance of ${pkr(Math.max(Number(b.amount) - used, 0))}.`;
    }
    if (table === "tickets") {
      row.total_sell = Number(row.tickets ?? 1) * Number(row.sell_price ?? 0);
      row.total_buy = Number(row.tickets ?? 1) * Number(row.buy_price ?? 0);
      row.created_at ??= now();
    }
    if (table === "enquiries" && !old) {
      row.status ??= "new";
      row.admin_note ??= null;
      row.created_at ??= now();
      // The table's own rules, as read on staging (2026-10-21): the primary key is the only unique constraint, and
      // checks on name (1–120 characters) and phone (5–40). A repeated id is refused, which is what makes the
      // contact form's retries idempotent.
      if ((this.db.enquiries ?? []).some((e) => e.id === row.id))
        return 'duplicate key value violates unique constraint "enquiries_pkey"';
      const nameLen = String(row.name ?? "").length;
      if (nameLen < 1 || nameLen > 120)
        return 'new row for relation "enquiries" violates check constraint "enquiries_name_check"';
      const phoneLen = String(row.phone ?? "").length;
      if (phoneLen < 5 || phoneLen > 40)
        return 'new row for relation "enquiries" violates check constraint "enquiries_phone_check"';
    }
    if (table === "site_content") row.updated_at = new Date(Date.now() + ++counter).toISOString();
    if (table === "site_hotels") {
      // The rules in supabase/migrations/20261018_site_hotels.sql (checks, trigger and unique index).
      row.name = String(row.name ?? "").trim();
      const len = String(row.name).length;
      if (len < 1 || len > 120) return 'new row violates check constraint "site_hotels_name_check"';
      if (!["makkah", "madina"].includes(String(row.city)))
        return "violates check constraint (city)";
      const d = row.distance_m;
      if (d !== null && d !== undefined && !(Number(d) > 0 && Number(d) <= 50000))
        return "violates check constraint (distance_m)";
      if (!Array.isArray(row.images ?? []) || ((row.images as unknown[]) ?? []).length > 12)
        return "violates check constraint (images)";
      // The primary key: a new hotel's id must not exist yet.
      if (!old && (this.db.site_hotels ?? []).some((h) => h.id === row.id))
        return 'duplicate key value violates unique constraint "site_hotels_pkey"';
      const clash = (this.db.site_hotels ?? []).some(
        (h) =>
          h.id !== row.id &&
          h.city === row.city &&
          String(h.name).trim().toLowerCase() === String(row.name).toLowerCase(),
      );
      if (clash)
        return 'duplicate key value violates unique constraint "site_hotels_name_city_key"';
      // Like the trigger's now(): a new stamp on every write (microseconds there; unique per write here).
      row.updated_at = new Date(Date.now() + ++counter).toISOString();
      row.created_at = old ? old.created_at : (row.created_at ?? now());
    }
    return null;
  }
  private afterWrite(table: string, row: Row) {
    if (table === "site_content") {
      const h = this.db.site_content_history!;
      h.push({
        id: h.length + 100,
        key: row.key,
        value: structuredClone(row.value),
        saved_at: row.updated_at,
        saved_by_email: ADMIN_EMAIL,
      });
    }
    if (table === "tickets" && row.agency_id && Number(row.total_buy) > 0) {
      const bills = this.db.agency_bills!;
      const b = bills.find((x) => x.ticket_id === row.id);
      if (b) Object.assign(b, { agency_id: row.agency_id, amount: row.total_buy });
      else
        bills.push({
          id: uuid(),
          agency_id: row.agency_id,
          source: "ticket",
          ticket_id: row.id,
          quote_id: null,
          invoice_id: null,
          bill_date: row.purchase_date ?? now().slice(0, 10),
          description: `${row.tickets} ticket(s) · ${row.customer_name}`,
          amount: row.total_buy,
          created_at: now(),
        });
    }
  }

  private usedTokens = new Set<string>();

  private rpc(name: string, a: Row): { status: number; body: unknown } {
    const err = (message: string, status = 400) => ({ status, body: { message, code: "P0001" } });
    if (name === "is_admin") return { status: 200, body: !this.opts.notAdmin };
    if (
      this.opts.oldDatabase &&
      (name === "record_invoice_payment" || name === "undo_quote_approval")
    )
      return {
        status: 404,
        body: { code: "PGRST202", message: `Could not find the function public.${name}` },
      };
    if (name === "record_invoice_payment") {
      const pays = this.db.invoice_payments!;
      const prev = pays.find((p) => p.request_id && p.request_id === a.p_request_id);
      if (prev)
        // Same rule as the SQL: only an exact repeat (every detail matches) is a retry.
        return prev.invoice_id === a.p_invoice_id &&
          Number(prev.amount) === Math.round(Number(a.p_amount) * 100) / 100 &&
          String(prev.paid_on) === String(a.p_paid_on ?? now().slice(0, 10)) &&
          String(prev.method) === String(a.p_method ?? "cash") &&
          String(prev.reference ?? "") === String(a.p_reference ?? "")
          ? { status: 200, body: prev }
          : err("This payment request was already used for a different payment.");
      const row: Row = {
        id: uuid(),
        invoice_id: a.p_invoice_id,
        amount: Number(a.p_amount),
        paid_on: a.p_paid_on,
        method: a.p_method,
        reference: a.p_reference ?? "",
        request_id: a.p_request_id,
      };
      const e = this.beforeWrite("invoice_payments", row, null);
      if (e) return err(e);
      pays.push(row);
      return { status: 200, body: row };
    }
    if (name === "approve_quote") {
      const q = this.db.package_quotes!.find((x) => x.id === a.p_quote_id);
      if (!q) return err("Quote not found");
      if (q.status === "approved") return err("This quote is already approved");
      let invId: unknown = null,
        invNo: unknown = null;
      const inv = a.p_invoice as Row | null;
      if (inv) {
        const row: Row = {
          id: uuid(),
          enquiry_id: null,
          customer_name: inv.customer_name,
          customer_phone: inv.customer_phone ?? "",
          customer_email: inv.customer_email ?? "",
          group_name: inv.group_name ?? "",
          issue_date: now().slice(0, 10),
          due_date: inv.due_date || null,
          items: inv.items,
          discount: 0,
          notes: inv.notes ?? "",
          cancelled: false,
          last_reminded_at: null,
        };
        this.beforeWrite("invoices", row, null);
        this.db.invoices!.push(row);
        invId = row.id;
        invNo = row.number;
      }
      if (Number(a.p_hotel_amount) > 0)
        this.db.agency_bills!.push({
          id: uuid(),
          agency_id: a.p_agency_id,
          source: "package",
          ticket_id: null,
          quote_id: q.id,
          invoice_id: invId,
          bill_date: now().slice(0, 10),
          description: a.p_hotel_desc,
          amount: Math.round(Number(a.p_hotel_amount) * 100) / 100,
          created_at: now(),
        });
      Object.assign(q, {
        status: "approved",
        approved_at: now(),
        agency_id: a.p_agency_id,
        invoice_id: invId,
        ticket_mode: a.p_ticket_mode,
        approved_riyal: a.p_riyal,
      });
      return { status: 200, body: { invoice_id: invId, invoice_number: invNo } };
    }
    if (name === "undo_quote_approval" || name === "reset_quote_approval") {
      const q = this.db.package_quotes!.find((x) => x.id === a.p_quote_id);
      if (!q) return err("Quote not found");
      if (name === "undo_quote_approval") {
        if (q.status !== "approved") return err("This quote is not approved.");
        const ids = new Set(
          this.db.agency_bills!.filter((b) => b.quote_id === q.id).map((b) => b.id),
        );
        this.db.agency_bills = this.db.agency_bills!.filter((b) => !ids.has(b.id));
        this.db.agency_payment_allocations = this.db.agency_payment_allocations!.filter(
          (x) => !ids.has(x.bill_id),
        );
      } else if (this.db.agency_bills!.some((b) => b.quote_id === q.id))
        return err("Remove the amounts owed for this quote first");
      if (a.p_cancel_invoice && q.invoice_id) {
        const inv = this.db.invoices!.find((i) => i.id === q.invoice_id);
        if (inv) inv.cancelled = true;
      }
      Object.assign(q, {
        status: "draft",
        approved_at: null,
        agency_id: null,
        invoice_id: null,
        ticket_mode: "none",
        ticket_id: null,
        approved_riyal: null,
      });
      return { status: 200, body: null };
    }
    if (name === "save_ticket_agency_payment") return { status: 200, body: { id: uuid() } };
    if (
      this.opts.oldDatabase &&
      (name === "record_agency_payment" || name === "allocate_agency_advance")
    )
      return {
        status: 404,
        body: { code: "PGRST202", message: `Could not find the function public.${name}` },
      };
    if (name === "record_agency_payment") return this.recordAgencyPayment(a);
    if (name === "allocate_agency_advance") return this.allocateAgencyAdvance(a);
    return err(`Unknown function ${name}`, 404);
  }

  /** Same rules as migration 20261014 (record_agency_payment / allocate_agency_advance). */
  private agencyLines(
    agencyId: unknown,
    paymentId: string | null,
    lines: Row[],
  ): { sum: number } | string {
    let sum = 0;
    const seen = new Set<string>();
    for (const l of [...lines].sort((x, y) => String(x.bill_id).localeCompare(String(y.bill_id)))) {
      const amount = Math.round(Number(l.amount) * 100) / 100;
      if (!(amount > 0)) return "Each amount for a bill must be more than zero.";
      if (seen.has(String(l.bill_id))) return "The same bill is listed twice.";
      seen.add(String(l.bill_id));
      const b = this.db.agency_bills!.find((x) => x.id === l.bill_id);
      if (!b || b.agency_id !== agencyId) return "One of the bills does not belong to this agency.";
      if (
        paymentId &&
        this.db.agency_payment_allocations!.some(
          (x) => x.payment_id === paymentId && x.bill_id === b.id,
        )
      )
        return `Part of this payment already pays "${String(b.description)}". Choose a different bill.`;
      const used = this.db
        .agency_payment_allocations!.filter((x) => x.bill_id === b.id)
        .reduce((t, x) => t + Number(x.amount), 0);
      if (used + amount > Number(b.amount) + 0.005)
        return `That is more than is left to pay on "${String(b.description)}" (${pkr(Math.max(Number(b.amount) - used, 0))} left).`;
      sum += amount;
    }
    return { sum };
  }
  private normLines(lines: Row[]) {
    return JSON.stringify(
      [...lines].map((l) => [String(l.bill_id), Math.round(Number(l.amount) * 100) / 100]).sort(),
    );
  }
  private recordAgencyPayment(a: Row): { status: number; body: unknown } {
    const err = (message: string) => ({ status: 400, body: { message, code: "23514" } });
    const lines = (a.p_allocations as Row[] | null) ?? [];
    const amount = Number(a.p_amount);
    if (!a.p_request_id) return err("Missing request id.");
    if (!(amount > 0)) return err("Enter an amount more than zero.");
    const ag = this.db.agencies!.find((x) => x.id === a.p_agency_id);
    if (!ag) return err("Agency not found.");
    const prev = this.db.agency_payments!.find(
      (p) => p.request_id && p.request_id === a.p_request_id,
    );
    if (prev) {
      const saved = this.db.agency_payment_allocations!.filter(
        (x) => x.payment_id === prev.id && x.request_id === a.p_request_id,
      );
      const same =
        prev.agency_id === a.p_agency_id &&
        Number(prev.amount) === amount &&
        prev.paid_on === (a.p_paid_on ?? now().slice(0, 10)) &&
        prev.method === (a.p_method ?? "bank") &&
        prev.reference === (a.p_reference ?? "") &&
        prev.paid_from === (a.p_paid_from ?? "") &&
        prev.description === String(a.p_description ?? "").slice(0, 1000) &&
        this.normLines(saved) === this.normLines(lines);
      if (!same) return err("This payment request was already used for a different payment.");
      return {
        status: 200,
        body: { id: prev.id, voucher_number: prev.voucher_number, repeat: true },
      };
    }
    const check = this.agencyLines(ag.id, null, lines);
    if (typeof check === "string") return err(check);
    if (check.sum > amount + 0.005)
      return err("The amounts for the bills add up to more than the payment.");
    const invs = new Set(
      lines.map((l) => this.db.agency_bills!.find((b) => b.id === l.bill_id)?.invoice_id ?? null),
    );
    const row: Row = {
      id: uuid(),
      agency: ag.name,
      agency_id: ag.id,
      agency_contact: ag.contact ?? "",
      agency_phone: ag.phone ?? "",
      agency_email: ag.email ?? "",
      agency_address: ag.address ?? "",
      invoice_id: lines.length && invs.size === 1 && !invs.has(null) ? [...invs][0] : null,
      paid_on: a.p_paid_on ?? now().slice(0, 10),
      amount,
      method: a.p_method ?? "bank",
      reference: a.p_reference ?? "",
      paid_from: a.p_paid_from ?? "",
      description: String(a.p_description ?? "").slice(0, 1000),
      request_id: a.p_request_id,
      explicit_allocation: true,
      legacy: false,
      ticket_id: null,
      emailed_at: null,
      emailed_to: null,
    };
    this.beforeWrite("agency_payments", row, null);
    this.db.agency_payments!.push(row);
    for (const l of lines)
      this.db.agency_payment_allocations!.push({
        id: uuid(),
        payment_id: row.id,
        bill_id: l.bill_id,
        amount: Math.round(Number(l.amount) * 100) / 100,
        request_id: a.p_request_id,
      });
    return {
      status: 200,
      body: { id: row.id, voucher_number: row.voucher_number, repeat: false, allocated: check.sum },
    };
  }
  private allocateAgencyAdvance(a: Row): { status: number; body: unknown } {
    const err = (message: string) => ({ status: 400, body: { message, code: "23514" } });
    const lines = (a.p_allocations as Row[] | null) ?? [];
    const p = this.db.agency_payments!.find((x) => x.id === a.p_payment_id);
    if (!p) return err("Payment not found.");
    const used = () =>
      this.db
        .agency_payment_allocations!.filter((x) => x.payment_id === p.id)
        .reduce((t, x) => t + Number(x.amount), 0);
    const done = this.db.agency_payment_allocations!.filter((x) => x.request_id === a.p_request_id);
    if (done.length) {
      if (done.some((x) => x.payment_id !== p.id) || this.normLines(done) !== this.normLines(lines))
        return err("This payment request was already used for a different payment.");
      return {
        status: 200,
        body: {
          payment_id: p.id,
          repeat: true,
          advance_left: Math.max(Number(p.amount) - used(), 0),
        },
      };
    }
    if (!p.explicit_allocation || p.legacy)
      return err(
        "Older payments can't be allocated here: their unallocated part already counts against the oldest bills.",
      );
    if (!lines.length) return err("Choose at least one bill.");
    const check = this.agencyLines(p.agency_id, String(p.id), lines);
    if (typeof check === "string") return err(check);
    if (used() + check.sum > Number(p.amount) + 0.005)
      return err(
        `That is more than the advance left on this payment (${pkr(Math.max(Number(p.amount) - used(), 0))}).`,
      );
    for (const l of lines)
      this.db.agency_payment_allocations!.push({
        id: uuid(),
        payment_id: p.id,
        bill_id: l.bill_id,
        amount: Math.round(Number(l.amount) * 100) / 100,
        request_id: a.p_request_id,
      });
    return {
      status: 200,
      body: {
        payment_id: p.id,
        repeat: false,
        advance_left: Math.max(Number(p.amount) - used(), 0),
      },
    };
  }

  async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    this.log.push(`${method} ${path}${url.search}`);
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*", ...headers },
        body: body === undefined ? "" : JSON.stringify(body),
      });
    if (method === "OPTIONS")
      return route.fulfill({
        status: 200,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "*",
        },
      });

    if (path.startsWith("/auth/v1/token") && this.opts.rejectPassword)
      return json(400, {
        code: 400,
        error_code: "invalid_credentials",
        msg: "Invalid login credentials",
      });
    if (path.startsWith("/auth/v1/"))
      return json(200, {
        id: "u1",
        email: ADMIN_EMAIL,
        aud: "authenticated",
        role: "authenticated",
      });
    if (path.startsWith("/functions/v1/")) {
      if (this.opts.fail?.has(`fn:${path.split("/").pop()}`)) return json(500, { error: "failed" });
      const body = JSON.parse(req.postData() || "{}") as Row;
      if (path.endsWith("submit-enquiry")) {
        // As supabase/functions/submit-enquiry: a captcha answer works once, then the table's own rules apply.
        const token = String(body["token"] ?? "");
        if (!token.startsWith("fake-token-") || this.usedTokens.has(token))
          return json(403, { code: "captcha_failed", message: "Captcha not accepted" });
        this.usedTokens.add(token);
        const row = { ...(body["enquiry"] as Row) };
        const e = this.beforeWrite("enquiries", row, null);
        if (e)
          return e.startsWith("duplicate key")
            ? json(409, { code: "23505", message: e })
            : json(400, { code: "23514", message: e });
        this.db["enquiries"]!.push(row);
        return route.fulfill({ status: 201, headers: { "access-control-allow-origin": "*" } });
      }
      if (path.endsWith("send-voucher")) {
        const p = this.db.agency_payments!.find((x) => x.id === body.id);
        if (p) Object.assign(p, { emailed_at: now(), emailed_to: body.to });
      }
      return json(200, { ok: true });
    }

    // Storage
    const pub = path.match(/^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
    if (pub) {
      const files = this.db[`storage:${pub[1]}`] ?? [];
      const exists = files.some((f) => f.name === decodeURIComponent(pub[2]!));
      return route.fulfill({
        status: exists ? 200 : 400,
        headers: {
          "access-control-allow-origin": "*",
          "content-type": exists ? "image/svg+xml" : "application/json",
        },
        body: exists
          ? `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#c98a1b"/></svg>`
          : JSON.stringify({ error: "not_found", message: "Object not found" }),
      });
    }
    const obj = path.match(/^\/storage\/v1\/object\/([^/]+)(?:\/(.+))?$/);
    if (obj) {
      const key = `storage:${obj[1]}`;
      if (this.opts.fail?.has(key)) return json(500, { message: "Storage unavailable" });
      this.db[key] ??= [];
      if (method === "DELETE") {
        // Like real storage: answers with the files it actually removed (missing or kept files are left out).
        const { prefixes } = JSON.parse(req.postData() || "{}") as { prefixes: string[] };
        const removable = (n: string) =>
          !this.opts.keepFiles?.has(n) && this.db[key]!.some((f) => String(f.name) === n);
        const removed = prefixes.filter(removable);
        this.db[key] = this.db[key]!.filter((f) => !removed.includes(String(f.name)));
        return json(
          200,
          removed.map((name) => ({ name })),
        );
      }
      if (method === "POST" || method === "PUT") {
        const name = decodeURIComponent(obj[2] ?? "");
        this.db[key]!.push({ name });
        return json(200, { Key: `${obj[1]}/${name}`, path: name });
      }
    }

    // RPC
    const rpc = path.match(/^\/rest\/v1\/rpc\/(.+)$/);
    if (rpc) {
      if (this.opts.fail?.has(`rpc:${rpc[1]}`))
        return json(500, { message: "Failed to fetch (simulated)" });
      const { status, body } = this.rpc(rpc[1]!, JSON.parse(req.postData() || "{}") as Row);
      return json(status, body);
    }

    // Tables
    const t = path.match(/^\/rest\/v1\/([a-z_]+)$/);
    if (!t) return json(404, { message: "not found" });
    const table = t[1]!;
    if (this.opts.fail?.has(table))
      return json(500, { message: "Failed to fetch (simulated)", code: "XX000" });
    const rows = (this.db[table] ??= []);
    const filters = parseFilters(url);
    const wantsObject = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const reply = (list: Row[]) => {
      if (!wantsObject) return json(200, list);
      if (list.length !== 1)
        return json(406, {
          code: "PGRST116",
          message: "JSON object requested, multiple (or no) rows returned",
        });
      return json(200, list[0]);
    };
    if (method === "GET" || method === "HEAD") {
      let list = sortRows(
        rows.filter((r) => matches(r, filters)),
        url.searchParams.get("order"),
      );
      // supabase-js .range(from, to) sends offset + limit; the admin reads every table page by page.
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = url.searchParams.get("limit");
      if (offset || limit) list = list.slice(offset, limit ? offset + Number(limit) : undefined);
      return reply(structuredClone(list));
    }
    if (method === "POST") {
      const body = JSON.parse(req.postData() || "[]") as Row | Row[];
      const incoming = Array.isArray(body) ? body : [body];
      const prefer = req.headers()["prefer"] ?? "";
      const conflict = url.searchParams.get("on_conflict");
      const saved: Row[] = [];
      for (const r of incoming) {
        const existing =
          conflict && prefer.includes("merge-duplicates")
            ? rows.find((x) => x[conflict] === r[conflict])
            : undefined;
        const row: Row = existing ? { ...existing, ...r } : { id: uuid(), ...r };
        const e = this.beforeWrite(table, row, existing ?? null);
        if (e)
          return json(400, { message: e, code: e.startsWith("duplicate key") ? "23505" : "23514" });
        if (existing) Object.assign(existing, row);
        else rows.push(row);
        this.afterWrite(table, row);
        saved.push(row);
      }
      return reply(structuredClone(saved));
    }
    if (method === "PATCH") {
      const patch = JSON.parse(req.postData() || "{}") as Row;
      const hit = rows.filter((r) => matches(r, filters));
      for (const r of hit) {
        const next = { ...r, ...patch };
        const e = this.beforeWrite(table, next, r);
        if (e)
          return json(400, { message: e, code: e.startsWith("duplicate key") ? "23505" : "23514" });
        Object.assign(r, next);
        this.afterWrite(table, r);
      }
      return reply(structuredClone(hit));
    }
    if (method === "DELETE") {
      const hit = rows.filter((r) => matches(r, filters));
      this.db[table] = rows.filter((r) => !hit.includes(r));
      if (table === "invoices") {
        const ids = new Set(hit.map((h) => h.id));
        this.db.invoice_payments = this.db.invoice_payments!.filter((p) => !ids.has(p.invoice_id));
      }
      if (table === "agency_bills") {
        const ids = new Set(hit.map((h) => h.id));
        this.db.agency_payment_allocations = this.db.agency_payment_allocations!.filter(
          (x) => !ids.has(x.bill_id),
        );
      }
      return reply(structuredClone(hit));
    }
    return json(405, { message: "method not allowed" });
  }
}

/** Sign in as an admin (a session in the browser's storage) and send every Supabase request to `backend`. */
export const TURNSTILE = "https://challenges.cloudflare.com/**";
const FAKE_TURNSTILE = `(() => {
  let give;
  window.turnstile = {
    render(el, o) {
      el.textContent = "Captcha (test)";
      give = () => setTimeout(() => o.callback("fake-token-" + Math.random()), 20);
      give();
      return "w1";
    },
    reset() { give(); },
    remove() {},
  };
})()`;
/** Wait until the enquiry form's captcha has its answer, as it does within a moment for most visitors. */
export const captchaReady = (page: Page) =>
  page.locator('[data-captcha="ready"]').waitFor({ state: "attached" });

export async function useFakeBackend(page: Page, backend: FakeBackend, lang: "en" | "ur" = "en") {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = {
    access_token: "test",
    refresh_token: "test",
    expires_in: 3600,
    expires_at: exp,
    token_type: "bearer",
    user: {
      id: "u1",
      email: ADMIN_EMAIL,
      aud: "authenticated",
      role: "authenticated",
      app_metadata: {},
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
    },
  };
  await page.addInitScript(
    ([s, l]) => {
      localStorage.setItem("kh-admin-auth", s as string);
      localStorage.setItem("kh-admin-lang", l as string);
    },
    [JSON.stringify(session), lang],
  );
  await page.route(`${ORIGIN}/**`, (route) => backend.handle(route));
  // Cloudflare's captcha script, replaced by one that passes by itself with a new answer each time.
  await page.route(TURNSTILE, (route) =>
    route.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE }),
  );
}
