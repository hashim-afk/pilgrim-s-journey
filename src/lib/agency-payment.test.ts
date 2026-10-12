import { describe, expect, it, vi } from "vitest";
import {
  allocateAdvance,
  plainReason,
  recordAgencyPayment,
  type AgencyPayClient,
  type NewAgencyPayment,
} from "./agency-payment";

type Err = { message: string; code?: string } | null;
/** A tiny stand-in for the Supabase client: the rpc answer, the look-up answer and the two inserts are scripted. */
function client(opts: {
  rpc?: { data?: unknown; error?: Err };
  lookup?: { data?: Record<string, unknown> | null; error?: Err };
  lookupAlloc?: { data?: Record<string, unknown>[] | null; error?: Err };
  insertPayment?: { data?: Record<string, unknown> | null; error?: Err };
  insertAlloc?: { error?: Err };
}) {
  const calls: string[] = [];
  const sb: AgencyPayClient = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push(`rpc ${fn} ${String(args["p_request_id"])}`);
      return { data: opts.rpc?.data ?? null, error: opts.rpc?.error ?? null };
    }),
    from: (table: string) => ({
      select: (cols: string) => ({
        eq: (col: string, val: string) => ({
          maybeSingle: async () => {
            calls.push(`lookup ${table} ${col}=${val}`);
            return { data: opts.lookup?.data ?? null, error: opts.lookup?.error ?? null };
          },
          limit: async () => {
            calls.push(`lookup ${table} ${col}=${val}`);
            return { data: opts.lookupAlloc?.data ?? null, error: opts.lookupAlloc?.error ?? null };
          },
        }),
      }),
      insert: (rows: unknown) => {
        calls.push(`insert ${table} ${JSON.stringify(rows)}`);
        const done = { error: opts.insertAlloc?.error ?? null };
        return Object.assign(Promise.resolve(done), {
          select: () => ({
            single: async () => ({
              data: opts.insertPayment?.data ?? null,
              error: opts.insertPayment?.error ?? null,
            }),
          }),
        });
      },
    }),
  } as unknown as AgencyPayClient;
  return { sb, calls };
}
const pay: NewAgencyPayment = {
  agencyId: "ag1",
  paidOn: "2026-10-13",
  amount: 100000,
  method: "bank",
  reference: "R",
  paidFrom: "",
  description: "Hotels",
  lines: [
    { bill_id: "b1", amount: 40000 },
    { bill_id: "b2", amount: 0 },
  ],
  requestId: "req-1",
  agencySnapshot: { name: "Al-Noor", contact: "", phone: "", email: "a@example.com", address: "" },
};

describe("recording an agency payment", () => {
  it("sends one call with the request id and only the bills that get money", async () => {
    const { sb } = client({
      rpc: { data: { id: "p1", voucher_number: "KH-PV-2026-0001", repeat: false } },
    });
    const out = await recordAgencyPayment(sb, pay);
    expect(out).toEqual({
      kind: "saved",
      id: "p1",
      voucher: "KH-PV-2026-0001",
      repeat: false,
      usedFallback: false,
    });
    expect(sb.rpc).toHaveBeenCalledWith(
      "record_agency_payment",
      expect.objectContaining({
        p_request_id: "req-1",
        p_allocations: [{ bill_id: "b1", amount: 40000 }],
      }),
    );
  });

  it("a retry the database recognises is reported as the payment saved earlier", async () => {
    const { sb } = client({
      rpc: { data: { id: "p1", voucher_number: "KH-PV-2026-0001", repeat: true } },
    });
    expect(await recordAgencyPayment(sb, pay)).toMatchObject({ kind: "saved", repeat: true });
  });

  it("a refusal saves nothing and keeps the database's plain reason", async () => {
    const { sb } = client({
      rpc: {
        error: {
          message: 'That is more than is left to pay on "Hotels" (PKR 10 left).',
          code: "23514",
        },
      },
    });
    expect(await recordAgencyPayment(sb, pay)).toEqual({
      kind: "refused",
      message: 'That is more than is left to pay on "Hotels" (PKR 10 left).',
    });
  });

  it("never passes on technical database text", () => {
    expect(
      plainReason({ message: "duplicate key value violates unique constraint", code: "23505" }),
    ).toBeNull();
  });

  it("lost answer: looks the payment up by request id BEFORE inviting a retry – found means saved", async () => {
    const { sb, calls } = client({
      rpc: { error: { message: "TypeError: Failed to fetch" } },
      lookup: { data: { id: "p1", voucher_number: "KH-PV-2026-0007" } },
    });
    expect(await recordAgencyPayment(sb, pay)).toEqual({
      kind: "saved",
      id: "p1",
      voucher: "KH-PV-2026-0007",
      repeat: true,
      usedFallback: false,
    });
    expect(calls).toEqual([
      "rpc record_agency_payment req-1",
      "lookup agency_payments request_id=req-1",
    ]);
  });

  it("lost answer and nothing saved: safe to press again (with the same request id)", async () => {
    const { sb } = client({
      rpc: { error: { message: "TypeError: Failed to fetch" } },
      lookup: { data: null },
    });
    expect(await recordAgencyPayment(sb, pay)).toEqual({ kind: "not_saved" });
  });

  it("lost answer and the look-up fails too: unknown, never 'not saved'", async () => {
    const { sb } = client({
      rpc: { error: { message: "TypeError: Failed to fetch" } },
      lookup: { error: { message: "offline" } },
    });
    expect(await recordAgencyPayment(sb, pay)).toEqual({ kind: "unknown" });
  });

  it("the request id already saved something different: reported as such", async () => {
    const { sb } = client({
      rpc: {
        error: {
          message: "This payment request was already used for a different payment.",
          code: "23514",
        },
      },
    });
    expect(await recordAgencyPayment(sb, pay)).toEqual({ kind: "reused" });
  });

  it("before the database update: the older two steps, and a failed second step is reported once as 'partial'", async () => {
    const { sb, calls } = client({
      rpc: {
        error: {
          message: "Could not find the function public.record_agency_payment",
          code: "PGRST202",
        },
      },
      insertPayment: { data: { id: "p9", voucher_number: "KH-PV-2026-0009" } },
      insertAlloc: {
        error: {
          message: "Payment cannot exceed the remaining agency balance of PKR 0.",
          code: "23514",
        },
      },
    });
    expect(await recordAgencyPayment(sb, pay)).toEqual({
      kind: "partial",
      id: "p9",
      voucher: "KH-PV-2026-0009",
      message: "Payment cannot exceed the remaining agency balance of PKR 0.",
    });
    expect(calls.filter((c) => c.startsWith("insert"))).toHaveLength(2);
  });

  it("before the database update, both steps working: saved (fallback)", async () => {
    const { sb } = client({
      rpc: { error: { message: "Could not find the function", code: "PGRST202" } },
      insertPayment: { data: { id: "p9", voucher_number: "KH-PV-2026-0009" } },
    });
    expect(await recordAgencyPayment(sb, pay)).toMatchObject({ kind: "saved", usedFallback: true });
  });
});

describe("allocating an advance later", () => {
  it("saved", async () => {
    const { sb } = client({ rpc: { data: { advance_left: 10000, repeat: false } } });
    expect(await allocateAdvance(sb, "p1", [{ bill_id: "b1", amount: 15000 }], "req-2")).toEqual({
      kind: "saved",
      advanceLeft: 10000,
      repeat: false,
    });
  });
  it("lost answer: checks the allocations saved under this request id", async () => {
    const found = client({
      rpc: { error: { message: "Failed to fetch" } },
      lookupAlloc: { data: [{ id: "x" }] },
    });
    expect(
      await allocateAdvance(found.sb, "p1", [{ bill_id: "b1", amount: 1 }], "req-2"),
    ).toMatchObject({ kind: "saved", repeat: true });
    const none = client({
      rpc: { error: { message: "Failed to fetch" } },
      lookupAlloc: { data: [] },
    });
    expect(await allocateAdvance(none.sb, "p1", [{ bill_id: "b1", amount: 1 }], "req-2")).toEqual({
      kind: "not_saved",
    });
  });
  it("not available before the database update", async () => {
    const { sb } = client({
      rpc: { error: { message: "Could not find the function", code: "PGRST202" } },
    });
    expect(await allocateAdvance(sb, "p1", [{ bill_id: "b1", amount: 1 }], "req-2")).toEqual({
      kind: "unavailable",
    });
  });
});
