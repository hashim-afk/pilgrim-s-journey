import { describe, expect, it } from "vitest";
import { amountInWords, buildVoucherHtml, numberToWords, type VoucherData } from "./voucher";

describe("voucher", () => {
  it("writes amounts in Pakistani words", () => {
    expect(numberToWords(710000)).toBe("Seven Lakh Ten Thousand");
    expect(numberToWords(12534567)).toBe("One Crore Twenty-Five Lakh Thirty-Four Thousand Five Hundred Sixty-Seven");
    expect(numberToWords(99)).toBe("Ninety-Nine");
    expect(amountInWords(1500.5)).toBe("Pakistani Rupees One Thousand Five Hundred and Fifty Paisa Only");
  });

  it("includes the standard voucher details and escapes text", () => {
    const v: VoucherData = {
      voucher_number: "KH-PV-2026-0001", paid_on: "2026-10-06", created_at: "2026-10-06T05:00:00Z", amount: 250000, method: "cheque",
      reference: "000123", paid_from: "Meezan Bank ending 1234", description: "4 Umrah visas <b>", agency: "Al Noor & Co",
      agency_contact: "Imran", agency_phone: "0300-1234567", agency_email: "a@b.com", agency_address: "Lahore", invoice_number: "KH-2026-0001",
    };
    const html = buildVoucherHtml(v, { name: "Karwan-e-Hasnat Travel & Tours", nameUr: "", address: "Rawalpindi", phone: "051", whatsapp: "", email: "x@y.com", licence: "LHR/7826", ntn: "", chiefExecutive: "Safdar Abbasi", logoUrl: "" });
    for (const s of ["PAYMENT VOUCHER", "KH-PV-2026-0001", "PKR 250,000", "Two Lakh Fifty Thousand", "Cheque number", "000123", "Meezan Bank ending 1234", "KH-2026-0001", "Authorised signature", "Received by", "LHR/7826", "Al Noor &amp; Co", "&lt;b&gt;"]) {
      expect(html).toContain(s);
    }
    expect(html).not.toContain("window.print");
  });
});

import { buildReceiptHtml, buildStatementHtml, reminderMessage, statementRows } from "./documents";
const B = { name: "Karwan-e-Hasnat Travel & Tours", nameUr: "", address: "Rawalpindi", phone: "051-4853348", whatsapp: "", email: "x@y.com", licence: "LHR/7826", ntn: "", chiefExecutive: "", logoUrl: "" };

describe("documents", () => {
  it("receipt shows amount, paid to date and balance", () => {
    const html = buildReceiptHtml({ receipt_number: "KH-RC-2026-0003", paid_on: "2026-10-06", amount: 200000, method: "bank", reference: "TRX1", customer_name: "Ali", customer_phone: "0300", invoice_number: "KH-2026-0001", group_name: "Ramadan", invoice_total: 700000, paid_to_date: 500000 }, B);
    for (const s of ["PAYMENT RECEIPT", "KH-RC-2026-0003", "PKR 200,000", "Two Lakh", "KH-2026-0001", "PKR 500,000", "PKR 200,000"]) expect(html).toContain(s);
    expect(html).toContain("Balance remaining");
  });
  it("reminder includes balance and payment details in both languages", () => {
    const pay = { bankName: "Meezan Bank", accountTitle: "Karwan", accountNumber: "0101", iban: "", jazzCash: "0300", easypaisa: "" };
    const r = { customer_name: "Ali", invoice_number: "KH-2026-0001", total: 700000, paid: 300000, due_date: "2020-01-01" };
    const en = reminderMessage(r, pay, B, "en");
    expect(en).toContain("overdue"); expect(en).toContain("PKR 400,000"); expect(en).toContain("Meezan Bank"); expect(en).toContain("JazzCash: 0300");
    const ur = reminderMessage(r, pay, B, "ur");
    expect(ur).toContain("واجب الادا"); expect(ur).toContain("PKR 400,000");
  });
  it("statement shows amounts due, payments and a running balance", () => {
    const s = { agency: "Al Noor", agency_contact: "", agency_address: "", agency_email: "", agency_phone: "", from: "2026-01-01", to: "2026-12-31", opening: 20000,
      entries: [
        { date: "2026-03-01", kind: "payment" as const, ref: "KH-PV-2026-0001", method: "bank", reference: "", description: "visas", booking: "", amount: 100000 },
        { date: "2026-02-01", kind: "bill" as const, ref: "Package", description: "Hotels + visa", booking: "KH-2026-0001", amount: 150000 },
      ] };
    const r = statementRows(s);
    expect(r.rows.map((x) => x.balance)).toEqual([170000, 70000]);
    expect(r.closing).toBe(70000);
    const html = buildStatementHtml(s, B);
    expect(html).toContain("Balance we owe you"); expect(html).toContain("PKR 70,000"); expect(html).toContain("Opening balance");
    expect(html.indexOf("Hotels + visa")).toBeLessThan(html.indexOf("KH-PV-2026-0001")); // oldest first
  });
});
