import { describe, expect, it } from "vitest";
import { buildReceiptHtml, receiptMessage, type ReceiptData } from "./documents";
import type { VoucherBusiness } from "./voucher";

// Regression: printed receipts and WhatsApp receipt messages show the right numbers and escape customer text.
const b: VoucherBusiness = {
  name: "Karwan-e-Hasnat Travel & Tours",
  nameUr: "کاروانِ حسنات",
  address: "6th Road, Rawalpindi",
  phone: "051-4853348",
  whatsapp: "0300-5003232",
  email: "karwanehasnattravel@gmail.com",
  licence: "LHR/7826",
  ntn: "",
  chiefExecutive: "Safdar Abbasi",
  logoUrl: "",
};
const r: ReceiptData = {
  receipt_number: "KH-RC-2026-0025",
  paid_on: "2026-10-05",
  amount: 300000,
  method: "jazzcash",
  reference: "TX123",
  customer_name: "Hamza <Ali>",
  customer_phone: "0300-1234567",
  invoice_number: "KH-2026-0015",
  group_name: "Rabi ul Awal group",
  invoice_total: 707500,
  paid_to_date: 300000,
};

describe("payment receipt", () => {
  it("prints the receipt number, amount, invoice and the balance left", () => {
    const html = buildReceiptHtml(r, b);
    expect(html).toContain("KH-RC-2026-0025");
    expect(html).toContain("KH-2026-0015");
    expect(html).toMatch(/300,000/);
    expect(html).toMatch(/407,500/); // balance remaining
    expect(html).not.toContain("<Ali>"); // customer text is escaped
    expect(html).toContain("&lt;Ali&gt;");
    expect(html).not.toContain("window.print"); // only the print version prints itself
    expect(buildReceiptHtml(r, b, { forPrint: true })).toContain("window.print");
  });
  it("says fully paid when nothing is left", () => {
    expect(buildReceiptHtml({ ...r, paid_to_date: 707500 }, b)).toContain("fully paid");
  });
  it("has an English and an Urdu WhatsApp message with the same numbers", () => {
    for (const lang of ["en", "ur"] as const) {
      const m = receiptMessage(r, b, lang);
      expect(m).toContain("KH-RC-2026-0025");
      expect(m).toMatch(/300,000/);
    }
  });
});
