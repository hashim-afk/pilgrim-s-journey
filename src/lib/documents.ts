/**
 * Customer payment receipts, agency statements and payment-reminder messages.
 * Business details come in as VoucherBusiness (built from site-data.ts in the admin).
 */
import { amountInWords, formatPKR, type VoucherBusiness } from "./voucher";

const METHOD_NAMES: Record<string, string> = {
  cash: "Cash", bank: "Bank transfer", jazzcash: "JazzCash", easypaisa: "Easypaisa", cheque: "Cheque", other: "Other",
};
const METHOD_NAMES_UR: Record<string, string> = {
  cash: "نقد", bank: "بینک ٹرانسفر", jazzcash: "جاز کیش", easypaisa: "ایزی پیسہ", cheque: "چیک", other: "دیگر",
};
export const methodName = (m: string) => METHOD_NAMES[m] ?? m;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
export const longDate = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const URDU_MONTHS = ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"];
const urDate = (d: string) => { const [y, m, day] = d.slice(0, 10).split("-"); return `${Number(day)} ${URDU_MONTHS[Number(m) - 1] ?? ""} ${y}`; };

const BASE_CSS = `
  @page { size: A4; margin: 16mm; }
  body { font-family: Manrope, "Segoe UI", Arial, sans-serif; color: #14243F; margin: 0; font-size: 13px; line-height: 1.5; background: #fff; }
  .wrap { max-width: 760px; margin: 0 auto; padding: 8px; }
  .head { border-bottom: 3px solid #0E2240; padding-bottom: 12px; width: 100%; }
  .head td { vertical-align: top; }
  h1 { margin: 0; font-size: 19px; color: #0E2240; }
  .ur { font-size: 15px; direction: rtl; }
  .muted { color: #4A5568; font-size: 12px; }
  .title { text-align: right; }
  .title h2 { margin: 0; font-size: 22px; letter-spacing: 2px; color: #0E2240; white-space: nowrap; }
  .sub { font-size: 11px; color: #4A5568; letter-spacing: .5px; }
  .stamp { display: inline-block; margin-top: 6px; padding: 2px 10px; border: 1.5px solid #1D6B42; color: #1D6B42; border-radius: 999px; font-weight: 700; font-size: 11px; letter-spacing: 1px; }
  .box { width: 100%; margin: 16px 0; border-collapse: separate; }
  .box td { width: 50%; vertical-align: top; padding: 10px 12px; background: #F6F2E9; }
  .box h4, h4 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #4A5568; }
  .amount { margin: 14px 0; padding: 14px 16px; border: 2px solid #0E2240; border-radius: 8px; }
  .amount .fig { font-size: 26px; font-weight: 800; color: #0E2240; }
  .amount .words { margin-top: 2px; font-style: italic; }
  table.details { width: 100%; border-collapse: collapse; margin-top: 6px; }
  table.details th { width: 38%; text-align: left; font-weight: 600; color: #4A5568; padding: 7px 10px; border-bottom: 1px solid #E4DCCB; vertical-align: top; }
  table.details td { padding: 7px 10px; border-bottom: 1px solid #E4DCCB; }
  table.list { width: 100%; border-collapse: collapse; margin-top: 10px; }
  table.list th { text-align: left; background: #0E2240; color: #fff; padding: 7px 8px; font-size: 12px; }
  table.list td { padding: 7px 8px; border-bottom: 1px solid #E4DCCB; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; }
  .total td { font-weight: 800; border-top: 2px solid #0E2240; border-bottom: none; }
  .sign { width: 100%; margin-top: 46px; }
  .sign td { width: 50%; padding: 0 12px; vertical-align: top; }
  .line { border-top: 1px solid #14243F; padding-top: 4px; font-size: 12px; }
  .foot { margin-top: 26px; border-top: 1px solid #E4DCCB; padding-top: 10px; font-size: 11px; color: #4A5568; text-align: center; }
  h1, h2, .title h2, .brand h1 { font-family: Marcellus, Georgia, "Times New Roman", serif; font-weight: 400; }`;

function header(b: VoucherBusiness, title: string, sub: string, right: string) {
  return `<table class="head" role="presentation"><tr>
  <td><table role="presentation"><tr>
    <td style="padding-right:12px"><img src="${esc(b.logoUrl)}" alt="" width="70" height="70" style="display:block;width:70px;height:70px;object-fit:contain"></td>
    <td><h1>${esc(b.name)}</h1><div class="ur">${esc(b.nameUr)}</div>
      <div class="muted">${esc(b.address)}</div>
      <div class="muted">Phone ${esc(b.phone)} · WhatsApp ${esc(b.whatsapp)} · ${esc(b.email)}</div>
      <div class="muted">Govt. Licence ${esc(b.licence)}${b.ntn ? ` · NTN ${esc(b.ntn)}` : ""}</div></td>
  </tr></table></td>
  <td class="title"><h2>${title}</h2><div class="sub">${sub}</div>${right}</td>
</tr></table>`;
}
const page = (title: string, body: string, forPrint?: boolean) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700;800&family=Marcellus&display=swap"><style>${BASE_CSS}</style></head><body><div class="wrap">${body}</div>${forPrint ? `<script>window.addEventListener("load",function(){setTimeout(function(){window.print();},300);});</script>` : ""}</body></html>`;
const row = (label: string, value: string) => (value ? `<tr><th>${esc(label)}</th><td>${value}</td></tr>` : "");

/* ------------------------------------------------------------------ */
/* Customer payment receipt                                            */
/* ------------------------------------------------------------------ */
export type ReceiptData = {
  receipt_number: string; paid_on: string; amount: number; method: string; reference: string;
  customer_name: string; customer_phone: string; invoice_number: string; group_name: string;
  invoice_total: number; paid_to_date: number; // including this payment
};

export function receiptSubject(r: ReceiptData, b: VoucherBusiness) {
  return `Payment receipt ${r.receipt_number} – ${formatPKR(r.amount)} – ${b.name}`;
}

export function buildReceiptHtml(r: ReceiptData, b: VoucherBusiness, opts: { forPrint?: boolean } = {}) {
  const balance = Math.max(0, r.invoice_total - r.paid_to_date);
  const body = `${header(b, "PAYMENT RECEIPT", "RECEIVED WITH THANKS", `<div style="margin-top:6px"><strong>${esc(r.receipt_number)}</strong></div><div class="muted">Date: ${longDate(r.paid_on)}</div><span class="stamp">RECEIVED</span>`)}
<table class="box" role="presentation"><tr>
  <td><h4>Received from</h4><strong>${esc(r.customer_name)}</strong>${r.customer_phone ? `<br>Phone: ${esc(r.customer_phone)}` : ""}</td>
  <td style="border-left:4px solid #fff"><h4>Received by</h4><strong>${esc(b.name)}</strong><br>${esc(b.address)}</td>
</tr></table>
<div class="amount"><div class="muted">Amount received</div><div class="fig">${esc(formatPKR(r.amount))}</div><div class="words">${esc(amountInWords(r.amount))}</div></div>
<table class="details">
  ${row("Payment date", longDate(r.paid_on))}
  ${row("Payment method", esc(methodName(r.method)))}
  ${row(r.method === "cheque" ? "Cheque number" : "Transaction / reference no.", esc(r.reference))}
  ${row("Against invoice", esc(r.invoice_number))}
  ${row("Group / booking", esc(r.group_name))}
  ${row("Invoice total", esc(formatPKR(r.invoice_total)))}
  ${row("Total paid to date", esc(formatPKR(r.paid_to_date)))}
  <tr><th>Balance remaining</th><td><strong>${esc(formatPKR(balance))}</strong>${balance === 0 ? " &nbsp;(fully paid)" : ""}</td></tr>
</table>
<table class="sign" role="presentation"><tr>
  <td><div class="line">Received by (signature &amp; stamp)<br><span class="muted">for ${esc(b.name)}</span></div></td>
  <td></td>
</tr></table>
<div class="foot">This is a computer-generated receipt issued by ${esc(b.name)}. Please keep it for your records.<br>For any question about this payment, call ${esc(b.phone)}. JazakAllah khair.</div>`;
  return page(`Receipt ${r.receipt_number} - ${r.customer_name}`, body, opts.forPrint);
}

export function receiptMessage(r: ReceiptData, b: VoucherBusiness, lang: "en" | "ur") {
  const balance = Math.max(0, r.invoice_total - r.paid_to_date);
  if (lang === "ur") {
    return [
      `السلام علیکم ${r.customer_name}،`, "",
      `کاروانِ حسنات ٹریول اینڈ ٹورز کو آپ کی ادائیگی موصول ہو گئی ہے۔ جزاک اللہ خیر۔`, "",
      `رسید نمبر: ${r.receipt_number}`,
      `رقم: ${formatPKR(r.amount)}`,
      `تاریخ: ${urDate(r.paid_on)}`,
      `طریقہ: ${METHOD_NAMES_UR[r.method] ?? r.method}`,
      `انوائس: ${r.invoice_number}`,
      `اب تک کل ادائیگی: ${formatPKR(r.paid_to_date)}`,
      balance > 0 ? `باقی رقم: ${formatPKR(balance)}` : "آپ کی مکمل ادائیگی ہو چکی ہے۔", "",
      b.name, b.phone,
    ].join("\n");
  }
  return [
    `Assalam-o-Alaikum ${r.customer_name},`, "",
    `We have received your payment. JazakAllah khair.`, "",
    `Receipt no.: ${r.receipt_number}`,
    `Amount: ${formatPKR(r.amount)}`,
    `Date: ${longDate(r.paid_on)}`,
    `Method: ${methodName(r.method)}`,
    `Invoice: ${r.invoice_number}`,
    `Total paid so far: ${formatPKR(r.paid_to_date)}`,
    balance > 0 ? `Balance remaining: ${formatPKR(balance)}` : "Your invoice is now fully paid.", "",
    b.name, b.phone,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Payment reminder (WhatsApp)                                          */
/* ------------------------------------------------------------------ */
export type PaymentDetails = { bankName: string; accountTitle: string; accountNumber: string; iban: string; jazzCash: string; easypaisa: string };
export type ReminderData = { customer_name: string; invoice_number: string; total: number; paid: number; due_date: string | null;
  /** Set for tickets sold without an invoice: names the flight, and due_date is then the travel date. */
  ticket_route?: string;
};

export function reminderMessage(r: ReminderData, pay: PaymentDetails, b: VoucherBusiness, lang: "en" | "ur") {
  const balance = Math.max(0, r.total - r.paid);
  const ticket = r.ticket_route;
  const overdue = !ticket && !!r.due_date && r.due_date < new Date().toLocaleDateString("en-CA");
  const bank = [pay.bankName, pay.accountTitle, pay.accountNumber, pay.iban].some((v) => v?.trim());
  if (lang === "ur") {
    const lines = [
      `السلام علیکم ${r.customer_name}،`, "",
      `امید ہے آپ خیریت سے ہوں گے۔ یہ آپ ${ticket ? `کے ہوائی ٹکٹ (${ticket})` : `کی انوائس ${r.invoice_number}`} کی ${overdue ? "واجب الادا" : "باقی"} رقم کے بارے میں یاد دہانی ہے۔`, "",
      `کل رقم: ${formatPKR(r.total)}`,
      `ادا شدہ: ${formatPKR(r.paid)}`,
      `باقی رقم: ${formatPKR(balance)}`,
      r.due_date ? `${ticket ? "سفر کی تاریخ" : "ادائیگی کی آخری تاریخ"}: ${urDate(r.due_date)}` : "",
    ];
    if (bank || pay.jazzCash || pay.easypaisa) {
      lines.push("", "ادائیگی کی تفصیلات:");
      if (pay.bankName) lines.push(`بینک: ${pay.bankName}`);
      if (pay.accountTitle) lines.push(`اکاؤنٹ ٹائٹل: ${pay.accountTitle}`);
      if (pay.accountNumber) lines.push(`اکاؤنٹ نمبر: ${pay.accountNumber}`);
      if (pay.iban) lines.push(`IBAN: ${pay.iban}`);
      if (pay.jazzCash) lines.push(`جاز کیش: ${pay.jazzCash}`);
      if (pay.easypaisa) lines.push(`ایزی پیسہ: ${pay.easypaisa}`);
    }
    lines.push("", "ادائیگی کے بعد براہِ کرم رسید / سلپ کی تصویر یہاں بھیج دیں۔ اگر آپ ادائیگی کر چکے ہیں تو اس پیغام کو نظر انداز کر دیں۔", "", "جزاک اللہ خیر،", b.name, b.phone);
    return lines.filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  }
  const lines = [
    `Assalam-o-Alaikum ${r.customer_name},`, "",
    `Hope you are well. This is a gentle reminder about the ${overdue ? "overdue" : "remaining"} balance on your ${ticket ? `air tickets (${ticket})` : `invoice ${r.invoice_number}`}.`, "",
    `Total: ${formatPKR(r.total)}`,
    `Paid: ${formatPKR(r.paid)}`,
    `Balance: ${formatPKR(balance)}`,
    r.due_date ? `${ticket ? "Travel date" : "Due date"}: ${longDate(r.due_date)}` : "",
  ];
  if (bank || pay.jazzCash || pay.easypaisa) {
    lines.push("", "Payment details:");
    if (pay.bankName) lines.push(`Bank: ${pay.bankName}`);
    if (pay.accountTitle) lines.push(`Account title: ${pay.accountTitle}`);
    if (pay.accountNumber) lines.push(`Account number: ${pay.accountNumber}`);
    if (pay.iban) lines.push(`IBAN: ${pay.iban}`);
    if (pay.jazzCash) lines.push(`JazzCash: ${pay.jazzCash}`);
    if (pay.easypaisa) lines.push(`Easypaisa: ${pay.easypaisa}`);
  }
  lines.push("", "After paying, please send a photo of the slip here. If you have already paid, please ignore this message.", "", "JazakAllah khair,", b.name, b.phone);
  return lines.filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}

/* ------------------------------------------------------------------ */
/* Agency statement                                                     */
/* ------------------------------------------------------------------ */
export type StatementEntry = {
  date: string; kind: "bill" | "payment"; ref: string; description: string; booking: string; amount: number;
  method?: string; reference?: string;
};
export type StatementData = {
  agency: string; agency_contact: string; agency_address: string; agency_email: string; agency_phone: string;
  from: string; to: string;
  /** Balance owed before the "from" date (0 when there is no from date). */
  opening: number;
  entries: StatementEntry[];
};

export function statementSubject(s: StatementData, b: VoucherBusiness) {
  return `Statement of account – ${s.agency} – ${periodText(s)} – ${b.name}`;
}
function periodText(s: StatementData) {
  if (s.from && s.to) return `${longDate(s.from)} to ${longDate(s.to)}`;
  if (s.from) return `from ${longDate(s.from)}`;
  if (s.to) return `up to ${longDate(s.to)}`;
  return "all transactions";
}

/** Entries in date order (bills before payments on the same day) with the running balance after each. */
export function statementRows(s: StatementData) {
  const entries = [...s.entries].sort((a, c) => a.date.localeCompare(c.date) || (a.kind === c.kind ? 0 : a.kind === "bill" ? -1 : 1));
  let bal = s.opening;
  const rows = entries.map((e) => { bal += e.kind === "bill" ? e.amount : -e.amount; return { ...e, balance: bal }; });
  const owed = entries.filter((e) => e.kind === "bill").reduce((x, e) => x + e.amount, 0);
  const paid = entries.filter((e) => e.kind === "payment").reduce((x, e) => x + e.amount, 0);
  return { rows, owed, paid, closing: bal };
}

export function buildStatementHtml(s: StatementData, b: VoucherBusiness, opts: { forPrint?: boolean } = {}) {
  const { rows, owed, paid, closing } = statementRows(s);
  const today = new Date().toLocaleDateString("en-CA");
  const balText = (n: number) => (n < 0 ? `${formatPKR(-n)} (advance)` : formatPKR(n));
  const agencyLines = [`<strong>${esc(s.agency)}</strong>`, s.agency_contact && `Attn: ${esc(s.agency_contact)}`, s.agency_address && esc(s.agency_address), s.agency_phone && `Phone: ${esc(s.agency_phone)}`, s.agency_email && `Email: ${esc(s.agency_email)}`].filter(Boolean).join("<br>");
  const closingLabel = closing > 0 ? "Balance we owe you" : closing < 0 ? "Paid in advance" : "Balance";
  const body = `${header(b, "STATEMENT", "OF ACCOUNT", `<div class="muted" style="margin-top:6px">Issued ${longDate(today)}</div>`)}
<table class="box" role="presentation"><tr>
  <td><h4>Statement for</h4>${agencyLines}</td>
  <td style="border-left:4px solid #fff"><h4>Period</h4>${esc(periodText(s))}<br><br><h4>Summary</h4>
    Amounts due: <strong>${esc(formatPKR(owed))}</strong><br>Payments made: <strong>${esc(formatPKR(paid))}</strong><br>${esc(closingLabel)}: <strong>${esc(formatPKR(Math.abs(closing)))}</strong></td>
</tr></table>
<table class="list">
  <thead><tr><th>Date</th><th>Ref.</th><th>Details</th><th>Booking</th><th class="n">Due</th><th class="n">Paid</th><th class="n">Balance</th></tr></thead>
  <tbody>
  ${s.from ? `<tr><td>${longDate(s.from)}</td><td></td><td colspan="4"><em>Opening balance</em></td><td class="n">${esc(balText(s.opening))}</td></tr>` : ""}
  ${rows.map((r) => `<tr><td>${longDate(r.date)}</td><td>${esc(r.ref)}</td><td>${esc(r.description)}${r.kind === "payment" && r.method ? `<br><span class="muted">${esc(methodName(r.method))}${r.reference ? ` · ${esc(r.reference)}` : ""}</span>` : ""}</td><td>${esc(r.booking)}</td><td class="n">${r.kind === "bill" ? esc(formatPKR(r.amount)) : ""}</td><td class="n">${r.kind === "payment" ? esc(formatPKR(r.amount)) : ""}</td><td class="n">${esc(balText(r.balance))}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">Nothing in this period.</td></tr>`}
  <tr class="total"><td colspan="4">${esc(closingLabel)}</td><td class="n">${esc(formatPKR(owed))}</td><td class="n">${esc(formatPKR(paid))}</td><td class="n">${esc(formatPKR(Math.abs(closing)))}</td></tr></tbody>
</table>
<p class="muted" style="margin-top:8px">${esc(closingLabel)}: ${esc(amountInWords(Math.abs(closing)))}</p>
<table class="sign" role="presentation"><tr>
  <td><div class="line">Authorised signature<br><span class="muted">for ${esc(b.name)}</span></div></td>
  <td><div class="line">Confirmed by (name, signature &amp; stamp)<br><span class="muted">for ${esc(s.agency)}</span></div></td>
</tr></table>
<div class="foot">This statement lists the amounts due to ${esc(s.agency)} and the payments made by ${esc(b.name)}. Please check it against your records and let us know within 7 days if anything differs.</div>`;
  return page(`Statement - ${s.agency}`, body, opts.forPrint);
}

/** Open a document in a new window (print dialog appears; choose "Save as PDF" for a PDF). */
export function openPrintWindow(html: string): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open(); w.document.write(html); w.document.close();
  return true;
}
