import { createHmac } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultContent } from "../content";
import { askClaude, toTurns } from "./brain";
import {
  parseWebhook,
  parseYCloud,
  sendAlert,
  sendReply,
  signatureIsValid,
  splitText,
  yCloudSignatureIsValid,
  type Incoming,
} from "./channels";
import { buildFacts } from "./facts";
import {
  handleIncoming,
  MAX_REPLIES,
  mergeLead,
  type ChatMessage,
  type Conversation,
  type Deps,
} from "./flow";
import { EMPTY_LEAD, systemPrompt, type AssistantReply, type Channel } from "./prompt";
import { enquiryFromLead } from "./store";
import { handleWebhook, verifyWebhook } from "./webhook.server";

const DEC = new Date("2026-12-23T06:00:00Z");

describe("facts", () => {
  const facts = buildFacts(defaultContent, DEC);
  it("gives the website's current prices with the website's hotel names", () => {
    expect(facts).toContain(
      "15 days: sharing 245,000, quad 251,000, triple 262,000, double 282,000",
    );
    expect(facts).toContain("Luluat Al Tawheed (about 950 m from the Haram)");
    expect(facts).toContain("Flight ticket not included");
    expect(facts).toContain("sharing not offered");
  });
  it("drops price lists that have ended, and says so when none is left", () => {
    expect(buildFacts(defaultContent, new Date("2027-02-05T06:00:00Z"))).not.toContain("245,000");
    expect(buildFacts(defaultContent, new Date("2027-06-01T06:00:00Z"))).toContain(
      "Do not quote any price",
    );
  });
});

const wa = (value: object, field = "messages") => ({
  object: "whatsapp_business_account",
  entry: [
    { id: "1", changes: [{ field, value: { metadata: { phone_number_id: "PN" }, ...value } }] },
  ],
});
const parse = (p: unknown) => parseWebhook(p, { phoneNumberId: "PN" });

describe("reading Meta's messages", () => {
  it("reads a WhatsApp text with name and number", () => {
    const [m] = parse(
      wa({
        contacts: [{ profile: { name: "Ali" }, wa_id: "923001234567", user_id: "PK.1" }],
        messages: [
          {
            from: "923001234567",
            from_user_id: "PK.1",
            id: "w1",
            type: "text",
            text: { body: "Salam" },
          },
        ],
      }),
    );
    expect(m).toEqual({
      from: "customer",
      channel: "whatsapp",
      contactId: "PK.1",
      externalId: "w1",
      name: "Ali",
      phone: "923001234567",
      text: "Salam",
      kind: "text",
    });
  });
  it("reads a WhatsApp customer whose number is hidden", () => {
    const [m] = parse(
      wa({
        contacts: [{ profile: { name: "Sana" }, user_id: "PK.2" }],
        messages: [{ from_user_id: "PK.2", id: "w2", type: "text", text: { body: "Hi" } }],
      }),
    );
    expect(m).toMatchObject({ contactId: "PK.2", phone: null, name: "Sana" });
  });
  it("marks photos as files and voice notes as voice, and skips reactions, receipts and other numbers", () => {
    const msg = (type: string, extra = {}) => ({ from: "92300", id: type, type, ...extra });
    const out = parse(
      wa({
        messages: [msg("image", { image: { caption: "passport" } }), msg("audio"), msg("reaction")],
      }),
    );
    expect(out.map((m) => [m.kind, m.text])).toEqual([
      ["file", "[photo] passport"],
      ["voice", "[voice note]"],
    ]);
    expect(parse(wa({ statuses: [{ id: "x" }] }))).toEqual([]);
    expect(
      parse(
        wa({
          metadata: { phone_number_id: "OTHER" },
          messages: [msg("text", { text: { body: "hi" } })],
        }),
      ),
    ).toEqual([]);
  });
  it("sees a reply typed on the WhatsApp Business app as staff", () => {
    const [m] = parse(
      wa(
        {
          message_echoes: [
            { from: "agency", to: "92300", id: "e1", type: "text", text: { body: "Ji" } },
          ],
        },
        "smb_message_echoes",
      ),
    );
    expect(m).toMatchObject({ from: "staff", contactId: "92300", externalId: "e1" });
  });
  it("reads Facebook and Instagram messages, and their echoes as staff", () => {
    const page = (object: string, message: object) => ({
      object,
      entry: [{ messaging: [{ sender: { id: "S" }, recipient: { id: "R" }, message }] }],
    });
    expect(parse(page("page", { mid: "m1", text: "price?" }))[0]).toMatchObject({
      from: "customer",
      channel: "messenger",
      contactId: "S",
    });
    expect(parse(page("instagram", { mid: "m2", is_echo: true, text: "hello" }))[0]).toMatchObject({
      from: "staff",
      channel: "instagram",
      contactId: "R",
    });
    expect(
      parse(page("instagram", { mid: "m3", attachments: [{ type: "image" }] }))[0],
    ).toMatchObject({ kind: "file" });
  });
  it("ignores anything unexpected", () => {
    for (const p of [
      null,
      "x",
      {},
      { object: "page", entry: "no" },
      { object: "user", entry: [{}] },
    ])
      expect(parse(p)).toEqual([]);
  });
});

const sign = (body: string, secret = "s3cret") =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

/** Shapes from YCloud's own webhook examples (docs.ycloud.com, "Webhook examples"). */
const yc = (message: object) => ({
  id: "evt_1",
  type: "whatsapp.inbound_message.received",
  apiVersion: "v2",
  whatsappInboundMessage: {
    id: "y1",
    wamid: "wamid.1",
    from: "+923001234567",
    to: "+923150000000",
    customerProfile: { name: "Ali" },
    type: "text",
    text: { body: "Salam" },
    ...message,
  },
});
const ycEcho = (message: object) => ({
  type: "whatsapp.smb.message.echoes",
  whatsappMessage: {
    id: "y2",
    wamid: "wamid.2",
    from: "+923150000000",
    to: "+923001234567",
    type: "text",
    text: { body: "I will call you" },
    ...message,
  },
});
const parseYc = (p: unknown) => parseYCloud(p, { number: "+92 315 0000000" });

describe("reading WhatsApp through YCloud", () => {
  it("reads a customer's message with name and number", () => {
    expect(parseYc(yc({}))).toEqual([
      {
        from: "customer",
        channel: "whatsapp",
        contactId: "923001234567",
        externalId: "wamid.1",
        name: "Ali",
        phone: "923001234567",
        text: "Salam",
        kind: "text",
      },
    ]);
  });
  it("reads a customer whose number is hidden", () => {
    const [m] = parseYc(yc({ from: undefined, fromUserId: "PK.1" }));
    expect(m).toMatchObject({ contactId: "PK.1", phone: null });
  });
  it("sees a reply typed on the WhatsApp Business app as staff", () => {
    expect(parseYc(ycEcho({ toUserId: "PK.1" }))[0]).toMatchObject({
      from: "staff",
      contactId: "PK.1",
      phone: "923001234567",
      externalId: "wamid.2",
      name: null,
    });
  });
  it("marks photos and voice notes, and skips groups, reactions, other numbers and other events", () => {
    const [photo] = parseYc(yc({ type: "image", image: { caption: "passport" } }));
    expect(photo).toMatchObject({ kind: "file", text: "[photo] passport" });
    expect(parseYc(yc({ type: "audio", audio: {} }))[0]?.kind).toBe("voice");
    expect(parseYc(yc({ groupId: "g" }))).toEqual([]);
    expect(parseYc(yc({ type: "reaction", reaction: { emoji: "x" } }))).toEqual([]);
    expect(parseYc(yc({ to: "+923000000000" }))).toEqual([]);
    expect(parseYc({ ...yc({}), type: "whatsapp.message.updated" })).toEqual([]);
    expect(parseYCloud(yc({ to: undefined }), { number: "" })).toEqual([]);
    expect(parseYc(null)).toEqual([]);
  });
});

describe("webhook", () => {
  afterEach(() => vi.unstubAllEnvs());
  const configure = () => {
    for (const [k, v] of Object.entries({
      META_APP_SECRET: "s3cret",
      SUPABASE_SECRET_KEY: "k",
      ANTHROPIC_API_KEY: "k",
      WHATSAPP_PHONE_NUMBER_ID: "PN",
      META_VERIFY_TOKEN: "tok",
    }))
      vi.stubEnv(k, v);
  };
  const post = (body: string, signature: string) =>
    new Request("https://x.test/api/assistant/webhook", {
      method: "POST",
      body,
      headers: { "x-hub-signature-256": signature },
    });
  const body = JSON.stringify(
    wa({ messages: [{ from: "92300", id: "w1", type: "text", text: { body: "hi" } }] }),
  );

  it("accepts only deliveries signed with one of the app secrets", async () => {
    expect(await signatureIsValid(body, sign(body), ["other", "s3cret"])).toBe(true);
    expect(await signatureIsValid(body, sign(body, "wrong"), ["s3cret"])).toBe(false);
    expect(await signatureIsValid(`${body} `, sign(body), ["s3cret"])).toBe(false);
    expect(await signatureIsValid(body, null, ["s3cret"])).toBe(false);
  });
  it("does nothing until it is configured, refuses forgeries, and passes real messages on", async () => {
    const run = vi.fn();
    expect((await handleWebhook(post(body, sign(body)), run)).status).toBe(503);
    configure();
    expect((await handleWebhook(post(body, sign(body, "wrong")), run)).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
    expect((await handleWebhook(post(body, sign(body)), run)).status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
  });
  it("accepts YCloud's deliveries only with a fresh signature made with its secret", async () => {
    const text = JSON.stringify(yc({}));
    const now = Math.floor(Date.now() / 1000);
    const signed = (t: number, secret = "yc", b = text) =>
      `t=${t},s=${createHmac("sha256", secret).update(`${t}.${b}`).digest("hex")}`;
    expect(await yCloudSignatureIsValid(text, signed(now), "yc")).toBe(true);
    expect(await yCloudSignatureIsValid(`${text} `, signed(now), "yc")).toBe(false);
    expect(await yCloudSignatureIsValid(text, signed(now - 600), "yc")).toBe(false);
    expect(await yCloudSignatureIsValid(text, signed(now, ""), "")).toBe(false);

    const deliver = (signature: string, run: (m: Incoming[]) => void) =>
      handleWebhook(
        new Request("https://x.test/api/assistant/webhook", {
          method: "POST",
          body: text,
          headers: { "YCloud-Signature": signature },
        }),
        run,
      );
    const run = vi.fn();
    configure();
    vi.stubEnv("WHATSAPP_NUMBER", "+923150000000");
    // The Meta secret must not open the YCloud door.
    expect((await deliver(signed(now, "s3cret"), run)).status).toBe(503);
    vi.stubEnv("YCLOUD_WEBHOOK_SECRET", "yc");
    expect((await deliver(signed(now, "s3cret"), run)).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
    expect((await deliver(signed(now), run)).status).toBe(200);
    expect(run.mock.calls[0]?.[0]).toMatchObject([{ text: "Salam" }]);
    // Staff replying to an alert are not a customer.
    vi.stubEnv("ALERT_WHATSAPP_NUMBER", "+92 300 1234567");
    expect((await deliver(signed(now), run)).status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
  });
  it("answers Meta's address check only with the right token", async () => {
    const check = (t: string) =>
      verifyWebhook(
        new Request(`https://x.test/?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${t}`),
      );
    expect(check("").status).toBe(403);
    configure();
    expect(check("bad").status).toBe(403);
    expect(await check("tok").text()).toBe("42");
  });
});

describe("sending", () => {
  it("keeps every Instagram part under the byte limit without losing text", () => {
    const text = Array.from({ length: 200 }, (_, i) => `عمرہ پیکج ${i}`).join("\n");
    const parts = splitText(text, 950);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(950);
    expect(parts.join("\n").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
    expect(splitText("ا".repeat(2000), 950).join("")).toBe("ا".repeat(2000));
  });
  it("addresses a WhatsApp number and a hidden-number customer the way Meta expects, and reports a refusal", async () => {
    const cfg = {
      yCloudKey: "",
      whatsappNumber: "",
      alertNumber: "",
      whatsappToken: "t",
      phoneNumberId: "PN",
      messengerToken: "t",
      instagramToken: "t",
    };
    const ok = vi.fn(async () => Response.json({ messages: [{ id: "out1" }] }));
    expect(await sendReply(cfg, "whatsapp", "92300", "hi", ok as unknown as typeof fetch)).toEqual([
      "out1",
    ]);
    await sendReply(cfg, "whatsapp", "PK.2", "hi", ok as unknown as typeof fetch);
    const bodies = (ok.mock.calls as unknown as Array<[string, RequestInit]>).map((c) =>
      JSON.parse(String(c[1].body)),
    );
    expect(bodies[0].to).toBe("92300");
    expect(bodies[1]).toMatchObject({ recipient: "PK.2" });
    const no = async () => Response.json({ error: { message: "outside window" } }, { status: 400 });
    await expect(sendReply(cfg, "instagram", "S", "hi", no as typeof fetch)).rejects.toThrow(
      "outside window",
    );
  });
});

describe("sending through YCloud", () => {
  const cfg = {
    yCloudKey: "yk",
    whatsappNumber: "+92 315 0000000",
    alertNumber: "+92 300 0000001",
    whatsappToken: "",
    phoneNumberId: "",
    messengerToken: "t",
    instagramToken: "t",
  };
  it("uses YCloud for WhatsApp only, and returns WhatsApp's id so its echo is recognised", async () => {
    const ok = vi.fn(async () => Response.json({ id: "y9", wamid: "wamid.9", status: "sent" }));
    const send = (channel: Channel, to: string) =>
      sendReply(cfg, channel, to, "hi", ok as unknown as typeof fetch);
    expect(await send("whatsapp", "923001234567")).toEqual(["wamid.9"]);
    await send("whatsapp", "PK.1");
    await send("messenger", "F1");
    const calls = (ok.mock.calls as unknown as Array<[string, RequestInit]>).map(([url, init]) => ({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    }));
    expect(calls[0]).toMatchObject({
      url: "https://api.ycloud.com/v2/whatsapp/messages/sendDirectly",
      headers: { "X-API-Key": "yk" },
      body: { from: "+923150000000", to: "+923001234567", type: "text", text: { body: "hi" } },
    });
    expect(calls[1]?.body).toMatchObject({ recipient: "PK.1" });
    expect(calls[1]?.body.to).toBeUndefined();
    expect(calls[2]?.url).toContain("graph.facebook.com");
    expect(calls[2]?.headers["X-API-Key"]).toBeUndefined();
  });
  it("alerts staff with the approved template, and does nothing without an alert number", async () => {
    const ok = vi.fn(async () => Response.json({ wamid: "a" }));
    const values = {
      customer: "Ali",
      contact: "WhatsApp",
      reason: "",
      summary: "15 days\n\n4 people",
    };
    await sendAlert({ ...cfg, alertNumber: "" }, values, ok as unknown as typeof fetch);
    expect(ok).not.toHaveBeenCalled();
    await sendAlert(cfg, values, ok as unknown as typeof fetch);
    const init = (ok.mock.calls as unknown as Array<[string, RequestInit]>)[0]![1];
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ from: "+923150000000", to: "+923000000001", type: "template" });
    expect(body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual([
      "Ali",
      "WhatsApp",
      "-",
      "15 days 4 people",
    ]);
  });
  it("reports a message YCloud accepted but WhatsApp refused", async () => {
    const no = async () => Response.json({ status: "failed", errorMessage: "outside window" });
    await expect(sendReply(cfg, "whatsapp", "923", "hi", no as typeof fetch)).rejects.toThrow(
      "outside window",
    );
  });
});

/** An in-memory stand-in for the database. */
function world(answers: Array<Partial<AssistantReply> | Error>) {
  const chat: Conversation & { reason?: string; busy?: boolean } = {
    id: "c",
    channel: "whatsapp",
    contactId: "92300",
    name: "Ali",
    phone: "92300",
    status: "assistant",
    lead: EMPTY_LEAD,
    enquiryId: null,
  };
  const messages: Array<ChatMessage & { externalId: string | null }> = [];
  const sent: string[] = [];
  const enquiries: Array<ReturnType<typeof enquiryFromLead>> = [];
  const state = {
    active: ["whatsapp", "messenger", "instagram"] as Channel[],
    sendFails: false,
    alertFails: false,
  };
  const add = (
    role: ChatMessage["role"],
    text: string,
    kind: Incoming["kind"],
    externalId: string | null,
  ) => messages.push({ id: String(messages.length + 1), role, text, kind, externalId });
  const ask = vi.fn(async (): Promise<AssistantReply> => {
    const a = answers.shift() ?? {};
    if (a instanceof Error) throw a;
    return {
      reply: "Ji",
      language: "roman_urdu",
      lead: EMPTY_LEAD,
      handover: "none",
      summary: "Wants Umrah",
      ...a,
    };
  });
  const alerts: string[] = [];
  const deps: Deps = {
    ask,
    alert: async (_c, _lead, _summary, reason) => {
      alerts.push(reason);
      if (state.alertFails) throw new Error("refused");
    },
    wait: async () => {},
    log: () => {},
    send: async (_c, _id, text) => {
      if (state.sendFails) throw new Error("refused");
      sent.push(text);
      return [`out${sent.length}`];
    },
    store: {
      activeChannels: async () => state.active,
      conversation: async () => ({ ...chat }),
      reload: async () => ({ ...chat }),
      addMessage: async (_id, m) => {
        if (m.externalId && messages.some((x) => x.externalId === m.externalId)) return false;
        add(m.role, m.text, m.kind, m.externalId);
        return true;
      },
      hasMessage: async (id) => messages.some((m) => m.externalId === id),
      messages: async () => [...messages],
      claim: async () => (chat.busy ? false : (chat.busy = true)),
      release: async () => {
        chat.busy = false;
      },
      saveLead: async (_id, lead) => {
        chat.lead = lead;
      },
      handOver: async (_id, reason) => {
        chat.status = "human";
        chat.reason = reason;
      },
      saveEnquiry: async (c, lead, summary, reason, language) => {
        enquiries.push(enquiryFromLead(c, lead, summary, reason, language));
      },
    },
  };
  let n = 0;
  const say = (text: string, extra: Partial<Incoming> = {}) =>
    handleIncoming(deps, {
      from: "customer",
      channel: "whatsapp",
      contactId: "92300",
      externalId: `in${++n}`,
      name: "Ali",
      phone: "92300",
      text,
      kind: "text",
      ...extra,
    });
  return { chat, messages, sent, alerts, enquiries, state, ask, deps, say };
}

describe("handling a chat", () => {
  it("answers, remembers details, then hands over when the customer is ready to send documents", async () => {
    const w = world([
      { lead: { ...EMPTY_LEAD, season: "Ramadan 2027", days: 15 } },
      {
        handover: "ready_for_documents",
        reply: "Our team will reply here.",
        lead: { ...EMPTY_LEAD, travellers: 4, room: "quad" },
      },
    ]);
    await w.say("Ramzan 15 din");
    expect(w.chat.status).toBe("assistant");
    expect(w.enquiries).toEqual([]);
    expect(w.alerts).toEqual([]);
    await w.say("Theek hai, passport bhej deta hoon");
    expect(w.chat).toMatchObject({ status: "human", reason: "ready_for_documents" });
    expect(w.enquiries).toHaveLength(1);
    expect(w.enquiries[0]).toMatchObject({
      name: "Ali",
      phone: "+92300",
      package: "Umrah, 15 days",
      travellers: 4,
      preferred_month: "Ramadan 2027",
      status: "new",
    });
    await w.say("hello?");
    expect(w.sent).toHaveLength(2);
    expect(w.alerts).toEqual(["ready_for_documents"]);
    expect(w.ask).toHaveBeenCalledTimes(2);
  });
  it("stays silent when switched off, or when the channel isn't chosen", async () => {
    const w = world([]);
    w.state.active = ["instagram"];
    await w.say("hi");
    expect(w.messages).toEqual([]);
    expect(w.sent).toEqual([]);
  });
  it("answers a message once when Meta delivers it twice", async () => {
    const w = world([]);
    await w.say("hi", { externalId: "same" });
    await w.say("hi", { externalId: "same" });
    expect(w.sent).toHaveLength(1);
  });
  it("answers several quick messages with one reply", async () => {
    const w = world([]);
    await Promise.all([w.say("Salam"), w.say("Ramzan ka rate?"), w.say("4 log")]);
    expect(w.sent).toHaveLength(1);
  });
  it("rewrites a reply when another message arrives while it is being written", async () => {
    const w = world([{ reply: "old" }, { reply: "new" }]);
    let interrupt = true;
    const ask = w.deps.ask;
    w.deps.ask = async (i) => {
      if (interrupt) {
        interrupt = false;
        await w.deps.store.addMessage("c", {
          role: "customer",
          text: "actually 21 days",
          kind: "text",
          externalId: "late",
        });
      }
      return ask(i);
    };
    await w.say("15 days");
    expect(w.sent).toEqual(["new"]);
  });
  it("stops when staff reply themselves, but not for its own echo", async () => {
    const w = world([]);
    await w.say("hi");
    await w.say("Ji", { from: "staff", externalId: "out1" });
    expect(w.chat.status).toBe("assistant");
    await w.say("Main Safdar bol raha hoon", { from: "staff", externalId: "phone1" });
    expect(w.chat).toMatchObject({ status: "human", reason: "staff_replied" });
    expect(w.alerts).toEqual([]);
  });
  it("drops a reply when staff take over while it is being written", async () => {
    const w = world([]);
    w.deps.ask = async () => {
      w.chat.status = "human";
      return { reply: "late", language: "en", lead: EMPTY_LEAD, handover: "none", summary: "" };
    };
    await w.say("hi");
    expect(w.sent).toEqual([]);
  });
  it("hands over any photo or document", async () => {
    const w = world([{ reply: "Our team will look at this." }]);
    await w.say("[photo]", { kind: "file" });
    expect(w.chat).toMatchObject({ status: "human", reason: "sent_file" });
    expect(w.enquiries).toHaveLength(1);
  });
  it("hands over a voice note, even if the assistant would carry on", async () => {
    const w = world([{ reply: "A team member will listen and reply here." }]);
    await w.say("[voice note]", { kind: "voice" });
    expect(w.chat).toMatchObject({ status: "human", reason: "sent_voice" });
    expect(w.enquiries[0]?.message).toContain("Sent a voice note");
    expect(w.alerts).toEqual(["sent_voice"]);
  });
  it("still answers the customer and keeps the lead when the alert fails", async () => {
    const w = world([{ handover: "cannot_answer", reply: "Our team will reply here." }]);
    w.state.alertFails = true;
    await w.say("Child fare?");
    expect(w.sent).toEqual(["Our team will reply here."]);
    expect(w.enquiries).toHaveLength(1);
  });
  it("leaves private messages to staff without replying or making an enquiry", async () => {
    const w = world([{ handover: "not_an_enquiry", reply: "" }]);
    await w.say("Abbu ghar kab aa rahe hain?");
    expect(w.chat.status).toBe("human");
    expect(w.sent).toEqual([]);
    expect(w.enquiries).toEqual([]);
  });
  it("never leaves a customer waiting when Claude or Meta fails", async () => {
    const a = world([new Error("down")]);
    await a.say("عمرہ کا ریٹ؟");
    expect(a.chat.status).toBe("human");
    expect(a.sent[0]).toContain("ہماری ٹیم");
    expect(a.enquiries).toHaveLength(1);
    const b = world([]);
    b.state.sendFails = true;
    await b.say("hi");
    expect(b.chat.status).toBe("human");
    expect(b.enquiries[0]?.message).toContain("not delivered");
    expect(b.alerts).toEqual(["assistant_error"]);
  });
  it("hands over a chat that goes on too long", async () => {
    const w = world([]);
    for (let i = 0; i < MAX_REPLIES + 1; i++) await w.say(`q${i}`);
    expect(w.ask).toHaveBeenCalledTimes(MAX_REPLIES);
    expect(w.chat).toMatchObject({ status: "human", reason: "too_many_messages" });
  });
  it("ends when it is switched off in the middle", async () => {
    const w = world([]);
    w.deps.ask = async () => {
      w.state.active = [];
      return { reply: "late", language: "en", lead: EMPTY_LEAD, handover: "none", summary: "" };
    };
    await w.say("hi");
    expect(w.sent).toEqual([]);
  });
});

describe("leads", () => {
  const chat: Conversation = {
    id: "c",
    channel: "instagram",
    contactId: "S",
    name: null,
    phone: null,
    status: "assistant",
    lead: EMPTY_LEAD,
    enquiryId: null,
  };
  it("keeps earlier details and fits the enquiries table's limits", () => {
    expect(mergeLead({ ...EMPTY_LEAD, days: 21 }, { ...EMPTY_LEAD, travellers: 2 })).toMatchObject({
      days: 21,
      travellers: 2,
    });
    const row = enquiryFromLead(
      chat,
      { ...EMPTY_LEAD, name: "x".repeat(300), travellers: 9000, quoted: "y".repeat(3000) },
      "s",
      "cannot_answer",
      "en",
    );
    expect(row).toMatchObject({ phone: "Not given", travellers: null });
    expect(row.name).toHaveLength(120);
    expect(row.message.length).toBeLessThanOrEqual(2000);
  });
});

describe("asking Claude", () => {
  const messages: ChatMessage[] = [
    { id: "1", role: "staff", text: "old", kind: "text" },
    { id: "2", role: "customer", text: "Ramadan price?", kind: "text" },
  ];
  const client = (stop_reason: string, sentBodies: unknown[] = []) =>
    new Anthropic({
      apiKey: "test",
      dangerouslyAllowBrowser: true,
      maxRetries: 0,
      fetch: async (_url, init) => {
        sentBodies.push(JSON.parse(String(init?.body)));
        const reply: AssistantReply = {
          reply: "Ji",
          language: "roman_urdu",
          lead: EMPTY_LEAD,
          handover: "none",
          summary: "s",
        };
        return Response.json({
          id: "m",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-6",
          content: [{ type: "text", text: JSON.stringify(reply) }],
          stop_reason,
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      },
    });
  it("starts with the customer and keeps the changing part out of the cached text", async () => {
    expect(toTurns(messages)).toEqual([{ role: "user", content: "Ramadan price?" }]);
    const bodies: Array<{ system: Array<{ text: string }>; messages: Array<{ role: string }> }> =
      [];
    const out = await askClaude(client("end_turn", bodies), {
      facts: "FACTS",
      channel: "whatsapp",
      lead: EMPTY_LEAD,
      messages,
    });
    expect(out.reply).toBe("Ji");
    expect(bodies[0]!.system[0]!.text).toBe(systemPrompt("FACTS"));
    expect(bodies[0]!.messages.map((m) => m.role)).toEqual(["user", "system"]);
  });
  it("treats a refusal or cut-off answer as no answer", async () => {
    await expect(
      askClaude(client("refusal"), { facts: "", channel: "whatsapp", lead: EMPTY_LEAD, messages }),
    ).rejects.toThrow("no usable reply");
  });
});
