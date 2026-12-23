import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { waitUntil } from "@vercel/functions";
import { fetchSiteContent } from "../content";
import { SUPABASE_URL } from "../supabase-config";
import { askClaude } from "./brain";
import {
  parseWebhook,
  parseYCloud,
  sendAlert,
  sendReply,
  signatureIsValid,
  yCloudSignatureIsValid,
  type Incoming,
} from "./channels";
import { buildFacts } from "./facts";
import { handleIncoming, type Deps } from "./flow";
import { CHANNEL_NAME, HANDOVER_TEXT, supabaseStore } from "./store";

const env = (name: string) => process.env[name]?.trim() ?? "";

/** Meta checks the address once, when the webhook is set up. */
export function verifyWebhook(request: Request): Response {
  const q = new URL(request.url).searchParams;
  const token = env("META_VERIFY_TOKEN");
  if (!token || q.get("hub.mode") !== "subscribe" || q.get("hub.verify_token") !== token)
    return new Response("Forbidden", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

export async function handleWebhook(
  request: Request,
  run: (messages: Incoming[]) => void = answerInBackground,
): Promise<Response> {
  // YCloud delivers WhatsApp; Meta delivers Facebook and Instagram. Each has its own signature.
  const yCloud = request.headers.get("ycloud-signature");
  const secrets = (
    yCloud === null
      ? [env("META_APP_SECRET"), env("INSTAGRAM_APP_SECRET")]
      : [env("YCLOUD_WEBHOOK_SECRET")]
  ).filter(Boolean);
  if (!secrets.length || !env("SUPABASE_SECRET_KEY") || !env("ANTHROPIC_API_KEY"))
    return new Response("Not configured", { status: 503 });
  const body = await request.text();
  const genuine =
    yCloud === null
      ? await signatureIsValid(body, request.headers.get("x-hub-signature-256"), secrets)
      : await yCloudSignatureIsValid(body, yCloud, secrets[0]!);
  if (!genuine) return new Response("Forbidden", { status: 403 });
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  // Staff answering an alert from their own number are not a customer.
  const alertNumber = env("ALERT_WHATSAPP_NUMBER").replace(/\D/g, "");
  const messages = (
    yCloud === null
      ? parseWebhook(payload, { phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID") })
      : parseYCloud(payload, { number: env("WHATSAPP_NUMBER") })
  ).filter((m) => !alertNumber || m.phone !== alertNumber);
  if (messages.length) run(messages);
  return new Response("ok"); // answered at once; slow deliveries are repeated
}

function answerInBackground(messages: Incoming[]) {
  const deps = liveDeps();
  waitUntil(
    Promise.all(
      messages.map((m) =>
        handleIncoming(deps, m).catch((e: unknown) => deps.log("message not handled", e)),
      ),
    ),
  );
}

function liveDeps(): Deps {
  const db = createClient(SUPABASE_URL, env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const claude = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  const channels = {
    yCloudKey: env("YCLOUD_API_KEY"),
    whatsappNumber: env("WHATSAPP_NUMBER"),
    alertNumber: env("ALERT_WHATSAPP_NUMBER"),
    whatsappToken: env("WHATSAPP_TOKEN"),
    phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID"),
    messengerToken: env("MESSENGER_TOKEN"),
    instagramToken: env("INSTAGRAM_TOKEN"),
  };
  return {
    store: supabaseStore(db),
    ask: async (input) =>
      askClaude(claude, { ...input, facts: buildFacts(await fetchSiteContent()) }),
    send: (channel, contactId, text) => sendReply(channels, channel, contactId, text),
    alert: (c, lead, summary, reason) =>
      sendAlert(channels, {
        customer: lead.name ?? c.name ?? "A customer",
        contact: `${CHANNEL_NAME[c.channel]}, ${lead.phone ?? (c.phone ? `+${c.phone}` : "number not given")}`,
        reason: HANDOVER_TEXT[reason],
        summary,
      }),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    // Customer messages never go to the log, only what failed.
    log: (message, error) =>
      console.error(
        `[assistant] ${message}:`,
        error instanceof Error ? error.message : "unknown error",
      ),
  };
}
