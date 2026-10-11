/**
 * Saving a customer payment on an invoice (audit 2026-10-12, P0-2, follow-up).
 *
 * Uses the database function `record_invoice_payment` (migration 20261012_invoice_payment_guard.sql): it locks
 * the invoice, checks the balance and saves in one transaction, and it is retry-safe – every submission of the
 * payment form carries a `requestId`, and sending the same request again (a double click, or pressing the button
 * again after a timeout when the first attempt actually succeeded) returns the payment already saved.
 *
 * Until that migration is applied, the function doesn't exist (PostgREST error PGRST202); only then do we fall
 * back to a plain insert, which the existing receipt trigger accepts as before.
 */
import { isMissingFunction } from "./quote-undo";

type DbError = { message: string; code?: string } | null;
export type PaymentClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: DbError }>;
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: DbError }>;
  };
};
export type NewInvoicePayment = {
  invoiceId: string;
  amount: number;
  paidOn: string;
  method: string;
  reference: string;
  requestId: string;
};

export async function recordInvoicePayment(
  sb: PaymentClient,
  p: NewInvoicePayment,
): Promise<{ error: DbError; usedFallback: boolean }> {
  const res = await sb.rpc("record_invoice_payment", {
    p_invoice_id: p.invoiceId,
    p_amount: p.amount,
    p_paid_on: p.paidOn,
    p_method: p.method,
    p_reference: p.reference,
    p_request_id: p.requestId,
  });
  if (!isMissingFunction(res.error)) return { error: res.error, usedFallback: false };
  const ins = await sb.from("invoice_payments").insert({
    invoice_id: p.invoiceId,
    paid_on: p.paidOn,
    amount: p.amount,
    method: p.method,
    reference: p.reference,
  });
  return { error: ins.error, usedFallback: true };
}

/**
 * The request never got a definite answer (connection lost, timeout): the payment may or may not have been saved.
 * Every refusal from the database or API carries an error code (PostgreSQL SQLSTATE such as 23514/P0001, or a
 * PostgREST PGRST code). A failure with no code means the answer was lost on the way.
 */
export function isUnknownOutcome(error: DbError): boolean {
  return !!error && !error.code;
}

/** The database refused because this request id already saved a payment with different details. */
export function isRequestReused(error: DbError): boolean {
  return !!error && /already used for a different payment/i.test(error.message);
}

/** A fresh id for one submission of the payment form. */
export const newRequestId = () => crypto.randomUUID();
