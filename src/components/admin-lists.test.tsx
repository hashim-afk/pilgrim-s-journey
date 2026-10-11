import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Handler } from "@/test/fake-supabase";

// Audit 2026-10-12, P0-3: a failed request must never look like "no records" (or "everything is paid").
let handler: Handler = () => ({});
let fake = fakeSupabase((c) => handler(c));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => fake.client }));

import { useAccounts } from "./admin-accounts";
import { usePackagesData } from "./admin-packages";

const invoice = {
  id: "a",
  number: "KH-2026-0001",
  customer_name: "Ali",
  customer_phone: "",
  issue_date: "2026-10-01",
  due_date: null,
  items: [],
  discount: 0,
  total: 1000,
  notes: "",
  cancelled: false,
  created_at: "",
};
const ok: Handler = (c) => ({ data: c.table === "invoices" ? [invoice] : [] });

beforeEach(() => {
  handler = () => ({});
  fake = fakeSupabase((c) => handler(c));
});

describe("money records", () => {
  it("successful data", async () => {
    handler = ok;
    const { result } = renderHook(() => useAccounts());
    await waitFor(() => expect(result.current.data?.invoices).toHaveLength(1));
    expect(result.current.error).toBe("");
  });
  it("a successful empty answer is a real empty state", async () => {
    handler = () => ({ data: [] });
    const { result } = renderHook(() => useAccounts());
    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(result.current.data?.invoices).toHaveLength(0);
    expect(result.current.error).toBe("");
  });
  it("a server error is an error, not an empty list", async () => {
    handler = (c) =>
      c.table === "invoice_payments" ? { error: { message: "500 Internal Server Error" } } : ok(c);
    const { result } = renderHook(() => useAccounts());
    await waitFor(() => expect(result.current.error).toBe("500 Internal Server Error"));
    expect(result.current.data).toBeNull();
  });
  it("a network failure during refresh keeps the records on screen", async () => {
    handler = ok;
    const { result } = renderHook(() => useAccounts());
    await waitFor(() => expect(result.current.data?.invoices).toHaveLength(1));
    handler = () => ({ error: { message: "Failed to fetch" } });
    await act(async () => {
      expect(await result.current.reload()).toBe(false);
    });
    expect(result.current.data?.invoices).toHaveLength(1);
    expect(result.current.error).toBe("Failed to fetch");
  });
  it("Try again after a failure shows the records and clears the error", async () => {
    handler = () => ({ error: { message: "Failed to fetch" } });
    const { result } = renderHook(() => useAccounts());
    await waitFor(() => expect(result.current.error).toBe("Failed to fetch"));
    handler = ok;
    await act(async () => {
      expect(await result.current.reload()).toBe(true);
    });
    expect(result.current.data?.invoices).toHaveLength(1);
    expect(result.current.error).toBe("");
  });
});

describe("quotes, hotels and tickets", () => {
  it("a failed load is an error, never three empty lists", async () => {
    handler = () => ({ error: { message: "Failed to fetch" } });
    const { result } = renderHook(() => usePackagesData());
    await waitFor(() => expect(result.current.error).toBe("Failed to fetch"));
    expect(result.current.data).toBeNull();
  });
});

describe("Couldn't load / Try again", () => {
  it("says the page didn't load and retries when asked", async () => {
    const { render, screen, fireEvent } = await import("@testing-library/react");
    const { AdminI18nContext, adminDicts } = await import("@/lib/admin-i18n");
    const { LoadError } = await import("./admin-ui");
    const retry = vi.fn(async () => {});
    render(
      <AdminI18nContext.Provider value={{ lang: "en", t: adminDicts.en, setLang: () => {} }}>
        <LoadError detail="Failed to fetch" onRetry={retry} />
      </AdminI18nContext.Provider>,
    );
    expect(screen.getByRole("alert").textContent).toContain(adminDicts.en.loadFailTitle);
    fireEvent.click(screen.getByRole("button", { name: adminDicts.en.tryAgain }));
    await waitFor(() => expect(retry).toHaveBeenCalledTimes(1));
  });
});
