import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/admin-layout";
import { ago } from "@/components/admin-ui";
import { fill, useAdminI18n } from "@/lib/admin-i18n";
import { getSupabase } from "@/lib/supabase";

/**
 * The enquiry assistant on the Enquiries page: its on/off switch, recent chats, and the chat behind an enquiry.
 * Until its tables exist in the database (supabase/migrations/20261223_enquiry_assistant.sql) nothing is shown.
 */
type Chat = {
  id: string;
  channel: string;
  contact_name: string | null;
  phone: string | null;
  status: "assistant" | "human";
  summary: string | null;
  enquiry_id: string | null;
  last_message_at: string;
};
type Message = { id: number; role: "customer" | "assistant" | "staff"; body: string };

const CHANNEL: Record<string, string> = {
  whatsapp: "WhatsApp",
  messenger: "Facebook",
  instagram: "Instagram",
};
const INBOX = "https://business.facebook.com/latest/inbox";

export function AssistantPanel({ onOpenEnquiry }: { onOpenEnquiry: (id: string) => void }) {
  const { t, lang } = useAdminI18n();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const db = getSupabase();
    const settings = await db
      .from("assistant_settings")
      .select("enabled")
      .eq("id", 1)
      .maybeSingle();
    if (settings.error || !settings.data) return;
    const recent = await db
      .from("assistant_conversations")
      .select("id,channel,contact_name,phone,status,summary,enquiry_id,last_message_at")
      .order("last_message_at", { ascending: false })
      .limit(20);
    setEnabled(settings.data.enabled as boolean);
    if (!recent.error) setChats(recent.data as Chat[]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function toggle() {
    setSaving(true);
    const { error } = await getSupabase()
      .from("assistant_settings")
      .update({ enabled: !enabled, updated_at: new Date().toISOString() })
      .eq("id", 1);
    setSaving(false);
    if (error) {
      toast.error(fill(t.notSaved, { msg: error.message }));
      return;
    }
    setEnabled(!enabled);
    toast.success(enabled ? t.asTurnedOff : t.asTurnedOn);
  }

  async function setStatus(chat: Chat, status: Chat["status"]) {
    const { error } = await getSupabase()
      .from("assistant_conversations")
      .update({ status, handover_reason: status === "human" ? "staff_replied" : null })
      .eq("id", chat.id);
    if (error) {
      toast.error(fill(t.notSaved, { msg: error.message }));
      return;
    }
    setChats((all) => all.map((c) => (c.id === chat.id ? { ...c, status } : c)));
    toast.success(status === "human" ? t.asTaken : t.asGivenBack);
  }

  if (enabled === null) return null;
  return (
    <Collapsible
      title={t.asTitle}
      summary={enabled ? t.asOn : t.asOff}
      storageKey="assistant"
      actions={
        <Button
          variant={enabled ? "outline" : "default"}
          size="sm"
          disabled={saving}
          onClick={() => void toggle()}
        >
          {enabled ? t.asTurnOff : t.asTurnOn}
        </Button>
      }
    >
      <p className="text-sm text-muted-foreground">{t.asHelp}</p>
      <h3 className="mt-4 text-sm font-bold">{t.asChats}</h3>
      {!chats.length ? (
        <p className="mt-1 text-sm text-muted-foreground">{t.asNoChats}</p>
      ) : (
        <ul className="mt-1 divide-y divide-border">
          {chats.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-sm font-semibold">
                  <bdi dir="auto">{c.contact_name || c.phone || CHANNEL[c.channel]}</bdi>{" "}
                  <span className="font-normal text-muted-foreground">
                    {CHANNEL[c.channel]} · {ago(c.last_message_at, lang)}
                  </span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {c.status === "human" ? t.asWithYou : t.asWithAssistant}
                </p>
                {c.summary && (
                  <p className="truncate text-sm" dir="auto">
                    {c.summary}
                  </p>
                )}
              </div>
              <span className="flex flex-wrap gap-2">
                {c.enquiry_id && (
                  <Button variant="outline" size="sm" onClick={() => onOpenEnquiry(c.enquiry_id!)}>
                    {t.acOpen}
                  </Button>
                )}
                {c.status === "human" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void setStatus(c, "assistant")}
                  >
                    {t.asGiveBack}
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => void setStatus(c, "human")}>
                    {t.asTakeOver}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Collapsible>
  );
}

/** The conversation that led to an enquiry. Nothing is shown for enquiries from the website form. */
export function AssistantChat({ enquiryId }: { enquiryId: string }) {
  const { t } = useAdminI18n();
  const [chat, setChat] = useState<{ channel: string; messages: Message[] } | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const db = getSupabase();
      const found = await db
        .from("assistant_conversations")
        .select("id,channel")
        .eq("enquiry_id", enquiryId)
        .limit(1)
        .maybeSingle();
      if (found.error || !found.data) return;
      const rows = await db
        .from("assistant_messages")
        .select("id,role,body")
        .eq("conversation_id", found.data.id)
        .order("id", { ascending: false })
        .limit(200);
      if (live && !rows.error)
        setChat({
          channel: found.data.channel as string,
          messages: (rows.data as Message[]).reverse(),
        });
    })();
    return () => {
      live = false;
    };
  }, [enquiryId]);

  if (!chat) return null;
  const who = { customer: t.asCustomer, assistant: t.asAssistant, staff: t.asStaff };
  return (
    <Collapsible
      title={t.asConversation}
      summary={CHANNEL[chat.channel]}
      headingLevel={3}
      defaultOpen
      actions={
        chat.channel === "whatsapp" ? undefined : (
          <Button asChild variant="outline" size="sm">
            <a href={INBOX} target="_blank" rel="noreferrer">
              {t.asOpenInbox}
            </a>
          </Button>
        )
      }
    >
      <ol className="max-h-96 space-y-3 overflow-auto">
        {chat.messages.map((m) => (
          <li
            key={m.id}
            className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.role === "customer" ? "bg-muted" : "ms-auto bg-secondary/10"}`}
          >
            <span className="block text-xs font-semibold text-muted-foreground">{who[m.role]}</span>
            <span className="whitespace-pre-wrap" dir="auto">
              {m.body}
            </span>
          </li>
        ))}
      </ol>
    </Collapsible>
  );
}
