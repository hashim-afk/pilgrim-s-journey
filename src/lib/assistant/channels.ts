import type { Channel } from "./prompt";

/**
 * Turning webhook deliveries into plain messages, and sending replies back. No database or AI in here.
 *
 * Facebook and Instagram come straight from Meta. A WhatsApp number that stays usable in the WhatsApp Business app has
 * to be connected through a Meta partner; that is YCloud, which has its own message format, signature and send address.
 */
export type Incoming = {
  /** customer: someone wrote to the agency. staff: a person replied from the phone app or Meta's inbox. */
  from: "customer" | "staff";
  channel: Channel;
  contactId: string;
  externalId: string;
  name: string | null;
  phone: string | null;
  text: string;
  /** file: a photo, document or video. Staff take over, because it may be a passport. */
  kind: "text" | "voice" | "file";
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const MAX_TEXT = 4000;

const FILES: Record<string, string> = {
  image: "[photo]",
  document: "[document]",
  video: "[video]",
  file: "[document]",
};

function content(type: string, text: string, caption = ""): Pick<Incoming, "text" | "kind"> | null {
  if (type === "text")
    return text.trim() ? { text: text.trim().slice(0, MAX_TEXT), kind: "text" } : null;
  if (type === "audio" || type === "voice") return { text: "[voice note]", kind: "voice" };
  const label = FILES[type];
  if (label) return { text: `${label} ${caption}`.trim().slice(0, MAX_TEXT), kind: "file" };
  if (type === "location" || type === "contacts" || type === "sticker")
    return { text: `[${type}]`, kind: "text" };
  return null; // reactions, system notices and anything new: nothing to answer
}

function whatsappText(m: Json): string {
  const interactive = obj(m["interactive"]);
  return (
    str(obj(m["text"])["body"]) ||
    str(obj(m["button"])["text"]) ||
    str(obj(interactive["button_reply"])["title"]) ||
    str(obj(interactive["list_reply"])["title"])
  );
}

function whatsappMessage(
  m: Json,
  from: Incoming["from"],
  contactId: string,
  phone: string,
  name: string | null,
): Incoming | null {
  const type = str(m["type"]);
  const body = content(
    type === "button" || type === "interactive" ? "text" : type,
    whatsappText(m),
    str(obj(m[type])["caption"]),
  );
  if (!body || !contactId || !str(m["id"])) return null;
  return {
    from,
    channel: "whatsapp",
    contactId,
    externalId: str(m["id"]),
    name,
    phone: phone || null,
    ...body,
  };
}

function parseWhatsApp(entry: Json, phoneNumberId: string): Incoming[] {
  return list(entry["changes"]).flatMap((change) => {
    const value = obj(change["value"]);
    // One Meta account can hold several numbers; answer only on the one that was set up.
    if (str(obj(value["metadata"])["phone_number_id"]) !== phoneNumberId) return [];
    if (change["field"] === "messages") {
      const contacts = list(value["contacts"]);
      return list(value["messages"]).flatMap((m) => {
        if (m["group_id"]) return [];
        // WhatsApp can hide the number of someone with a username, so Meta's own user id comes first.
        const phone = str(m["from"]);
        const userId = str(m["from_user_id"]);
        const who =
          contacts.find(
            (c) => (phone && c["wa_id"] === phone) || (userId && c["user_id"] === userId),
          ) ?? contacts[0];
        const parsed = whatsappMessage(
          m,
          "customer",
          userId || phone,
          phone,
          str(obj(obj(who)["profile"])["name"]) || null,
        );
        return parsed ? [parsed] : [];
      });
    }
    if (change["field"] === "smb_message_echoes") {
      return list(value["message_echoes"]).flatMap((m) => {
        const phone = str(m["to"]);
        const parsed = whatsappMessage(m, "staff", str(m["to_user_id"]) || phone, phone, null);
        return parsed ? [parsed] : [];
      });
    }
    return [];
  });
}

function parsePage(entry: Json, channel: "messenger" | "instagram"): Incoming[] {
  return list(entry["messaging"]).flatMap((event) => {
    const m = obj(event["message"]);
    const externalId = str(m["mid"]);
    if (!externalId || m["is_deleted"]) return [];
    const echo = m["is_echo"] === true;
    const contactId = str(obj(event[echo ? "recipient" : "sender"])["id"]);
    const attachment = list(m["attachments"])[0];
    const type = str(attachment?.["type"]);
    const text = str(m["text"]);
    // A shared post or story reply comes with text or as an attachment type we don't open.
    const body =
      type && type in FILES
        ? content(type, "", text)
        : type === "audio"
          ? content("audio", "")
          : content("text", text || (type ? `[${type}]` : ""));
    if (!contactId || !body) return [];
    return [
      {
        from: echo ? ("staff" as const) : ("customer" as const),
        channel,
        contactId,
        externalId,
        name: null,
        phone: null,
        ...body,
      },
    ];
  });
}

const digits = (s: string) => s.replace(/\D/g, "");

/** One YCloud event: a customer's message, or one that staff sent from the WhatsApp Business app. */
export function parseYCloud(payload: unknown, opts: { number: string }): Incoming[] {
  const event = obj(payload);
  const inbound = event["type"] === "whatsapp.inbound_message.received";
  if (!inbound && event["type"] !== "whatsapp.smb.message.echoes") return [];
  const m = obj(event[inbound ? "whatsappInboundMessage" : "whatsappMessage"]);
  const ours = digits(str(m[inbound ? "to" : "from"]));
  if (!ours || ours !== digits(opts.number) || m["groupId"]) return [];
  const phone = digits(str(m[inbound ? "from" : "to"]));
  const userId = inbound ? str(m["fromUserId"]) : str(m["recipientUserId"]) || str(m["toUserId"]);
  const parsed = whatsappMessage(
    { ...m, id: str(m["wamid"]) || str(m["id"]) },
    inbound ? "customer" : "staff",
    userId || phone,
    phone,
    (inbound && str(obj(m["customerProfile"])["name"])) || null,
  );
  return parsed ? [parsed] : [];
}

export function parseWebhook(payload: unknown, opts: { phoneNumberId: string }): Incoming[] {
  const p = obj(payload);
  return list(p["entry"]).flatMap((entry) => {
    if (p["object"] === "whatsapp_business_account")
      return parseWhatsApp(entry, opts.phoneNumberId);
    if (p["object"] === "page") return parsePage(entry, "messenger");
    if (p["object"] === "instagram") return parsePage(entry, "instagram");
    return [];
  });
}

async function hmacMatches(text: string, hex: string, secret: string): Promise<boolean> {
  const enc = new TextEncoder();
  const signature = Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, signature, enc.encode(text));
}

/** Meta signs every delivery with the app secret. Instagram's own login uses a second secret, so any configured one may match. */
export async function signatureIsValid(
  body: string,
  header: string | null,
  secrets: string[],
): Promise<boolean> {
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(header ?? "")?.[1];
  if (!hex) return false;
  for (const secret of secrets.filter(Boolean))
    if (await hmacMatches(body, hex, secret)) return true;
  return false;
}

/** YCloud signs the time and the body together ("t=…,s=…"). An old signature is refused so a copied delivery can't be replayed. */
export async function yCloudSignatureIsValid(
  body: string,
  header: string | null,
  secret: string,
  now = Date.now(),
): Promise<boolean> {
  const [, time, hex] = /^t=(\d+),\s*s=([0-9a-f]{64})$/i.exec(header ?? "") ?? [];
  if (!secret || !time || !hex || Math.abs(now / 1000 - Number(time)) > 300) return false;
  return hmacMatches(`${time}.${body}`, hex, secret);
}

/** Splits at line ends or spaces so that no part is over the channel's limit. Instagram counts bytes, and Urdu uses two or more per letter. */
export function splitText(text: string, maxBytes: number): string[] {
  const size = (s: string) => new TextEncoder().encode(s).length;
  const parts: string[] = [];
  let current = "";
  for (const piece of text.trim().split(/(?<=\s)/)) {
    if (current && size(current + piece) > maxBytes) {
      const line = current.lastIndexOf("\n");
      const cut = line > current.length / 2 ? line : current.length;
      parts.push(current.slice(0, cut).trim());
      current = current.slice(cut).trimStart();
    }
    current += piece;
    while (size(current) > maxBytes) {
      let end = current.length;
      while (size(current.slice(0, end)) > maxBytes) end = Math.floor(end * 0.8);
      parts.push(current.slice(0, end));
      current = current.slice(end);
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export type ChannelConfig = {
  /** Set when the WhatsApp number is connected through YCloud; otherwise replies go straight to Meta. */
  yCloudKey: string;
  whatsappNumber: string;
  /** Staff's other WhatsApp number, told when a chat needs a person. Empty: no alerts. */
  alertNumber: string;
  whatsappToken: string;
  phoneNumberId: string;
  messengerToken: string;
  instagramToken: string;
};

const GRAPH = "v26.0";
const YCLOUD_SEND = "https://api.ycloud.com/v2/whatsapp/messages/sendDirectly";

type Outgoing = { url: string; headers: Record<string, string>; body: Json };

function request(cfg: ChannelConfig, channel: Channel, contactId: string, text: string): Outgoing {
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  if (channel === "messenger")
    return {
      url: `https://graph.facebook.com/${GRAPH}/me/messages`,
      headers: bearer(cfg.messengerToken),
      body: { recipient: { id: contactId }, messaging_type: "RESPONSE", message: { text } },
    };
  if (channel === "instagram")
    return {
      url: `https://graph.instagram.com/${GRAPH}/me/messages`,
      headers: bearer(cfg.instagramToken),
      body: { recipient: { id: contactId }, message: { text } },
    };
  // A customer whose number is hidden is addressed by user id instead.
  const isPhone = /^\d+$/.test(contactId);
  if (cfg.yCloudKey)
    return {
      url: YCLOUD_SEND,
      headers: { "X-API-Key": cfg.yCloudKey },
      body: {
        from: `+${digits(cfg.whatsappNumber)}`,
        ...(isPhone ? { to: `+${contactId}` } : { recipient: contactId }),
        type: "text",
        text: { body: text },
      },
    };
  return {
    url: `https://graph.facebook.com/${GRAPH}/${cfg.phoneNumberId}/messages`,
    headers: bearer(cfg.whatsappToken),
    body: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...(isPhone ? { to: contactId } : { recipient: contactId }),
      type: "text",
      text: { body: text },
    },
  };
}

async function post(
  name: string,
  { url, headers, body }: Outgoing,
  fetcher: typeof fetch,
): Promise<Json> {
  const res = await fetcher(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const answer = obj(await res.json().catch(() => null));
  if (!res.ok || answer["status"] === "failed")
    throw new Error(
      `${name} refused the message (${res.status}): ${(str(obj(answer["error"])["message"]) || str(answer["errorMessage"])).slice(0, 200)}`,
    );
  return answer;
}

export const ALERT_TEMPLATE = "customer_needs_reply";

/**
 * Tells staff that a chat needs them. WhatsApp only lets a business start a chat with an approved template, so its
 * wording lives in YCloud (docs/enquiry-assistant.md) and only these four values are filled in.
 */
export async function sendAlert(
  cfg: ChannelConfig,
  values: { customer: string; contact: string; reason: string; summary: string },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!cfg.yCloudKey || !cfg.alertNumber) return;
  // Template values may not be empty or hold line breaks or long runs of spaces.
  const value = (s: string, max: number) => ({
    type: "text",
    text: s.replace(/\s+/g, " ").trim().slice(0, max) || "-",
  });
  await post(
    "alert",
    {
      url: YCLOUD_SEND,
      headers: { "X-API-Key": cfg.yCloudKey },
      body: {
        from: `+${digits(cfg.whatsappNumber)}`,
        to: `+${digits(cfg.alertNumber)}`,
        type: "template",
        template: {
          name: ALERT_TEMPLATE,
          language: { code: "en" },
          components: [
            {
              type: "body",
              parameters: [
                value(values.customer, 80),
                value(values.contact, 80),
                value(values.reason, 80),
                value(values.summary, 500),
              ],
            },
          ],
        },
      },
    },
    fetcher,
  );
}

const LIMIT: Record<Channel, number> = { whatsapp: 4000, messenger: 1900, instagram: 950 };

/** Sends one reply and returns WhatsApp's or Meta's id for each part. Throws when it is refused. */
export async function sendReply(
  cfg: ChannelConfig,
  channel: Channel,
  contactId: string,
  text: string,
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  const ids: string[] = [];
  for (const part of splitText(text, LIMIT[channel])) {
    const answer = await post(channel, request(cfg, channel, contactId, part), fetcher);
    ids.push(
      str(answer["message_id"]) ||
        str(list(answer["messages"])[0]?.["id"]) ||
        str(answer["wamid"]) ||
        str(answer["id"]),
    );
  }
  return ids.filter(Boolean);
}
