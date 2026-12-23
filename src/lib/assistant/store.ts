import type { SupabaseClient } from "@supabase/supabase-js";
import { EMPTY_LEAD, type Channel, type Lead } from "./prompt";
import type { ChatMessage, Conversation, HandoverReason, Store } from "./flow";

/** The assistant's tables (supabase/migrations/20261223_enquiry_assistant.sql), read and written with the server key. */
type Row = {
  id: string;
  channel: Channel;
  contact_id: string;
  contact_name: string | null;
  phone: string | null;
  status: "assistant" | "human";
  lead: Partial<Lead> | null;
  enquiry_id: string | null;
};
const COLUMNS = "id,channel,contact_id,contact_name,phone,status,lead,enquiry_id";
/** A reply that stopped half-way frees the chat after this long. */
const CLAIM_MS = 150_000;

const toConversation = (r: Row): Conversation => ({
  id: r.id,
  channel: r.channel,
  contactId: r.contact_id,
  name: r.contact_name,
  phone: r.phone,
  status: r.status,
  lead: { ...EMPTY_LEAD, ...r.lead },
  enquiryId: r.enquiry_id,
});

export const HANDOVER_TEXT: Record<HandoverReason, string> = {
  ready_for_documents: "Ready to send documents",
  asked_for_person: "Asked for a person",
  existing_customer: "Has a question about an existing booking",
  cannot_answer: "Needs an answer the assistant doesn't have",
  not_an_enquiry: "Not an enquiry",
  sent_file: "Sent a photo or document",
  sent_voice: "Sent a voice note",
  staff_replied: "Staff replied",
  too_many_messages: "Long chat, needs a person",
  assistant_error: "The assistant could not reply",
};
export const CHANNEL_NAME: Record<Channel, string> = {
  whatsapp: "WhatsApp",
  messenger: "Facebook",
  instagram: "Instagram",
};

/** The lead as an enquiries row, cut to that table's limits. */
export function enquiryFromLead(
  c: Conversation,
  lead: Lead,
  summary: string,
  reason: HandoverReason,
  language: "en" | "ur",
) {
  const channel = CHANNEL_NAME[c.channel];
  const typed = lead.phone?.trim() ?? "";
  const phone =
    typed.length >= 5 ? typed : c.phone ? `+${c.phone.replace(/^\+/, "")}` : "Not given";
  const details = [
    lead.hotels && `Hotels: ${lead.hotels}`,
    lead.room && `Room: ${lead.room}`,
    lead.city && `From: ${lead.city}`,
    lead.quoted && `Quoted: ${lead.quoted}`,
  ].filter(Boolean);
  const people = lead.travellers === null ? null : Math.round(lead.travellers);
  return {
    name: (lead.name?.trim() || c.name?.trim() || `${channel} customer`).slice(0, 120),
    phone: phone.slice(0, 40),
    package: lead.days ? `Umrah, ${lead.days} days` : null,
    travellers: people !== null && people >= 1 && people <= 500 ? people : null,
    preferred_month: lead.season?.slice(0, 80) || null,
    message: [`${channel}: ${HANDOVER_TEXT[reason]}.`, summary, ...details]
      .join("\n")
      .slice(0, 2000),
    language,
    status: "new",
  };
}

export function supabaseStore(db: SupabaseClient): Store {
  const check = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
    if (error) throw new Error(`database: ${error.message}`);
    return data;
  };
  const patch = async (id: string, values: Record<string, unknown>) => {
    check(await db.from("assistant_conversations").update(values).eq("id", id));
  };
  return {
    async activeChannels() {
      const row = check(
        await db.from("assistant_settings").select("enabled,channels").eq("id", 1).maybeSingle(),
      ) as { enabled: boolean; channels: Channel[] } | null;
      return row?.enabled ? row.channels : [];
    },
    async conversation(msg) {
      const found = async () =>
        check(
          await db
            .from("assistant_conversations")
            .select(COLUMNS)
            .eq("channel", msg.channel)
            .eq("contact_id", msg.contactId)
            .maybeSingle(),
        ) as Row | null;
      // A WhatsApp event may carry the customer's user id, their number, or both. Match on the number too, so that
      // a staff reply always stops the assistant in the chat it belongs to.
      const foundByPhone = async () =>
        msg.phone
          ? (check(
              await db
                .from("assistant_conversations")
                .select(COLUMNS)
                .eq("channel", msg.channel)
                .eq("phone", msg.phone)
                .limit(1)
                .maybeSingle(),
            ) as Row | null)
          : null;
      let row = (await found()) ?? (await foundByPhone());
      if (!row) {
        check(
          await db.from("assistant_conversations").upsert(
            {
              channel: msg.channel,
              contact_id: msg.contactId,
              contact_name: msg.name?.slice(0, 120) ?? null,
              phone: msg.phone?.slice(0, 40) ?? null,
            },
            { onConflict: "channel,contact_id", ignoreDuplicates: true },
          ),
        );
        row = await found();
      }
      if (!row) throw new Error("database: the conversation was not saved");
      return toConversation(row);
    },
    async reload(id) {
      return toConversation(
        check(
          await db.from("assistant_conversations").select(COLUMNS).eq("id", id).single(),
        ) as Row,
      );
    },
    async addMessage(conversationId, m) {
      const { error } = await db.from("assistant_messages").insert({
        conversation_id: conversationId,
        role: m.role,
        body: m.text,
        kind: m.kind,
        external_id: m.externalId,
      });
      if (error?.code === "23505") return false;
      check({ data: null, error });
      await patch(conversationId, { last_message_at: new Date().toISOString() });
      return true;
    },
    async hasMessage(externalId) {
      return !!check(
        await db
          .from("assistant_messages")
          .select("id")
          .eq("external_id", externalId)
          .maybeSingle(),
      );
    },
    async messages(conversationId) {
      const rows = check(
        await db
          .from("assistant_messages")
          .select("id,role,body,kind")
          .eq("conversation_id", conversationId)
          .order("id", { ascending: false })
          .limit(200),
      ) as Array<{
        id: number;
        role: ChatMessage["role"];
        body: string;
        kind: ChatMessage["kind"];
      }>;
      return rows
        .reverse()
        .map((r) => ({ id: String(r.id), role: r.role, text: r.body, kind: r.kind }));
    },
    async claim(id) {
      const now = Date.now();
      const rows = check(
        await db
          .from("assistant_conversations")
          .update({ busy_until: new Date(now + CLAIM_MS).toISOString() })
          .eq("id", id)
          .or(`busy_until.is.null,busy_until.lt.${new Date(now).toISOString()}`)
          .select("id"),
      ) as unknown[];
      return rows.length === 1;
    },
    release: (id) => patch(id, { busy_until: null }),
    saveLead: (id, lead, summary) => patch(id, { lead, summary: summary.slice(0, 1000) }),
    handOver: (id, reason) =>
      patch(id, {
        status: "human",
        handover_reason: reason,
        handed_over_at: new Date().toISOString(),
      }),
    async saveEnquiry(c, lead, summary, reason, language) {
      const row = enquiryFromLead(c, lead, summary, reason, language);
      if (c.enquiryId) {
        check(await db.from("enquiries").update(row).eq("id", c.enquiryId));
        return;
      }
      const saved = check(await db.from("enquiries").insert(row).select("id").single()) as {
        id: string;
      };
      await patch(c.id, { enquiry_id: saved.id });
    },
  };
}
