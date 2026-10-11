import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Handler } from "@/test/fake-supabase";

// Audit 2026-10-12, P0-1: a failed load must never let built-in sample content be published over the real website.
let handler: Handler = () => ({});
let fake = fakeSupabase((c) => handler(c));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => fake.client }));

import { useSiteContent } from "./use-site-content";

const LIVE_PAYMENT = {
  bankName: "Meezan Bank",
  accountTitle: "Karwan-e-Hasnat",
  accountNumber: "0101",
  iban: "",
  jazzCash: "",
  easypaisa: "",
  instalmentNote: { en: "", ur: "" },
};
const rows = [{ key: "payment", value: LIVE_PAYMENT, updated_at: "2026-10-10T10:00:00+00:00" }];

beforeEach(() => {
  handler = () => ({});
  fake = fakeSupabase((c) => handler(c));
});

describe("website content in the admin", () => {
  it("a failed load gives an error state, no content, and saving is refused without touching the database", async () => {
    handler = () => ({ error: { message: "Failed to fetch" } });
    const { result } = renderHook(() => useSiteContent());
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.content).toBeNull();
    expect(result.current.error).toBe("Failed to fetch");

    let res: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      res = await result.current.save("payment", { ...LIVE_PAYMENT, bankName: "" });
    });
    expect(res).toEqual({ ok: false, reason: "not_loaded" });
    expect(fake.calls.filter((c) => c.op === "upsert")).toHaveLength(0);
  });

  it("Try again after a failure loads the real content and saving works", async () => {
    let fail = true;
    handler = (c) => {
      if (c.op === "select" && c.filters.length === 0)
        return fail ? { error: { message: "offline" } } : { data: rows };
      if (c.op === "select") return { data: { updated_at: "2026-10-10T10:00:00+00:00" } };
      if (c.op === "upsert") return { data: { updated_at: "2026-10-12T09:00:00+00:00" } };
      return {};
    };
    const { result } = renderHook(() => useSiteContent());
    await waitFor(() => expect(result.current.status).toBe("error"));
    fail = false;
    await act(async () => {
      await result.current.load();
    });
    expect(result.current.status).toBe("ready");
    expect(result.current.content?.payment.bankName).toBe("Meezan Bank");

    let res: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      res = await result.current.save("payment", { ...LIVE_PAYMENT, iban: "PK00" });
    });
    expect(res).toEqual({ ok: true });
    expect(result.current.content?.payment.iban).toBe("PK00");
    expect(result.current.savedAt.payment).toBe("2026-10-12T09:00:00+00:00");
  });

  it("a failed refresh keeps the content already on screen", async () => {
    let fail = false;
    handler = () => (fail ? { error: { message: "offline" } } : { data: rows });
    const { result } = renderHook(() => useSiteContent());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    fail = true;
    await act(async () => {
      await result.current.load();
    });
    expect(result.current.status).toBe("ready");
    expect(result.current.error).toBe("offline");
    expect(result.current.content?.payment.bankName).toBe("Meezan Bank");
  });

  it("refuses to overwrite a section that was saved somewhere else after it was loaded", async () => {
    handler = (c) => {
      if (c.op === "select" && c.filters.length === 0) return { data: rows };
      if (c.op === "select") return { data: { updated_at: "2026-10-11T08:00:00+00:00" } }; // newer than what we loaded
      return {};
    };
    const { result } = renderHook(() => useSiteContent());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    let res: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      res = await result.current.save("payment", LIVE_PAYMENT);
    });
    expect(res).toEqual({ ok: false, reason: "conflict" });
    expect(fake.calls.filter((c) => c.op === "upsert")).toHaveLength(0);
  });

  it("an older, slower answer can't overwrite a newer one", async () => {
    const resolvers: Array<(a: { data: unknown }) => void> = [];
    handler = () => new Promise((r) => resolvers.push(r));
    const { result } = renderHook(() => useSiteContent());
    await waitFor(() => expect(resolvers).toHaveLength(1));
    let second: Promise<boolean> | undefined;
    act(() => {
      second = result.current.load();
    });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    await act(async () => {
      resolvers[1]!({
        data: [{ key: "payment", value: { ...LIVE_PAYMENT, bankName: "NEW" }, updated_at: "b" }],
      });
      await second;
    });
    await act(async () => {
      resolvers[0]!({
        data: [{ key: "payment", value: { ...LIVE_PAYMENT, bankName: "OLD" }, updated_at: "a" }],
      });
    });
    expect(result.current.content?.payment.bankName).toBe("NEW");
  });

  it("a failed publish reports the error and changes nothing", async () => {
    handler = (c) => {
      if (c.op === "select" && c.filters.length === 0) return { data: rows };
      if (c.op === "select") return { data: { updated_at: "2026-10-10T10:00:00+00:00" } };
      if (c.op === "upsert") return { error: { message: "permission denied" } };
      return {};
    };
    const { result } = renderHook(() => useSiteContent());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    let res: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      res = await result.current.save("payment", { ...LIVE_PAYMENT, bankName: "X" });
    });
    expect(res).toEqual({ ok: false, reason: "error", message: "permission denied" });
    expect(result.current.content?.payment.bankName).toBe("Meezan Bank");
  });
});
