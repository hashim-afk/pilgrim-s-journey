/**
 * Payment voucher (proof of payment) sent to agencies Karwan-e-Hasnat pays.
 * Self-contained: no imports, so the same file is also used by the
 * `send-voucher` Supabase Edge Function (copy kept in supabase/functions/send-voucher/voucher.ts).
 */

export type VoucherBusiness = {
  name: string; nameUr: string; address: string; phone: string; whatsapp: string; email: string;
  licence: string; ntn: string; chiefExecutive: string; logoUrl: string;
};

export type VoucherData = {
  voucher_number: string;
  paid_on: string; // YYYY-MM-DD
  created_at: string;
  amount: number;
  method: string;
  reference: string;
  paid_from: string;
  description: string;
  agency: string;
  agency_contact: string;
  agency_phone: string;
  agency_email: string;
  agency_address: string;
  invoice_number: string | null;
};

const METHOD_NAMES: Record<string, string> = {
  cash: "Cash", bank: "Bank transfer", jazzcash: "JazzCash", easypaisa: "Easypaisa", cheque: "Cheque", other: "Other",
};

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  const t = TENS[Math.floor(n / 10)] ?? "";
  const o = ONES[n % 10] ?? "";
  return o ? `${t}-${o}` : t;
}
function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", rest ? belowHundred(rest) : ""].filter(Boolean).join(" ");
}

/** Pakistani style (crore / lakh): 710000 -> "Seven Lakh Ten Thousand". */
export function numberToWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000); n %= 10_000_000;
  const lakh = Math.floor(n / 100_000); n %= 100_000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${crore >= 100 ? numberToWords(crore) : belowHundred(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (n) parts.push(belowThousand(n));
  return parts.join(" ");
}

export function amountInWords(amount: number): string {
  const rupees = Math.floor(amount);
  const paisa = Math.round((amount - rupees) * 100);
  return `Pakistani Rupees ${numberToWords(rupees)}${paisa ? ` and ${numberToWords(paisa)} Paisa` : ""} Only`;
}

export const formatPKR = (n: number) =>
  `PKR ${n.toLocaleString("en-PK", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const longDate = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function voucherSubject(v: VoucherData, b: VoucherBusiness) {
  return `Payment voucher ${v.voucher_number} – ${formatPKR(v.amount)} – ${b.name}`;
}

/** Full HTML document. `forPrint` adds an auto-print script. Also used as the email body. */
export function buildVoucherHtml(v: VoucherData, b: VoucherBusiness, opts: { forPrint?: boolean } = {}): string {
  const row = (label: string, value: string) => (value ? `<tr><th>${esc(label)}</th><td>${value}</td></tr>` : "");
  const agencyLines = [
    `<strong>${esc(v.agency)}</strong>`,
    v.agency_contact ? `Attn: ${esc(v.agency_contact)}` : "",
    v.agency_address ? esc(v.agency_address) : "",
    v.agency_phone ? `Phone: ${esc(v.agency_phone)}` : "",
    v.agency_email ? `Email: ${esc(v.agency_email)}` : "",
  ].filter(Boolean).join("<br>");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Payment voucher ${esc(v.voucher_number)} - ${esc(v.agency)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700;800&family=Marcellus&display=swap">
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: Manrope, "Segoe UI", Arial, sans-serif; color: #14243F; margin: 0; padding: 0; font-size: 13px; line-height: 1.5; background: #ffffff; }
  .wrap { max-width: 760px; margin: 0 auto; padding: 8px; }
  .head { border-bottom: 3px solid #0E2240; padding-bottom: 12px; width: 100%; }
  .head td { vertical-align: top; }
  .brand h1 { margin: 0; font-size: 19px; color: #0E2240; }
  .ur { font-size: 15px; direction: rtl; }
  .muted { color: #4A5568; font-size: 12px; }
  .title { text-align: right; }
  .title h2 { margin: 0; font-size: 22px; letter-spacing: 2px; color: #0E2240; white-space: nowrap; }
  .sub { font-size: 11px; color: #4A5568; letter-spacing: .5px; }
  .stamp { display: inline-block; margin-top: 6px; padding: 2px 10px; border: 1.5px solid #1D6B42; color: #1D6B42; border-radius: 999px; font-weight: 700; font-size: 11px; letter-spacing: 1px; }
  .parties { width: 100%; margin: 16px 0; border-collapse: separate; border-spacing: 0; }
  .parties td { width: 50%; vertical-align: top; padding: 10px 12px; background: #F6F2E9; }
  .parties h4 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #4A5568; }
  .amount { margin: 14px 0; padding: 14px 16px; border: 2px solid #0E2240; border-radius: 8px; }
  .amount .fig { font-size: 26px; font-weight: 800; color: #0E2240; }
  .amount .words { margin-top: 2px; font-style: italic; }
  table.details { width: 100%; border-collapse: collapse; margin-top: 6px; }
  table.details th { width: 36%; text-align: left; font-weight: 600; color: #4A5568; padding: 7px 10px; border-bottom: 1px solid #E4DCCB; vertical-align: top; }
  table.details td { padding: 7px 10px; border-bottom: 1px solid #E4DCCB; }
  .sign { width: 100%; margin-top: 46px; }
  .sign td { width: 50%; padding: 0 12px; vertical-align: bottom; }
  .line { border-top: 1px solid #14243F; padding-top: 4px; font-size: 12px; }
  .foot { margin-top: 26px; border-top: 1px solid #E4DCCB; padding-top: 10px; font-size: 11px; color: #4A5568; text-align: center; }

  h1, h2, .title h2, .brand h1 { font-family: Marcellus, Georgia, "Times New Roman", serif; font-weight: 400; }
</style></head><body><div class="wrap">
<table class="head" role="presentation"><tr>
  <td class="brand">
    <table role="presentation"><tr>
      <td style="padding-right:12px"><img src="${esc(b.logoUrl)}" alt="" width="70" height="70" style="display:block;width:70px;height:70px;object-fit:contain"></td>
      <td><h1>${esc(b.name)}</h1><div class="ur">${esc(b.nameUr)}</div>
        <div class="muted">${esc(b.address)}</div>
        <div class="muted">Phone ${esc(b.phone)} · WhatsApp ${esc(b.whatsapp)} · ${esc(b.email)}</div>
        <div class="muted">Govt. Licence ${esc(b.licence)}${b.ntn ? ` · NTN ${esc(b.ntn)}` : ""}</div></td>
    </tr></table>
  </td>
  <td class="title"><h2>PAYMENT VOUCHER</h2><div class="sub">PROOF OF PAYMENT</div>
    <div style="margin-top:6px"><strong>${esc(v.voucher_number)}</strong></div>
    <div class="muted">Date: ${longDate(v.paid_on)}</div>
    <span class="stamp">PAID</span></td>
</tr></table>

<table class="parties" role="presentation"><tr>
  <td><h4>Paid by</h4><strong>${esc(b.name)}</strong><br>${esc(b.address)}<br>Phone: ${esc(b.phone)}</td>
  <td style="border-left:4px solid #ffffff"><h4>Paid to</h4>${agencyLines}</td>
</tr></table>

<div class="amount">
  <div class="muted">Amount paid</div>
  <div class="fig">${esc(formatPKR(v.amount))}</div>
  <div class="words">${esc(amountInWords(v.amount))}</div>
</div>

<table class="details">
  ${row("Payment date", longDate(v.paid_on))}
  ${row("Payment method", esc(METHOD_NAMES[v.method] ?? v.method))}
  ${row(v.method === "cheque" ? "Cheque number" : "Transaction / reference no.", esc(v.reference))}
  ${row("Paid from", esc(v.paid_from))}
  ${row("Purpose of payment", esc(v.description))}
  ${row("Our booking reference", v.invoice_number ? esc(v.invoice_number) : "")}
  ${row("Voucher issued", longDate(v.created_at))}
</table>

<table class="sign" role="presentation"><tr>
  <td><div class="line">Authorised signature<br><span class="muted">for ${esc(b.name)}${b.chiefExecutive ? ` · ${esc(b.chiefExecutive)}, Chief Executive` : ""}</span></div></td>
  <td><div class="line">Received by (name, signature &amp; stamp)<br><span class="muted">for ${esc(v.agency)}</span></div></td>
</tr></table>

<div class="foot">This is a computer-generated payment voucher issued by ${esc(b.name)} as proof of the payment above.<br>
Please check the details and reply within 7 days if anything is incorrect. Kindly share your official receipt for our records.</div>
</div>
${opts.forPrint ? `<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 300); });</script>` : ""}
</body></html>`;
}

/** Plain-text version for email clients that don't show HTML. */
export function buildVoucherText(v: VoucherData, b: VoucherBusiness): string {
  return [
    `Assalam-o-Alaikum${v.agency_contact ? ` ${v.agency_contact}` : ""},`,
    "",
    `Please find below our payment voucher ${v.voucher_number}.`,
    "",
    `Paid to: ${v.agency}`,
    `Amount: ${formatPKR(v.amount)} (${amountInWords(v.amount)})`,
    `Date: ${longDate(v.paid_on)}`,
    `Method: ${METHOD_NAMES[v.method] ?? v.method}${v.reference ? ` – ref ${v.reference}` : ""}`,
    v.description ? `Purpose: ${v.description}` : "",
    v.invoice_number ? `Our booking reference: ${v.invoice_number}` : "",
    "",
    "Please check the details and let us know within 7 days if anything is incorrect, and kindly share your official receipt for our records.",
    "",
    "JazakAllah khair,",
    b.name,
    `${b.phone} · ${b.email}`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}
