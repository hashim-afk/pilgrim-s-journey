import { describe, expect, it } from "vitest";
import { fakeSupabase } from "@/test/fake-supabase";
import { undoQuoteApproval, type UndoClient } from "./quote-undo";

// Audit 2026-10-12, P1-3: undoing an approval is one database step, so it can't half-happen.
describe("undo package approval", () => {
  it("uses the one-step database function and nothing else", async () => {
    const fake = fakeSupabase(() => ({}));
    const res = await undoQuoteApproval(fake.client as unknown as UndoClient, "q1", true);
    expect(res).toEqual({ error: null, usedFallback: false });
    expect(fake.calls.map((c) => `${c.op} ${c.table}`)).toEqual(["rpc undo_quote_approval"]);
    expect(fake.calls[0]!.payload).toEqual({ p_quote_id: "q1", p_cancel_invoice: true });
  });

  it("reports a refusal without trying anything else", async () => {
    const fake = fakeSupabase(() => ({ error: { message: "This quote is not approved." } }));
    const res = await undoQuoteApproval(fake.client as unknown as UndoClient, "q1", false);
    expect(res.error?.message).toBe("This quote is not approved.");
    expect(fake.calls).toHaveLength(1);
  });

  it("only if the database hasn't been updated yet, falls back to the old two steps", async () => {
    const fake = fakeSupabase((c) =>
      c.table === "undo_quote_approval"
        ? {
            error: {
              message: "Could not find the function public.undo_quote_approval",
              code: "PGRST202",
            },
          }
        : {},
    );
    const res = await undoQuoteApproval(fake.client as unknown as UndoClient, "q1", false);
    expect(res).toEqual({ error: null, usedFallback: true });
    expect(fake.calls.map((c) => `${c.op} ${c.table}`)).toEqual([
      "rpc undo_quote_approval",
      "delete agency_bills",
      "rpc reset_quote_approval",
    ]);
  });
});
