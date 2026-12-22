import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { AdminI18nContext, adminDicts, fill } from "@/lib/admin-i18n";
import { checkInvoicePayment, fieldForServerError, parseAmount } from "@/lib/payment-checks";
import { fakeSupabase, type Handler } from "@/test/fake-supabase";

// Audit 2026-10-12, P0-2: invoice payments can't be more than what's owed, are checked by the field,
// and one click (or two fast ones) records exactly one payment.
let handler: Handler = () => ({});
let fake = fakeSupabase((c) => handler(c));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => fake.client }));

import { InvoicesTab, money, type Accounts, type AccountsCtx } from "./admin-accounts";

const t = adminDicts.en;
const ym = new Date().toLocaleDateString("en-CA").slice(0, 7);
const inv = (id: string, name: string, total: number, cancelled = false) => ({
  id,
  number: `KH-2026-00${id}`,
  enquiry_id: null,
  customer_name: name,
  customer_phone: "",
  issue_date: `${ym}-02`,
  due_date: null,
  items: [{ description: "Umrah", qty: 1, unit_price: total }],
  discount: 0,
  total,
  notes: "",
  cancelled,
  created_at: "",
  customer_email: "",
  group_name: "",
  last_reminded_at: null,
});
const data: Accounts = {
  invoices: [inv("11", "Hamza Ali", 707500), inv("12", "Cancelled Person", 100000, true)],
  payments: [
    {
      id: "p1",
      receipt_number: "KH-RC-2026-0001",
      created_at: "",
      invoice_id: "11",
      paid_on: `${ym}-05`,
      amount: 300000,
      method: "bank",
      reference: "",
    },
  ],
  agency: [],
  attachments: [],
  agencies: [],
  bills: [],
  allocations: [],
  tickets: [],
  ticketPayments: [],
};
const ctx: AccountsCtx = {
  payment: {
    bankName: "",
    accountTitle: "",
    accountNumber: "",
    iban: "",
    jazzCash: "",
    easypaisa: "",
  },
  groups: [],
};
const wrap = (ui: ReactNode) =>
  render(
    <AdminI18nContext.Provider value={{ lang: "en", t, setLang: () => {} }}>
      {ui}
    </AdminI18nContext.Provider>,
  );

function openPaymentForm(name = "Hamza Ali", reload = vi.fn(async () => {})) {
  wrap(
    <InvoicesTab data={data} reload={reload} prefill={null} clearPrefill={() => {}} ctx={ctx} />,
  );
  fireEvent.click(screen.getByText(name));
  const open = screen.queryAllByRole("button", { name: new RegExp(t.acPayAdd) })[0];
  if (open) fireEvent.click(open);
  return reload;
}
const amountBox = () => document.getElementById("pay-amount") as HTMLInputElement;
const saveButton = () => screen.getAllByRole("button", { name: new RegExp(t.acPayAdd) }).at(-1)!;
// Payments are saved through the record_invoice_payment database function (one atomic, retry-safe call).
const inserts = () =>
  fake.calls.filter((c) => c.table === "record_invoice_payment" && c.op === "rpc");
const sent = (i: number) =>
  fake.calls.filter((c) => c.table === "record_invoice_payment")[i]!.payload as {
    p_amount: number;
    p_request_id: string;
  };

beforeEach(() => {
  handler = () => ({});
  fake = fakeSupabase((c) => handler(c));
});

describe("payment checks", () => {
  it("reads amounts the way people type them", () => {
    expect(parseAmount("407500")).toBe(407500);
    expect(parseAmount("407,500")).toBe(407500);
    expect(parseAmount("100.50")).toBe(100.5);
    for (const bad of ["", "abc", "-5", "1e5", "10.555", "12a"])
      expect(parseAmount(bad)).toBeNull();
  });
  it("accepts part and exact payments, refuses zero, negative, malformed and too much", () => {
    const base = { date: "2026-10-12", balance: 407500, cancelled: false };
    expect(checkInvoicePayment({ ...base, amountText: "100000" }).ok).toBe(true);
    expect(checkInvoicePayment({ ...base, amountText: "407500" }).ok).toBe(true);
    expect(checkInvoicePayment({ ...base, amountText: "407500.01" }).errors.amount).toBe(
      "too_much",
    );
    expect(checkInvoicePayment({ ...base, amountText: "0" }).errors.amount).toBe("bad");
    expect(checkInvoicePayment({ ...base, amountText: "-1" }).errors.amount).toBe("bad");
    expect(checkInvoicePayment({ ...base, amountText: "lots" }).errors.amount).toBe("bad");
    expect(checkInvoicePayment({ ...base, amountText: "10", date: "" }).errors.date).toBe(
      "missing",
    );
  });
  it("refuses any payment on a fully paid or cancelled invoice", () => {
    expect(
      checkInvoicePayment({ amountText: "1", date: "2026-10-12", balance: 0, cancelled: false })
        .errors.amount,
    ).toBe("too_much");
    expect(
      checkInvoicePayment({ amountText: "1", date: "2026-10-12", balance: 5, cancelled: true })
        .errors.invoice,
    ).toBe("cancelled");
  });
  it("puts database refusals next to the right field", () => {
    expect(fieldForServerError("Payment cannot exceed the remaining balance of PKR 7,500.")).toBe(
      "amount",
    );
    expect(
      fieldForServerError("This invoice is cancelled. Restore it before recording a payment."),
    ).toBe("invoice");
    expect(fieldForServerError("JWT expired")).toBeNull();
  });
});

describe("recording a payment on an invoice", () => {
  it("shows the most that can be recorded", () => {
    openPaymentForm();
    expect(screen.getByText(fill(t.acPayUpTo, { amount: money(407500) }))).toBeTruthy();
  });

  it("an overpayment is stopped by the field and nothing is sent", async () => {
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "500000" } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(fill(t.acPayTooMuch, { amount: money(407500) }))).toBeTruthy();
    expect(amountBox().getAttribute("aria-invalid")).toBe("true");
    expect(amountBox().getAttribute("aria-describedby")).toContain("pay-amount-err");
    expect(inserts()).toHaveLength(0);
  });

  it("a malformed or zero amount is stopped by the field", async () => {
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "0" } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(t.acPayBadAmount)).toBeTruthy();
    expect(inserts()).toHaveLength(0);
  });

  it("the exact balance is recorded once, then the list is refreshed", async () => {
    handler = () => ({ data: null });
    const reload = openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "407,500" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(inserts()).toHaveLength(1);
    expect(sent(0).p_amount).toBe(407500);
  });

  it("two quick clicks record one payment", async () => {
    let release: () => void = () => {};
    handler = (c) =>
      c.op === "rpc"
        ? new Promise((r) => {
            release = () => r({ data: null });
          })
        : {};
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "1000" } });
    const btn = saveButton();
    fireEvent.click(btn);
    fireEvent.click(btn);
    await act(async () => {
      release();
    });
    expect(inserts()).toHaveLength(1);
  });

  it("if someone else recorded a payment meanwhile, the database refusal shows by the amount and the form stays usable", async () => {
    handler = (c) =>
      c.op === "rpc"
        ? {
            error: {
              message: "Payment cannot exceed the remaining balance of PKR 7,500.",
              code: "23514",
            },
          }
        : {};
    const reload = openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "100000" } });
    fireEvent.click(saveButton());
    expect(
      await screen.findByText("Payment cannot exceed the remaining balance of PKR 7,500."),
    ).toBeTruthy();
    expect(amountBox().value).toBe("100000"); // the typed amount is kept
    expect(saveButton()).not.toBeDisabled();
    expect(reload).toHaveBeenCalled(); // balance refreshed so the hint is right again
  });

  it("a cancelled invoice offers no way to record a payment", () => {
    const onlyCancelled = { ...data, invoices: [data.invoices[1]!], payments: [] };
    wrap(
      <InvoicesTab
        data={onlyCancelled}
        reload={async () => {}}
        prefill={null}
        clearPrefill={() => {}}
        ctx={ctx}
      />,
    );
    // The list opens on "To collect"; a cancelled invoice is under "All invoices".
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${adminDicts.en.acFilterAll}`) }));
    fireEvent.click(screen.getByText("Cancelled Person"));
    expect(screen.getAllByText(t.acSt_cancelled).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: new RegExp(t.acPayAdd) })).toBeNull();
  });

  it("a retry of the same payment sends the same request id, so the database can't save it twice", async () => {
    let n = 0;
    handler = (c) => (c.op === "rpc" && n++ === 0 ? { error: { message: "Failed to fetch" } } : {});
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "5000" } });
    fireEvent.click(saveButton());
    // The answer was lost: the screen must not claim the payment wasn't saved.
    expect(await screen.findByText(t.acPayUnknownSafe)).toBeTruthy();
    expect(screen.queryByText(/Payment not saved/)).toBeNull();
    fireEvent.click(saveButton());
    await waitFor(() => expect(inserts()).toHaveLength(2));
    expect(sent(1).p_request_id).toBe(sent(0).p_request_id);
  });

  it("a lost answer on the old saving path says to check the list, without promising it can't be saved twice", async () => {
    handler = (c) =>
      c.op === "rpc"
        ? {
            error: {
              message: "Could not find the function public.record_invoice_payment",
              code: "PGRST202",
            },
          }
        : c.op === "insert"
          ? { error: { message: "TypeError: Failed to fetch" } }
          : {};
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "5000" } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(t.acPayUnknown)).toBeTruthy();
    expect(screen.queryByText(t.acPayUnknownSafe)).toBeNull();
  });

  it("closing and reopening the form after a lost answer starts a new payment (new request id)", async () => {
    let n = 0;
    handler = (c) => (c.op === "rpc" && n++ === 0 ? { error: { message: "Failed to fetch" } } : {});
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "5000" } });
    fireEvent.click(saveButton());
    await screen.findByText(t.acPayUnknownSafe);
    fireEvent.click(screen.getByRole("button", { name: t.close }));
    fireEvent.click(screen.queryAllByRole("button", { name: new RegExp(t.acPayAdd) })[0]!);
    fireEvent.change(amountBox(), { target: { value: "5000" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(inserts()).toHaveLength(2));
    expect(sent(1).p_request_id).not.toBe(sent(0).p_request_id);
  });

  it("if an earlier attempt from this form was saved with other details, says so and starts a new request id", async () => {
    let n = 0;
    handler = (c) =>
      c.op === "rpc" && n++ === 0
        ? {
            error: {
              message: "This payment request was already used for a different payment.",
              code: "23514",
            },
          }
        : {};
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "5000" } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(t.acPayEarlierSaved)).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(inserts()).toHaveLength(2));
    expect(sent(1).p_request_id).not.toBe(sent(0).p_request_id);
  });

  it("the next payment after a saved one gets a new request id", async () => {
    handler = () => ({});
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "5000" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(inserts()).toHaveLength(1));
    const open = screen.queryAllByRole("button", { name: new RegExp(t.acPayAdd) })[0]!;
    fireEvent.click(open);
    fireEvent.change(amountBox(), { target: { value: "6000" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(inserts()).toHaveLength(2));
    expect(sent(1).p_request_id).not.toBe(sent(0).p_request_id);
  });

  it("before the database update is applied, falls back to the old way of saving", async () => {
    handler = (c) =>
      c.op === "rpc"
        ? {
            error: {
              message: "Could not find the function public.record_invoice_payment",
              code: "PGRST202",
            },
          }
        : {};
    openPaymentForm();
    fireEvent.change(amountBox(), { target: { value: "5000" } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(fake.calls.some((c) => c.table === "invoice_payments" && c.op === "insert")).toBe(
        true,
      ),
    );
  });
});
