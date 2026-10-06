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
