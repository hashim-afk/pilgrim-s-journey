/**
 * The email the agency gets for a new website enquiry. Pure text building, no Deno or network, so it is tested by
 * src/lib/enquiry-alert.test.ts. Everything a visitor typed is escaped in the HTML version.
 */
export type AlertEnquiry = {
  id: string;
  created_at: string;
  name: string;
  phone: string;
  package: string | null;
  travellers: number | null;
  preferred_month: string | null;
  message: string | null;
  language: string | null;
};

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** wa.me link for a Pakistani mobile number, or null when the number isn't one (the database accepts any text). */
export function whatsappFor(phone: string): string | null {
  const m = /^(?:0|\+?92)(3\d{9})$/.exec(phone.replace(/[\s-]/g, ""));
  return m ? `https://wa.me/92${m[1]}` : null;
}

/** "2027-02" (what the month field saves) as "February 2027"; anything else as it was saved. */
export function monthLabel(month: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return month;
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

export function enquiryAlertEmail(
  e: AlertEnquiry,
  opts: { siteUrl: string; lastBeforePause: boolean },
) {
  const received = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Karachi",
  }).format(new Date(e.created_at));
  const rows: [string, string][] = [
    ["Name", oneLine(e.name)],
    ["Phone/WhatsApp", oneLine(e.phone)],
    ["Package", e.package ?? "Not given"],
    ["Travellers", e.travellers == null ? "Not given" : String(e.travellers)],
    ["Preferred month", e.preferred_month ? monthLabel(e.preferred_month) : "Not given"],
    ["Message", e.message ?? "None"],
    ["Website language", e.language === "ur" ? "Urdu" : "English"],
    ["Received", `${received} (Pakistan time)`],
  ];
  const wa = whatsappFor(e.phone);
  const admin = `${opts.siteUrl}/admin#enquiries/${encodeURIComponent(e.id)}`;
  const pause = opts.lastBeforePause
    ? "Many enquiries arrived in the last hour, so email alerts are paused for now. New enquiries are still saved in the admin."
    : "";

  const text = [
    "New enquiry from the website",
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    ...(wa ? [`Reply on WhatsApp: ${wa}`] : []),
    `Open in the admin: ${admin}`,
    ...(pause ? ["", pause] : []),
  ].join("\n");

  const link = (href: string, label: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:6px;background:#14284b;color:#ffffff;text-decoration:none">${label}</a>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1c2433;max-width:560px">
<h1 style="font-size:20px;margin:0 0 16px">New enquiry from the website</h1>
<table style="border-collapse:collapse;width:100%;margin:0 0 20px">${rows
    .map(
      ([k, v]) =>
        `<tr><th align="left" valign="top" style="padding:6px 16px 6px 0;font-weight:normal;color:#5b6475;white-space:nowrap">${k}</th><td dir="auto" style="padding:6px 0;white-space:pre-wrap">${esc(v)}</td></tr>`,
    )
    .join("")}</table>
<p style="margin:0">${wa ? link(wa, "Reply on WhatsApp") : ""}${link(admin, "Open in the admin")}</p>${
    pause ? `\n<p style="margin:16px 0 0">${pause}</p>` : ""
  }
</div>`;

  return { subject: `New enquiry: ${oneLine(e.name)}`.slice(0, 150), text, html };
}
