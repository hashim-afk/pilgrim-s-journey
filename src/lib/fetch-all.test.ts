import { describe, expect, it } from "vitest";
import { fetchAll } from "./fetch-all";

const table = Array.from({ length: 2345 }, (_, i) => ({ id: i }));
/** A server that, like Supabase, never returns more than `cap` rows per request. */
const server = (cap: number) => async (from: number, to: number) => ({ data: table.slice(from, Math.min(to + 1, from + cap)), error: null });

describe("fetchAll", () => {
  it("reads every row past the 1,000-row page limit", async () => {
    const r = await fetchAll(server(1000));
    expect(r.data).toHaveLength(2345);
    expect(r.data!.at(-1)).toEqual({ id: 2344 });
  });
  it("still reads everything when the server's page is smaller than asked", async () => {
    const r = await fetchAll(server(300));
    expect(r.data).toHaveLength(2345);
    expect(new Set(r.data!.map((x) => x.id)).size).toBe(2345);
  });
  it("returns the error instead of a partial list", async () => {
    let n = 0;
    const r = await fetchAll(async (from: number, to: number) => (++n === 2 ? { data: null, error: { message: "boom" } } : { data: table.slice(from, to + 1), error: null }));
    expect(r).toEqual({ data: null, error: { message: "boom" } });
  });
  it("handles an empty table", async () => {
    expect((await fetchAll(async () => ({ data: [], error: null }))).data).toEqual([]);
  });
});
