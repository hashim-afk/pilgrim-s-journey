// Supabase Edge Function: send an email (receipts, statements) from the agency Gmail.
// Admin-only. Uses the same secrets as send-voucher: GMAIL_USER and GMAIL_APP_PASSWORD.
import { createClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const PUBLISHABLE_KEY = "sb_publishable__x55JoAZ505GZwU7kyt38w_H3nTpKbh";
const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;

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

  let body: { to?: unknown; subject?: unknown; html?: unknown; text?: unknown; fromName?: unknown; replyTo?: unknown; filename?: unknown };
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.slice(0, 300) : "";
  const html = typeof body.html === "string" ? body.html : "";
  const text = typeof body.text === "string" ? body.text.slice(0, 20000) : "";
  const fromName = (typeof body.fromName === "string" ? body.fromName : "Karwan-e-Hasnat Travel & Tours").replace(/["<>]/g, "").slice(0, 100);
  const replyTo = typeof body.replyTo === "string" && EMAIL_RE.test(body.replyTo) ? body.replyTo : user;
  const filename = typeof body.filename === "string" ? body.filename.replace(/[^\w.-]/g, "_").slice(0, 80) : "";
  if (!EMAIL_RE.test(to)) return json({ error: "bad_email" }, 400);
  if (!subject || !html || html.length > 500_000) return json({ error: "bad_request" }, 400);

  try {
    const transporter = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await transporter.sendMail({
      from: `"${fromName}" <${user}>`, to, bcc: user, replyTo, subject, text: text || undefined, html,
      attachments: filename ? [{ filename, content: html, contentType: "text/html; charset=utf-8" }] : [],
    });
  } catch (e) {
    console.error("send failed", e);
    return json({ error: "send_failed", detail: String((e as Error)?.message ?? e).slice(0, 300) }, 502);
  }
  return json({ ok: true, to });
});
