/**
 * Saving a website enquiry (contact page) safely: validation, a stable id for idempotent retries, and an honest
 * classification of the save result (D8, 2026-10-21).
 *
 * Idempotency, as the enquiries table actually is (read on staging, 2026-10-21: `id uuid default gen_random_uuid()`
 * primary key, the only unique constraint; no triggers; visitors may INSERT every column, the rule only requires
 * status 'new' and no admin note): the browser chooses the enquiry's id itself and sends the SAME id on every
 * attempt for the same details. If an earlier attempt was saved (even when its answer was lost), the database refuses
 * the repeat with a duplicate-key error on enquiries_pkey. That refusal therefore proves the enquiry is saved, and no
 * second row can ever be created. The insert asks for nothing back, so visitors don't need to be able to read
 * enquiries (they can't: only admins may).
 */
import { writeOutcomeUnknown, type WriteReply } from "./write-outcome";

/** The outcome shown to the customer. */
export type SaveOutcome = "saved" | "failed" | "uncertain";

/** The phone field's rule, applied to the TRIMMED value (spaces alone must not pass). */
export const PHONE_PATTERN = /^[0-9+\-\s]{10,15}$/;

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
/**
 * A phone is valid when, after trimming, it still matches the form's rule and holds at least 7 digits.
 * Deliberately STRICTER than the database: the staging table only checks 5–40 characters (enquiries_phone_check,
 * read 2026-10-21), so a direct insert could store numbers this form refuses. Kept for now by decision (2026-10-21).
 */
export function phoneIsValid(value: unknown): boolean {
  const v = trimmedPhone(value);
  return PHONE_PATTERN.test(v) && (v.match(/\d/g) ?? []).length >= 7;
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

/** Everything that identifies "the same enquiry": pressing send again with unchanged details reuses its id. */
export function enquirySignature(row: Omit<EnquiryRow, "id">): string {
  return JSON.stringify([
    row.name,
    row.phone,
    row.package,
    row.travellers,
    row.preferred_month,
    row.message,
    row.language,
  ]);
}

type SaveReply = WriteReply & { error: { code?: unknown; message?: unknown } | null };

/** The repeat of an already saved enquiry: duplicate key on the primary key, and only that constraint. */
export function isAlreadySaved(reply: SaveReply): boolean {
  const e = reply.error;
  return !!e && e.code === "23505" && String(e.message ?? "").includes("enquiries_pkey");
}

/**
 * saved: the database confirmed it (or refused a repeat of the same id, which proves an earlier attempt saved it).
 * failed: the database answered and refused it, so nothing was saved.
 * uncertain: no answer, or an answer that doesn't prove either way (see write-outcome.ts); retrying is safe.
 */
export function classifySave(reply: SaveReply | null): SaveOutcome {
  if (!reply) return "uncertain";
  if (!reply.error) return "saved";
  if (isAlreadySaved(reply)) return "saved";
  return writeOutcomeUnknown(reply) ? "uncertain" : "failed";
}
