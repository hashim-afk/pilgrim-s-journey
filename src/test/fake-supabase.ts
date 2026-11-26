/**
 * A tiny stand-in for the Supabase client in tests: every query is answered by `handler`, which sees the table,
 * the operation and anything sent. Chain methods (select, order, eq, limit…) just record and return the builder;
 * awaiting the builder (or .single()/.maybeSingle()) asks the handler. Calls are recorded in `calls` in order.
 */
export type Op = "select" | "insert" | "upsert" | "update" | "delete" | "rpc" | "storage.remove";
export type Call = { table: string; op: Op; payload?: unknown; filters: Array<[string, unknown]>; range?: [number, number] };
export type Answer = { data?: unknown; error?: { message: string; code?: string } | null };
export type Handler = (call: Call) => Answer | Promise<Answer>;

export function fakeSupabase(handler: Handler) {
  const calls: Call[] = [];
  const answer = async (call: Call) => {
    calls.push(call);
    const a = await handler(call);
    // .range(from, to) pages a list the way Supabase does: the handler answers with the whole list.
    const data = call.range && Array.isArray(a.data) ? a.data.slice(call.range[0], call.range[1] + 1) : a.data;
    return { data: data ?? null, error: a.error ?? null };
  };
  function builder(table: string) {
    const call: Call = { table, op: "select", filters: [] };
    const b = {
      select: () => b,
      order: () => b,
      limit: () => b,
      range: (from: number, to: number) => {
        call.range = [from, to];
        return b;
      },
      eq: (col: string, v: unknown) => {
        call.filters.push([col, v]);
        return b;
      },
      insert: (payload: unknown) => {
        call.op = "insert";
        call.payload = payload;
        return b;
      },
      upsert: (payload: unknown) => {
        call.op = "upsert";
        call.payload = payload;
        return b;
      },
      update: (payload: unknown) => {
        call.op = "update";
        call.payload = payload;
        return b;
      },
      delete: () => {
        call.op = "delete";
        return b;
      },
      single: () => answer(call),
      maybeSingle: () => answer(call),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
        answer(call).then(ok, bad),
    };
    return b;
  }
  const client = {
    from: (table: string) => builder(table),
    rpc: (fn: string, args: unknown) =>
      answer({ table: fn, op: "rpc", payload: args, filters: [] }),
    storage: {
      from: (bucket: string) => ({
        remove: (paths: string[]) =>
          answer({ table: bucket, op: "storage.remove", payload: paths, filters: [] }),
      }),
    },
  };
  return { client, calls };
}
