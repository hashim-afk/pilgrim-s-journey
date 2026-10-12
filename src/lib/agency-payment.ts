/**
 * Saving a payment to an agency, and allocating an advance later (migration 20261014_agency_payment_atomic.sql).
 *
 * Every call ends in exactly ONE outcome, so the screen never shows "saved" and an error together:
 * - "saved"      the database confirmed it (also when a retry returned the payment saved earlier: `repeat`);
 * - "refused"    the database refused it and saved nothing (plain-language reason);
 * - "reused"     this form's request id already saved something different (only after a lost answer);
 * - "not_saved"  the answer was lost, and a look-up by request id shows nothing was saved: safe to press again;
 * - "unknown"    the answer was lost and the look-up failed too: the admin must check the list first.
 * - "partial"    only before the migration (old two-step saving): the payment was saved but the bills were not.
 *
 * A request id is made when the form opens and kept for every retry of the same submission; the database returns
 * the earlier result for a repeat, so nothing is recorded twice. A lost answer never gets a new request id.
 */
import { isMissingFunction } from "./quote-undo";

type DbError = { message: string; code?: string; details?: string; hint?: string } | null;
type Single<T> = PromiseLike<{ data: T | null; error: DbError }>;
export type AgencyPayClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: DbError }>;
  from: (table: string) => {
    select: (cols: string) => {
      eq: (
        col: string,
        val: string,
      ) => {
        maybeSingle: () => Single<Record<string, unknown>>;
        limit: (
          n: number,
        ) => PromiseLike<{ data: Record<string, unknown>[] | null; error: DbError }>;
      };
    };
    insert: (rows: Record<string, unknown> | Record<string, unknown>[]) => {
      select: (cols: string) => { single: () => Single<Record<string, unknown>> };
    } & PromiseLike<{ error: DbError }>;
  };
};

export type AllocationLine = { bill_id: string; amount: number };
export type NewAgencyPayment = {
  agencyId: string;
  paidOn: string;
  amount: number;
  method: string;
  reference: string;
  paidFrom: string;
  description: string;
  lines: AllocationLine[];
  requestId: string;
  /** Only for the fallback before the migration (the database fills these in itself afterwards). */
  agencySnapshot?: { name: string; contact: string; phone: string; email: string; address: string };
  invoiceId?: string | null;
};
export type PayOutcome =
  | { kind: "saved"; id: string; voucher: string; repeat: boolean; usedFallback: boolean }
  | { kind: "partial"; id: string; voucher: string; message: string }
  | { kind: "refused"; message: string }
  | { kind: "reused" }
  | { kind: "not_saved" }
  | { kind: "unknown" };

const r2 = (n: number) => Math.round(n * 100) / 100;
/** A failure with no error code means the answer was lost on the way; database refusals always carry a code. */
export const isLostAnswer = (e: DbError) => !!e && !e.code;
const isReused = (e: DbError) => !!e && /already used for a different payment/i.test(e.message);
export const newRequestId = () => crypto.randomUUID();

/** Database messages that are written for people (our own exceptions); anything else becomes a generic message. */
export function plainReason(e: DbError): string | null {
  if (!e) return null;
  if (e.code === "23514" || e.code === "P0001") return e.message;
  return null;
}

async function lookUpPayment(sb: AgencyPayClient, requestId: string): Promise<PayOutcome> {
  const { data, error } = await sb
    .from("agency_payments")
    .select("id, voucher_number")
    .eq("request_id", requestId)
    .maybeSingle();
  if (error) return { kind: "unknown" };
  if (!data) return { kind: "not_saved" };
  return {
    kind: "saved",
    id: String(data["id"]),
    voucher: String(data["voucher_number"]),
    repeat: true,
    usedFallback: false,
  };
}

export async function recordAgencyPayment(
  sb: AgencyPayClient,
  p: NewAgencyPayment,
): Promise<PayOutcome> {
  const lines = p.lines
    .filter((l) => l.amount > 0)
    .map((l) => ({ bill_id: l.bill_id, amount: r2(l.amount) }));
  const res = await sb.rpc("record_agency_payment", {
    p_agency_id: p.agencyId,
    p_paid_on: p.paidOn,
    p_amount: r2(p.amount),
    p_method: p.method,
    p_reference: p.reference,
    p_paid_from: p.paidFrom,
    p_description: p.description,
    p_allocations: lines,
    p_request_id: p.requestId,
  });
  if (!res.error) {
    const d = (res.data ?? {}) as { id?: string; voucher_number?: string; repeat?: boolean };
    return {
      kind: "saved",
      id: String(d.id),
      voucher: String(d.voucher_number),
      repeat: !!d.repeat,
      usedFallback: false,
    };
  }
  if (isMissingFunction(res.error)) return fallbackTwoStep(sb, p, lines);
  if (isReused(res.error)) return { kind: "reused" };
  if (isLostAnswer(res.error)) return lookUpPayment(sb, p.requestId);
  return { kind: "refused", message: plainReason(res.error) ?? "" };
}

/** Before the migration: the older two requests, but with one honest outcome and no claim the bills were paid. */
async function fallbackTwoStep(
  sb: AgencyPayClient,
  p: NewAgencyPayment,
  lines: AllocationLine[],
): Promise<PayOutcome> {
  const a = p.agencySnapshot;
  if (!a) return { kind: "refused", message: "" };
  const ins = await sb
    .from("agency_payments")
    .insert({
      agency: a.name,
      agency_id: p.agencyId,
      agency_contact: a.contact,
      agency_phone: a.phone,
      agency_email: a.email,
      agency_address: a.address,
      invoice_id: p.invoiceId ?? null,
      paid_on: p.paidOn,
      amount: r2(p.amount),
      method: p.method,
      reference: p.reference,
      paid_from: p.paidFrom,
      description: p.description,
    })
    .select("id, voucher_number")
    .single();
  if (ins.error || !ins.data)
    return isLostAnswer(ins.error)
      ? { kind: "unknown" }
      : { kind: "refused", message: plainReason(ins.error) ?? "" };
  const id = String(ins.data["id"]);
  const voucher = String(ins.data["voucher_number"]);
  if (lines.length) {
    const al = await sb
      .from("agency_payment_allocations")
      .insert(lines.map((l) => ({ payment_id: id, bill_id: l.bill_id, amount: l.amount })));
    if (al.error) return { kind: "partial", id, voucher, message: plainReason(al.error) ?? "" };
  }
  return { kind: "saved", id, voucher, repeat: false, usedFallback: true };
}

export type AllocateOutcome =
  | { kind: "saved"; advanceLeft: number; repeat: boolean }
  | { kind: "refused"; message: string }
  | { kind: "reused" }
  | { kind: "not_saved" }
  | { kind: "unknown" }
  | { kind: "unavailable" };

export async function allocateAdvance(
  sb: AgencyPayClient,
  paymentId: string,
  lines: AllocationLine[],
  requestId: string,
): Promise<AllocateOutcome> {
  const clean = lines
    .filter((l) => l.amount > 0)
    .map((l) => ({ bill_id: l.bill_id, amount: r2(l.amount) }));
  const res = await sb.rpc("allocate_agency_advance", {
    p_payment_id: paymentId,
    p_allocations: clean,
    p_request_id: requestId,
  });
  if (!res.error) {
    const d = (res.data ?? {}) as { advance_left?: number; repeat?: boolean };
    return { kind: "saved", advanceLeft: Number(d.advance_left ?? 0), repeat: !!d.repeat };
  }
  if (isMissingFunction(res.error)) return { kind: "unavailable" };
  if (isReused(res.error)) return { kind: "reused" };
  if (isLostAnswer(res.error)) {
    const { data, error } = await sb
      .from("agency_payment_allocations")
      .select("id")
      .eq("request_id", requestId)
      .limit(1);
    if (error) return { kind: "unknown" };
    return data && data.length
      ? { kind: "saved", advanceLeft: NaN, repeat: true }
      : { kind: "not_saved" };
  }
  return { kind: "refused", message: plainReason(res.error) ?? "" };
}
