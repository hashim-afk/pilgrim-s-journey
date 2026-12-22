// Supabase Edge Function: email the agency about one new website enquiry.
// Called by the database (trigger enquiries_send_alert, migration 20261222_enquiry_alerts.sql), never by the website.
//
// Deployed with verify_jwt = false, so anyone can call it. That is safe because a call carries nothing but an enquiry
// id, and an email goes out only if the database has an unsent alert waiting for that id, which this call then uses up.
// The recipient comes from the database, never from the caller, and the answer never contains enquiry details.
//
// Secrets: GMAIL_USER and GMAIL_APP_PASSWORD, the same as send-email and send-voucher. Independent of the admin's
// EMAIL_SENDING_ENABLED switch, which is about emailing customers.
import { createClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import { enquiryAlertEmail } from "./email.ts";

const SITE_URL = "https://karwan-e-hasnat.vercel.app";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** The new secret key; the older service_role key only while a project still has nothing else. */
function secretKey(): string {
  try {
    const key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}")["default"];
    if (key) return key;
  } catch {
    // Fall through to the older key.
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let id: unknown;
  try {
    id = (await req.json())?.enquiry_id;
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (typeof id !== "string" || !UUID.test(id)) return json({ error: "bad_request" }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), {
    auth: { persistSession: false },
  });

  // Claim the waiting alert. Only one call can: a repeat, or a made-up id, finds nothing and sends nothing.
  const { data: alert, error: claimError } = await db
    .from("enquiry_alerts")
    .update({ attempted_at: new Date().toISOString() })
    .eq("enquiry_id", id)
    .eq("status", "waiting")
    .is("attempted_at", null)
    .select("last_before_pause")
    .maybeSingle();
  if (claimError) {
    console.error("claim failed", claimError.message);
    return json({ error: "database" }, 500);
  }
  if (!alert) return json({ ok: true, sent: false });

  const finish = async (status: "sent" | "failed", error: string | null) => {
    const { error: e } = await db
      .from("enquiry_alerts")
      .update({ status, error })
      .eq("enquiry_id", id);
    if (e) console.error("could not record the result", e.message);
  };
  const fail = async (error: string, detail = "") => {
    console.error("enquiry alert not sent", error, detail);
    await finish("failed", `${error} ${detail}`.trim().slice(0, 300));
    return json({ error }, 502);
  };

  const user = Deno.env.get("GMAIL_USER");
  const pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!user || !pass) return await fail("gmail_not_configured");

  const [settings, enquiry] = await Promise.all([
    db.from("enquiry_alert_settings").select("recipient").maybeSingle(),
    db
      .from("enquiries")
      .select(
        "id, created_at, name, phone, package, travellers, preferred_month, message, language",
      )
      .eq("id", id)
      .maybeSingle(),
  ]);
  if (settings.error || enquiry.error)
    return await fail("database", settings.error?.message ?? enquiry.error?.message);
  if (!settings.data || !enquiry.data) return await fail("missing_settings_or_enquiry");

  const mail = enquiryAlertEmail(enquiry.data, {
    siteUrl: SITE_URL,
    lastBeforePause: alert.last_before_pause,
  });
  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });
  try {
    await transporter.sendMail({
      from: { name: "Karwan-e-Hasnat website", address: user },
      to: settings.data.recipient,
      ...mail,
    });
  } catch (e) {
    return await fail("send_failed", String((e as Error)?.message ?? e));
  }
  await finish("sent", null);
  return json({ ok: true, sent: true });
});
