/**
 * Checks for recording a customer payment on an invoice (audit 2026-10-12, P0-2).
 * The database checks the same rules (migration 20261012_invoice_payment_guard.sql) with the invoice locked,
 * so two people saving at once can't overpay; these checks give a clear message by the field before saving.
 */
export type PaymentFieldErrors = {
  amount?: "bad" | "too_much" | undefined;
  date?: "missing" | undefined;
  invoice?: "cancelled" | undefined;
};

export type PaymentCheck = { ok: boolean; amount: number; errors: PaymentFieldErrors };

/** Accepts "407500", "407,500", "407500.50". Anything else (letters, minus, more than 2 decimals) is not a valid amount. */
export function parseAmount(text: string): number | null {
  const clean = text.replace(/[\s,]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export function checkInvoicePayment(input: {
  amountText: string;
  date: string;
  balance: number;
  cancelled: boolean;
}): PaymentCheck {
  const errors: PaymentFieldErrors = {};
  const amount = parseAmount(input.amountText);
  if (input.cancelled) errors.invoice = "cancelled";
  if (amount === null || amount <= 0) errors.amount = "bad";
  else if (amount > input.balance + 0.005) errors.amount = "too_much";
  if (!input.date) errors.date = "missing";
  return { ok: !errors.amount && !errors.date && !errors.invoice, amount: amount ?? 0, errors };
}

/** Which field a database refusal belongs to, so it can be shown next to that field. */
export function fieldForServerError(message: string): keyof PaymentFieldErrors | null {
  const m = message.toLowerCase();
  if (m.includes("cannot exceed") || m.includes("more than zero")) return "amount";
  if (m.includes("cancelled")) return "invoice";
  return null;
}
