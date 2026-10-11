/**
 * Undo a package approval (audit 2026-10-12, P1-3).
 * Uses the `undo_quote_approval` database function, which removes the amounts owed for the package and resets the
 * quote in ONE transaction (migration 20261012_undo_quote_approval.sql), so a failure can't leave the quote
 * "approved" with nothing owed to the agency.
 *
 * Until that migration is applied to the database, the function doesn't exist (PostgREST error PGRST202).
 * Only in that case do we fall back to the old two-step way, so the button keeps working.
 */
type RpcError = { message: string; code?: string } | null;
export type UndoClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: RpcError }>;
  from: (table: string) => {
    delete: () => { eq: (col: string, v: string) => PromiseLike<{ error: RpcError }> };
  };
};

export function isMissingFunction(error: RpcError): boolean {
  return (
    !!error && (error.code === "PGRST202" || /could not find the function/i.test(error.message))
  );
}

export async function undoQuoteApproval(
  sb: UndoClient,
  quoteId: string,
  cancelInvoice: boolean,
): Promise<{ error: RpcError; usedFallback: boolean }> {
  const res = await sb.rpc("undo_quote_approval", {
    p_quote_id: quoteId,
    p_cancel_invoice: cancelInvoice,
  });
  if (!isMissingFunction(res.error)) return { error: res.error, usedFallback: false };
  const del = await sb.from("agency_bills").delete().eq("quote_id", quoteId);
  if (del.error) return { error: del.error, usedFallback: true };
  const reset = await sb.rpc("reset_quote_approval", {
    p_quote_id: quoteId,
    p_cancel_invoice: cancelInvoice,
  });
  return { error: reset.error, usedFallback: true };
}
