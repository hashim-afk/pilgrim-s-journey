import { describe, expect, it } from "vitest";
import { checkAdminAccess } from "./admin-access";

// Each fake answer is one reply from the database function is_admin, in order.
type Reply = { data: unknown; error: unknown } | "throw";
function asker(replies: Reply[]) {
  let calls = 0;
  const ask = () => {
    const r = replies[Math.min(calls++, replies.length - 1)]!;
    return r === "throw" ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(r);
  };
  return { ask, calls: () => calls };
}
const waits: number[] = [];
const opts = { delays: [0, 1000, 3000], sleep: async (ms: number) => { waits.push(ms); } };
const NET = { data: null, error: { message: "TypeError: Failed to fetch" } };
const SERVER = { data: null, error: { message: "internal error", code: "500" } };

describe("checkAdminAccess", () => {
  it("grants access only on an explicit yes", async () => {
    const a = asker([{ data: true, error: null }]);
    expect(await checkAdminAccess(a.ask, opts)).toBe("admin");
    expect(a.calls()).toBe(1);
  });

  it("a genuine no is a denial, at once, and is never retried", async () => {
    const a = asker([{ data: false, error: null }]);
    expect(await checkAdminAccess(a.ask, opts)).toBe("denied");
    expect(a.calls()).toBe(1);
  });

  it("a network failure is not a denial: it asks again and succeeds", async () => {
    const a = asker([NET, { data: true, error: null }]);
    expect(await checkAdminAccess(a.ask, opts)).toBe("admin");
    expect(a.calls()).toBe(2);
  });

  it("a thrown request (no reply at all) is treated like a network failure", async () => {
    const a = asker(["throw", "throw", { data: false, error: null }]);
    expect(await checkAdminAccess(a.ask, opts)).toBe("denied");
    expect(a.calls()).toBe(3);
  });

  it("persistent failure ends as 'error' after three tries, never as access", async () => {
    waits.length = 0;
    const a = asker([NET, SERVER, "throw"]);
    expect(await checkAdminAccess(a.ask, opts)).toBe("error");
    expect(a.calls()).toBe(3);
    expect(waits).toEqual([1000, 3000]);
  });

  it("an unexpected reply (no error, but not true or false) never grants access", async () => {
    for (const data of [null, "true", 1, {}, [true]]) {
      const a = asker([{ data, error: null }]);
      expect(await checkAdminAccess(a.ask, opts)).toBe("error");
    }
  });

  it("an error with data true is still not access", async () => {
    const a = asker([{ data: true, error: { message: "x" } }]);
    expect(await checkAdminAccess(a.ask, opts)).toBe("error");
  });

  it("stops quietly when the check is no longer wanted (signed out, another session)", async () => {
    let stop = false;
    const a = asker([NET, { data: true, error: null }]);
    const p = checkAdminAccess(a.ask, { ...opts, cancelled: () => stop, sleep: async () => { stop = true; } });
    expect(await p).toBeNull();
    expect(a.calls()).toBe(1);
  });
});
