import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { AdminI18nContext, adminDicts } from "@/lib/admin-i18n";
import { AgencyTab, InvoicesTab, MoneyOverview, money, type Accounts } from "./admin-accounts";

vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({}) }));

const ym = new Date().toLocaleDateString("en-CA").slice(0, 7);
const data: Accounts = {
  invoices: [
    { id: "a", number: "KH-2026-0001", enquiry_id: null, customer_name: "Ali Khan", customer_phone: "0300-1111111", issue_date: `${ym}-02`, due_date: null, items: [{ description: "21-day Umrah", qty: 2, unit_price: 350000 }], discount: 0, total: 700000, notes: "", cancelled: false, created_at: "" },
    { id: "b", number: "KH-2026-0002", enquiry_id: null, customer_name: "Sara Ahmed", customer_phone: "", issue_date: `${ym}-03`, due_date: null, items: [{ description: "15-day Umrah", qty: 1, unit_price: 250000 }], discount: 0, total: 250000, notes: "", cancelled: false, created_at: "" },
    { id: "c", number: "KH-2026-0003", enquiry_id: null, customer_name: "Cancelled Person", customer_phone: "", issue_date: `${ym}-04`, due_date: null, items: [{ description: "x", qty: 1, unit_price: 999999 }], discount: 0, total: 999999, notes: "", cancelled: true, created_at: "" },
  ],
  payments: [
    { id: "p1", invoice_id: "a", paid_on: `${ym}-05`, amount: 300000, method: "bank", reference: "" },
    { id: "p2", invoice_id: "b", paid_on: `${ym}-05`, amount: 250000, method: "cash", reference: "" },
  ],
  agency: [
    { id: "g1", voucher_number: "KH-PV-2026-0001", agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", paid_from: "", created_at: "", emailed_at: null, emailed_to: null, agency: "Al Noor Visas", invoice_id: "a", paid_on: `${ym}-06`, amount: 100000, method: "bank", reference: "", description: "2 visas" },
    { id: "g2", voucher_number: "KH-PV-2026-0002", agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", paid_from: "", created_at: "", emailed_at: null, emailed_to: null, agency: "Al Noor Visas", invoice_id: null, paid_on: `${ym}-07`, amount: 50000, method: "bank", reference: "", description: "" },
  ],
};

const wrap = (ui: ReactNode) => render(<AdminI18nContext.Provider value={{ lang: "en", t: adminDicts.en, setLang: () => {} }}>{ui}</AdminI18nContext.Provider>);

describe("admin accounts", () => {
  it("shows money totals that ignore cancelled invoices", () => {
    wrap(<MoneyOverview data={data} onOpen={() => {}} />);
    const card = (label: string) => screen.getByText(label).closest("button")!;
    expect(within(card("Sales this month")).getByText(money(950000))).toBeTruthy();
    expect(within(card("Received this month")).getByText(money(550000))).toBeTruthy();
    expect(within(card("Still owed by customers")).getByText(money(400000))).toBeTruthy();
    expect(within(card("Paid to agencies this month")).getByText(money(150000))).toBeTruthy();
    expect(within(card("Rough profit this year")).getByText(money(800000))).toBeTruthy();
  });

  it("lists invoices with status and opens one", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={null} clearPrefill={() => {}} />);
    expect(screen.getByText("Partly paid", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Paid", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Cancelled", { selector: "span" })).toBeTruthy();
    fireEvent.click(screen.getByText("Ali Khan"));
    expect(screen.getByText("Payments received")).toBeTruthy();
    expect(screen.getByText("Paid to agencies for this booking")).toBeTruthy();
    expect(screen.getByText("Left after agency payments").parentElement!.textContent).toContain(money(600000));
  });

  it("filters invoices that still owe money", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={null} clearPrefill={() => {}} />);
    fireEvent.change(screen.getByLabelText(adminDicts.en.filterLabel), { target: { value: "owing" } });
    expect(screen.queryByText("Sara Ahmed")).toBeNull();
    expect(screen.getByText("Ali Khan")).toBeTruthy();
  });

  it("opens a new invoice prefilled from an enquiry", () => {
    wrap(<InvoicesTab data={data} reload={async () => {}} prefill={{ enquiry_id: "e1", customer_name: "Bilal", customer_phone: "0311-2222222", description: "Extended Umrah", qty: 3 }} clearPrefill={() => {}} />);
    expect((screen.getByDisplayValue("Bilal") as HTMLInputElement).value).toBe("Bilal");
    expect(screen.getByDisplayValue("Extended Umrah")).toBeTruthy();
    expect(screen.getByDisplayValue("3")).toBeTruthy();
  });

  it("shows agency payment records first, with search by customer and sorting", () => {
    wrap(<AgencyTab data={data} reload={async () => {}} />);
    expect(screen.queryByText(adminDicts.en.acAgEmailAfter)).toBeNull(); // form is closed
    expect(screen.getByText("KH-PV-2026-0001")).toBeTruthy();
    expect(screen.getByText("KH-PV-2026-0002")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(adminDicts.en.acAgSearchPh), { target: { value: "ali khan" } });
    expect(screen.getByText("KH-PV-2026-0001")).toBeTruthy();
    expect(screen.queryByText("KH-PV-2026-0002")).toBeNull();
    fireEvent.click(screen.getByText(adminDicts.en.acAgClear));
    fireEvent.change(screen.getByLabelText(adminDicts.en.acAgSort), { target: { value: "amountAsc" } });
    const nums = screen.getAllByText(/KH-PV-2026-000/).map((n) => n.textContent);
    expect(nums).toEqual(["KH-PV-2026-0002", "KH-PV-2026-0001"]);
  });

  it("fills saved agency details when a known agency is chosen", () => {
    const withDetails: Accounts = { ...data, agency: data.agency.map((a, i) => (i === 1 ? { ...a, agency_email: "accounts@alnoor.pk", agency_contact: "Imran" } : a)) };
    wrap(<AgencyTab data={withDetails} reload={async () => {}} />);
    fireEvent.click(screen.getByText(adminDicts.en.acAgAdd));
    const name = screen.getByPlaceholderText(adminDicts.en.acAgNamePh);
    fireEvent.change(name, { target: { value: "al noor visas" } });
    expect(screen.getByDisplayValue("accounts@alnoor.pk")).toBeTruthy();
    expect(screen.getByDisplayValue("Imran")).toBeTruthy();
    fireEvent.change(name, { target: { value: "Another Agency" } });
    expect(screen.queryByDisplayValue("accounts@alnoor.pk")).toBeNull();
  });
});
