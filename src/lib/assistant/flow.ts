import type { Incoming } from "./channels";
import { EMPTY_LEAD, type AssistantReply, type Channel, type Lead } from "./prompt";

/**
 * What happens to each incoming message.
 *
 * - The assistant answers only while a chat's status is "assistant". Once it is "human" it stays silent until staff
 *   press "Let the assistant answer" in the admin.
 * - A chat becomes "human" when the customer is ready to send documents, asks for a person, sends a file or voice
 *   note, or needs something the assistant can't answer; when staff reply themselves; and when anything goes wrong.
 * - Every handover except staff's own reply sends staff an alert.
 * - A handover saves the lead as an ordinary enquiry, so it appears where website enquiries already do.
 */
export type ChatMessage = {
  id: string;
  role: "customer" | "assistant" | "staff";
  text: string;
  kind: Incoming["kind"];
};
export type Conversation = {
  id: string;
  channel: Channel;
  contactId: string;
  name: string | null;
  phone: string | null;
  status: "assistant" | "human";
  lead: Lead;
  enquiryId: string | null;
};
export type HandoverReason =
  | Exclude<AssistantReply["handover"], "none">
  | "sent_file"
  | "sent_voice"
  | "staff_replied"
  | "too_many_messages"
  | "assistant_error";

export type Store = {
  /** Channels the assistant may answer on right now; empty while it is switched off. */
  activeChannels(): Promise<Channel[]>;
  conversation(msg: Incoming): Promise<Conversation>;
  reload(id: string): Promise<Conversation>;
  /** False when this message was already stored: Meta delivers some messages more than once. */
  addMessage(
    conversationId: string,
    m: {
      role: ChatMessage["role"];
      text: string;
      kind: Incoming["kind"];
      externalId: string | null;
    },
  ): Promise<boolean>;
  hasMessage(externalId: string): Promise<boolean>;
  messages(conversationId: string): Promise<ChatMessage[]>;
  /** One reply at a time per chat. False when another reply is being written. */
  claim(conversationId: string): Promise<boolean>;
  release(conversationId: string): Promise<void>;
  saveLead(conversationId: string, lead: Lead, summary: string): Promise<void>;
  handOver(conversationId: string, reason: HandoverReason): Promise<void>;
  /** Creates the enquiry, or updates the one this chat already has. */
  saveEnquiry(
    c: Conversation,
    lead: Lead,
    summary: string,
    reason: HandoverReason,
    language: "en" | "ur",
  ): Promise<void>;
};

export type Deps = {
  store: Store;
  ask(input: { channel: Channel; lead: Lead; messages: ChatMessage[] }): Promise<AssistantReply>;
  send(channel: Channel, contactId: string, text: string): Promise<string[]>;
  /** Tells staff on their phone that a chat needs them. */
  alert(c: Conversation, lead: Lead, summary: string, reason: HandoverReason): Promise<void>;
  wait(ms: number): Promise<void>;
  log(message: string, error: unknown): void;
};

/** People often send a question in several short messages; wait for them to finish. */
export const SETTLE_MS = 4000;
/** Our own replies come back as echoes; give them time to be stored before deciding that a person wrote one. */
export const ECHO_MS = 6000;
/** A chat this long is not moving forward, or someone is playing with it. */
export const MAX_REPLIES = 40;

const isUrdu = (s: string) => /[\u0600-\u06FF]/.test(s);
const FALLBACK = {
  en: "Thank you for your message. A member of our team will reply to you here.",
  ur: "آپ کے پیغام کا شکریہ۔ ہماری ٹیم کا ایک رکن آپ کو یہیں جواب دے گا۔",
};

/** Keep what is already known when a later reply leaves it out. */
export function mergeLead(before: Lead, after: Lead): Lead {
  return Object.fromEntries(
    (Object.keys(EMPTY_LEAD) as Array<keyof Lead>).map((k) => [k, after[k] ?? before[k] ?? null]),
  ) as Lead;
}

export async function handleIncoming(d: Deps, msg: Incoming): Promise<void> {
  if (!(await d.store.activeChannels()).includes(msg.channel)) return;
  if (msg.from === "staff") return staffReplied(d, msg);

  const chat = await d.store.conversation(msg);
  const isNew = await d.store.addMessage(chat.id, {
    role: "customer",
    text: msg.text,
    kind: msg.kind,
    externalId: msg.externalId,
  });
  if (!isNew || chat.status !== "assistant") return;
  await d.wait(SETTLE_MS);

  // After each reply, look again: a message that arrived meanwhile couldn't claim the chat and is waiting for us.
  while (await unanswered(d, chat.id)) {
    if (!(await d.store.claim(chat.id))) return;
    try {
      await reply(d, chat.id);
    } finally {
      await d.store.release(chat.id);
    }
  }
}

async function staffReplied(d: Deps, msg: Incoming) {
  await d.wait(ECHO_MS);
  if (await d.store.hasMessage(msg.externalId)) return; // our own reply coming back
  const chat = await d.store.conversation(msg);
  await d.store.addMessage(chat.id, {
    role: "staff",
    text: msg.text,
    kind: msg.kind,
    externalId: msg.externalId,
  });
  if (chat.status === "assistant") await d.store.handOver(chat.id, "staff_replied");
}

async function unanswered(d: Deps, id: string): Promise<boolean> {
  const chat = await d.store.reload(id);
  if (chat.status !== "assistant" || !(await d.store.activeChannels()).includes(chat.channel))
    return false;
  return (await d.store.messages(id)).at(-1)?.role === "customer";
}

async function reply(d: Deps, id: string) {
  const chat = await d.store.reload(id);
  const messages = await d.store.messages(id);
  const last = messages.at(-1);
  if (chat.status !== "assistant" || last?.role !== "customer") return;

  const lastReply = messages.map((m) => m.role !== "customer").lastIndexOf(true);
  const waiting = messages.slice(lastReply + 1);
  const sent = (kind: Incoming["kind"]) => waiting.some((m) => m.kind === kind);
  const tooMany = messages.filter((m) => m.role === "assistant").length >= MAX_REPLIES;
  const fallback = isUrdu(last.text) ? FALLBACK.ur : FALLBACK.en;

  let answer: AssistantReply | null = null;
  if (!tooMany) {
    try {
      answer = await d.ask({ channel: chat.channel, lead: chat.lead, messages });
    } catch (e) {
      d.log("assistant could not answer", e);
    }
  }

  // Written while more came in, or after staff stepped in or switched it off: don't send it.
  const now = await d.store.reload(id);
  if (now.status !== "assistant" || !(await d.store.activeChannels()).includes(chat.channel))
    return;
  if ((await d.store.messages(id)).at(-1)?.id !== last.id) return;

  const text = answer?.reply.trim() ?? "";
  let reason: HandoverReason | null = tooMany
    ? "too_many_messages"
    : !answer
      ? "assistant_error"
      : answer.handover === "none"
        ? null
        : answer.handover;
  // A photo may be a passport, and nobody has heard a voice note: staff take over whatever the assistant decided.
  if (reason !== "ready_for_documents" && reason !== "not_an_enquiry") {
    if (sent("file")) reason = "sent_file";
    else if (sent("voice")) reason = "sent_voice";
  }
  // An answer with nothing to send would leave the customer waiting.
  if (!reason && !text) reason = "assistant_error";

  const lead = answer ? mergeLead(chat.lead, answer.lead) : chat.lead;
  const summary = answer?.summary.trim() || last.text;
  await d.store.saveLead(id, lead, summary);

  if (reason) {
    // The handover is saved before the message goes out, so a failed send can't lose the lead.
    await d.store.handOver(id, reason);
    if (reason !== "not_an_enquiry")
      await d.store.saveEnquiry(chat, lead, summary, reason, isUrdu(last.text) ? "ur" : "en");
    await alertStaff(d, chat, lead, summary, reason);
    if (reason === "not_an_enquiry") return;
  }

  try {
    const body =
      reason === "assistant_error" || reason === "too_many_messages" || !text ? fallback : text;
    const ids = await d.send(chat.channel, chat.contactId, body);
    await d.store.addMessage(id, {
      role: "assistant",
      text: body,
      kind: "text",
      externalId: ids[0] ?? null,
    });
  } catch (e) {
    d.log("reply was not delivered", e);
    if (!reason) {
      await d.store.handOver(id, "assistant_error");
      await d.store.saveEnquiry(
        chat,
        lead,
        `${summary} (The assistant's last reply was not delivered.)`,
        "assistant_error",
        isUrdu(last.text) ? "ur" : "en",
      );
      await alertStaff(d, chat, lead, summary, "assistant_error");
    }
  }
}

/** The lead is already saved, so a failed alert must not stop the customer's reply. */
async function alertStaff(
  d: Deps,
  chat: Conversation,
  lead: Lead,
  summary: string,
  reason: HandoverReason,
) {
  try {
    await d.alert(chat, lead, summary, reason);
  } catch (e) {
    d.log("staff alert was not sent", e);
  }
}
