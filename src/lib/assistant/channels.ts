import type { Channel } from "./prompt";

/** Turning Meta's webhook deliveries into plain messages, and sending replies back. No database or AI in here. */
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

/** Meta signs every delivery with the app secret. Instagram's own login uses a second secret, so any configured one may match. */
export async function signatureIsValid(
  body: string,
  header: string | null,
  secrets: string[],
): Promise<boolean> {
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(header ?? "")?.[1];
  if (!hex) return false;
  const signature = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
  const enc = new TextEncoder();
  for (const secret of secrets.filter(Boolean)) {
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    if (await crypto.subtle.verify("HMAC", key, signature, enc.encode(body))) return true;
  }
  return false;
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
  whatsappToken: string;
  phoneNumberId: string;
  messengerToken: string;
  instagramToken: string;
};

const GRAPH = "v26.0";

/** Sends one reply and returns Meta's id for each part. Throws when Meta refuses it. */
export async function sendReply(
  cfg: ChannelConfig,
  channel: Channel,
  contactId: string,
  text: string,
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  const target = {
    whatsapp: {
      url: `https://graph.facebook.com/${GRAPH}/${cfg.phoneNumberId}/messages`,
      token: cfg.whatsappToken,
      limit: 4000,
    },
    messenger: {
      url: `https://graph.facebook.com/${GRAPH}/me/messages`,
      token: cfg.messengerToken,
      limit: 1900,
    },
    instagram: {
      url: `https://graph.instagram.com/${GRAPH}/me/messages`,
      token: cfg.instagramToken,
      limit: 950,
    },
  }[channel];
  const ids: string[] = [];
  for (const part of splitText(text, target.limit)) {
    const body =
      channel === "whatsapp"
        ? {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            ...(/^\d+$/.test(contactId) ? { to: contactId } : { recipient: contactId }),
            type: "text",
            text: { body: part },
          }
        : {
            recipient: { id: contactId },
            ...(channel === "messenger" ? { messaging_type: "RESPONSE" } : {}),
            message: { text: part },
          };
    const res = await fetcher(target.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${target.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const answer = obj(await res.json().catch(() => null));
    if (!res.ok)
      throw new Error(
        `${channel} refused the message (${res.status}): ${str(obj(answer["error"])["message"]).slice(0, 200)}`,
      );
    ids.push(str(answer["message_id"]) || str(list(answer["messages"])[0]?.["id"]));
  }
  return ids.filter(Boolean);
}
