/**
 * Saving a website enquiry (contact page) safely: validation, a stable id for idempotent retries, and an honest
 * classification of the save result (D8, 2026-10-21).
 *
 * Idempotency, as the enquiries table actually is (read on staging and, read-only, on production, 2026-10-21:
 * `id uuid default gen_random_uuid()` primary key, the only unique constraint; no triggers or rules; visitors may
 * INSERT every column, the rule only requires status 'new' and no admin note): the browser chooses the enquiry's id
 * itself and sends the SAME id on every attempt for the same details. If an earlier attempt was saved (even when its
 * answer was lost), the database refuses the repeat with a duplicate-key error on enquiries_pkey, so one id can never
 * become two rows.
 *
 * What that refusal proves, precisely: a record with this id exists. The app cannot read it back (visitors may not
 * read enquiries), so it cannot verify the record's details. It treats the record as this enquiry's earlier attempt
 * because the id is random (122 bits), was created in this tab, and is only ever reused for identical details;
 * another submission arriving with the same id would need someone to alter this tab's stored id on purpose.
 * Since December 2026 the enquiry goes through the submit-enquiry function, which checks the captcha and passes the
 * database's own answer on, so all of the above still holds.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { writeOutcomeUnknown, type WriteReply } from "./write-outcome";

/** The outcome shown to the customer. */
export type SaveOutcome = "saved" | "failed" | "uncertain";

/**
 * Pakistani mobile numbers (2026-10-21), checked on the NORMALIZED number (spaces and hyphens removed):
 * local 03XXXXXXXXX (11 digits) or international +923XXXXXXXXX (+92 and the same number without its leading 0).
 */
export const PK_MOBILE = /^(?:03\d{9}|\+923\d{9})$/;
/** The database keeps at most 40 characters of the phone as typed (enquiries_phone_check). */
const PHONE_MAX_TYPED = 40;

export function trimmedName(value: unknown): string {
  return String(value ?? "").trim();
}
export function trimmedPhone(value: unknown): string {
  return String(value ?? "").trim();
}
/** A name is valid when something other than spaces is left (the database needs 1–120 characters). */
export function nameIsValid(value: unknown): boolean {
  const v = trimmedName(value);
  return v.length >= 1 && v.length <= 120;
}
/** The number used for checking only: spaces and hyphens removed. What is shown and saved stays as typed. */
export function normalizedPhone(value: unknown): string {
  return trimmedPhone(value).replace(/[\s-]/g, "");
}
/**
 * A phone is valid when its normalized form is a Pakistani mobile number (PK_MOBILE) and, as typed, it fits the
 * database's 40 characters (so saving never cuts digits off). Letters, brackets, dots and other characters are not
 * removed by normalizing, so they make the number invalid.
 * Deliberately STRICTER than the database: the staging table only checks 5–40 characters (enquiries_phone_check,
 * read 2026-10-21), so a direct insert could store numbers this form refuses. Landline numbers (e.g. 051-…) and
 * other countries' numbers are refused by this form.
 */
export function phoneIsValid(value: unknown): boolean {
  return trimmedPhone(value).length <= PHONE_MAX_TYPED && PK_MOBILE.test(normalizedPhone(value));
}

/** A random v4 uuid. crypto.randomUUID only exists on https and localhost, so fall back to getRandomValues. */
export function newEnquiryId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type EnquiryRow = {
  id: string;
  name: string;
  phone: string;
  package: string | null;
  travellers: number | null;
  preferred_month: string | null;
  message: string | null;
  language: string;
};

/** The row to insert, trimmed and cut to the database's limits, exactly as before plus the stable id. */
export function enquiryRow(id: string, data: FormData, language: string): EnquiryRow {
  const travellers = Number(data.get("travellers"));
  return {
    id,
    name: trimmedName(data.get("name")).slice(0, 120),
    phone: trimmedPhone(data.get("phone")).slice(0, 40),
    package: String(data.get("package") ?? "").slice(0, 120) || null,
    travellers: Number.isFinite(travellers) && travellers > 0 ? travellers : null,
    preferred_month: String(data.get("month") ?? "").slice(0, 80) || null,
    message:
      String(data.get("message") ?? "")
        .trim()
        .slice(0, 2000) || null,
    language,
  };
}

/**
 * Everything that identifies "the same enquiry": pressing send again with unchanged details reuses its id.
 * The site language is NOT part of it: it describes how the customer read the page, not what they asked. A customer
 * who switches between English and Urdu (e.g. to read a "not confirmed" message) and sends again is still sending the
 * same enquiry, and must not create a second record. The saved row keeps the language of whichever attempt saved it.
 */
export function enquirySignature(row: Omit<EnquiryRow, "id">): string {
  return JSON.stringify([
    row.name,
    row.phone,
    row.package,
    row.travellers,
    row.preferred_month,
    row.message,
  ]);
}

/**
 * The last enquiry's id, kept for this browser tab only (sessionStorage), so that reloading the page after an
 * unconfirmed save and sending the same details again still reuses the same id and can't create a second record.
 * It holds the customer's own details (to recognise "the same enquiry") and is gone when the tab is closed. If
 * storage is unavailable (private mode, blocked), the form still works; only this reload case loses its protection.
 */
const LAST_ENQUIRY_KEY = "kh-enquiry-last";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type IdStore = Pick<Storage, "getItem" | "setItem">;

function tabStorage(): IdStore | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** The id remembered for exactly these details in this tab, or null. */
export function rememberedEnquiryId(
  signature: string,
  store: IdStore | null = tabStorage(),
): string | null {
  try {
    const saved = JSON.parse(store?.getItem(LAST_ENQUIRY_KEY) ?? "null") as unknown;
    if (!saved || typeof saved !== "object") return null;
    const { id, signature: sig } = saved as { id?: unknown; signature?: unknown };
    return sig === signature && typeof id === "string" && UUID_V4.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Remember the id used for these details in this tab. Never throws. */
export function rememberEnquiryId(
  id: string,
  signature: string,
  store: IdStore | null = tabStorage(),
): void {
  try {
    store?.setItem(LAST_ENQUIRY_KEY, JSON.stringify({ id, signature }));
  } catch {
    // Storage full or blocked: the in-page memory still covers retries and repeat presses.
  }
}

type SaveReply = WriteReply & { error: { code?: unknown; message?: unknown } | null };

/** Sends the enquiry with its captcha answer. An error keeps the function's own status and { code, message }. */
export async function submitEnquiry(
  sb: SupabaseClient,
  token: string,
  enquiry: EnquiryRow,
): Promise<SaveReply> {
  const { error } = await sb.functions.invoke("submit-enquiry", { body: { token, enquiry } });
  if (!error) return { error: null };
  // Only a refusal by the function itself carries its Response; without one there was no answer (status 0).
  const res = (error as { context?: unknown }).context;
  if (!(res instanceof Response)) return { status: 0, error: { message: String(error) } };
  const body = (await res.json().catch(() => null)) as { code?: unknown; message?: unknown } | null;
  return { status: res.status, error: body ?? { message: res.statusText } };
}

/** The repeat of an already saved enquiry: duplicate key on the primary key, and only that constraint. */
export function isAlreadySaved(reply: SaveReply): boolean {
  const e = reply.error;
  return !!e && e.code === "23505" && String(e.message ?? "").includes("enquiries_pkey");
}

/**
 * saved: the database confirmed it, or refused a repeat of the same id (a record with this id exists: an earlier
 *   attempt of this enquiry saved it; see the note at the top on what this does and doesn't verify).
 * failed: the database answered and refused it, so nothing was saved.
 * uncertain: no answer, or an answer that doesn't prove either way (see write-outcome.ts); retrying is safe.
 */
export function classifySave(reply: SaveReply | null): SaveOutcome {
  if (!reply) return "uncertain";
  if (!reply.error) return "saved";
  if (isAlreadySaved(reply)) return "saved";
  return writeOutcomeUnknown(reply) ? "uncertain" : "failed";
}
