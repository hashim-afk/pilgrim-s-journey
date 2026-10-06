// Supabase Edge Function: email a payment voucher to an agency.
// Admin-only. Sends through Gmail (SMTP, port 465) using two secrets set in
// Supabase dashboard → Edge Functions → Secrets:
//   GMAIL_USER          e.g. karwanehasnattravel@gmail.com
//   GMAIL_APP_PASSWORD  a 16-character Google "App password" (not the normal password)
// voucher.ts is a copy of src/lib/voucher.ts.
import { createClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import { buildVoucherHtml, buildVoucherText, voucherSubject, type VoucherBusiness, type VoucherData } from "./voucher.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const PUBLISHABLE_KEY = "sb_publishable__x55JoAZ505GZwU7kyt38w_H3nTpKbh";
const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY") ?? PUBLISHABLE_KEY, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: isAdmin, error: adminError } = await supabase.rpc("is_admin");
  if (adminError || isAdmin !== true) return json({ error: "forbidden" }, 403);

  const user = Deno.env.get("GMAIL_USER");
  const pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!user || !pass) return json({ error: "not_configured" }, 503);

  let body: { id?: unknown; to?: unknown; business?: Record<string, unknown> };
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const id = str(body.id, 64);
  if (!id) return json({ error: "bad_request" }, 400);

  // Load the payment through RLS (admin only).
  const { data: row, error } = await supabase.from("agency_payments").select("*, invoices(number)").eq("id", id).single();
  if (error || !row) return json({ error: "not_found" }, 404);

  const to = (str(body.to, 200) || row.agency_email || "").trim();
  if (!EMAIL_RE.test(to)) return json({ error: "bad_email" }, 400);

  const b = body.business ?? {};
  const business: VoucherBusiness = {
    name: str(b["name"], 200) || "Karwan-e-Hasnat Travel & Tours",
    nameUr: str(b["nameUr"], 200), address: str(b["address"]), phone: str(b["phone"], 60), whatsapp: str(b["whatsapp"], 120),
    email: str(b["email"], 200), licence: str(b["licence"], 60), ntn: str(b["ntn"], 60), chiefExecutive: str(b["chiefExecutive"], 120),
    logoUrl: str(b["logoUrl"], 300),
  };

  const voucher: VoucherData = {
    voucher_number: row.voucher_number, paid_on: row.paid_on, created_at: row.created_at, amount: Number(row.amount),
    method: row.method, reference: row.reference ?? "", paid_from: row.paid_from ?? "", description: row.description ?? "",
    agency: row.agency, agency_contact: row.agency_contact ?? "", agency_phone: row.agency_phone ?? "",
    agency_email: to, agency_address: row.agency_address ?? "",
    invoice_number: (row.invoices as { number?: string } | null)?.number ?? null,
  };

  const html = buildVoucherHtml(voucher, business);
  try {
    const transporter = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await transporter.sendMail({
      from: `"${business.name.replace(/"/g, "")}" <${user}>`,
      to,
      bcc: user, // keep a copy in the agency's own Gmail
      replyTo: business.email || user,
      subject: voucherSubject(voucher, business),
      text: buildVoucherText(voucher, business),
      html,
      attachments: [{ filename: `${voucher.voucher_number}.html`, content: html, contentType: "text/html; charset=utf-8" }],
    });
  } catch (e) {
    console.error("send failed", e);
    return json({ error: "send_failed", detail: String((e as Error)?.message ?? e).slice(0, 300) }, 502);
  }

  const patch: Record<string, unknown> = { emailed_at: new Date().toISOString(), emailed_to: to };
  if (!row.agency_email) patch["agency_email"] = to;
  await supabase.from("agency_payments").update(patch).eq("id", id);

  return json({ ok: true, to });
});
