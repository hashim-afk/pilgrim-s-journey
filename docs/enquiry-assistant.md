# Enquiry assistant

Answers new messages on WhatsApp, Facebook Messenger and Instagram, and hands the customer to staff when they are ready
to send documents. Merging the code turns nothing on: it needs the database tables, the settings below, Meta's webhook
and the switch under Admin → Enquiries.

## How it works

1. Meta (Facebook, Instagram) and YCloud (WhatsApp) call `/api/assistant/webhook` (`src/routes/api.assistant.webhook.ts`). The signature is checked and the call is answered at once.
2. `src/lib/assistant/flow.ts` stores the message, waits a few seconds for the customer to finish, and asks Claude for a reply.
3. Claude gets the rules in `prompt.ts` and the facts in `facts.ts`. The facts are the website's own prices, hotels, group dates and FAQs, read each time.
4. On a handover the chat stops being answered and the lead is saved as an enquiry.

A chat is handed over when the customer is ready to send documents, asks for a person, has an existing booking, sends any
photo, document or voice note, or needs something the facts don't cover. It also happens when staff reply themselves, and when Claude or Meta fails.
Staff give a chat back with "Let the assistant answer".

Each handover sends a WhatsApp alert to `ALERT_WHATSAPP_NUMBER`. Messages from that number are never treated as a customer.

The assistant doesn't announce that it is automated. It never claims to be human either: a customer who asks is handed to staff.
WhatsApp's policy asks for a way to reach a person and doesn't ask for a disclosure. Meta's Messenger and Instagram policy
requires one where the law does (it names California and Germany) and recommends it elsewhere.

## Turning it on

1. **Database:** run `supabase/migrations/20261223_enquiry_assistant.sql` on staging, then production. Undo: `supabase/rollback/20261223_enquiry_assistant_rollback.sql`.
2. **WhatsApp, through YCloud:** Meta only lets a partner connect a number that stays in use in the WhatsApp Business app ("coexistence").
   - Before: app version 2.24.17 or newer, the phone at hand, and an admin of the agency's Meta business portfolio.
   - In YCloud: WhatsApp accounts → Create Channel → WhatsApp Business APP Coexistence → Connect, then scan the QR code from the app.
   - Webhook address: `https://karwanehasnat.com/api/assistant/webhook`. Events: `whatsapp.inbound_message.received` and `whatsapp.smb.message.echoes` only.
   - Afterwards: linked computers are signed out and must be linked again, broadcast lists become read-only, and the app must be opened at least every 13 days or the connection ends.
   - Not confirmed until sign-up: that YCloud's free plan includes an API key and webhooks (its "custom apps" need a paid plan, from $39 a month billed yearly), and that it accepts this Pakistani number (Pakistan isn't on its list of unsupported countries).
   - Without YCLOUD_API_KEY the code talks to Meta directly, which suits a separate number that is not in the phone app.
   - Staff alerts: create a WhatsApp template named `customer_needs_reply`, category Utility, language English (`en`), and wait for approval:
     `A customer is waiting for your reply. Name: {{1}}. Contact: {{2}}. Reason: {{3}}. Details: {{4}}. Please open the chat in the WhatsApp Business app.`
3. **Facebook and Instagram:** a Meta app in the agency's business portfolio, connected to the Facebook page and the Instagram professional account.
   - Meta's documentation says Instagram Standard Access is enough for an account the business owns. Check in the app dashboard whether Messenger needs App Review.
   - Webhook address: `https://karwanehasnat.com/api/assistant/webhook`. Fields: Page `messages` and `message_echoes`; Instagram `messages`.
4. **Vercel environment variables (Production only, marked sensitive):**

   | Name                                         | What it is                                                               |
   | -------------------------------------------- | ------------------------------------------------------------------------ |
   | `ANTHROPIC_API_KEY`                          | Claude API key, with a monthly spend limit set in the Console            |
   | `SUPABASE_SECRET_KEY`                        | Supabase secret key (server only)                                        |
   | `META_VERIFY_TOKEN`                          | Any long random text, typed again in Meta's webhook form                 |
   | `META_APP_SECRET`                            | Meta app → Basic settings                                                |
   | `INSTAGRAM_APP_SECRET`                       | Instagram login's own app secret, if used                                |
   | `WHATSAPP_NUMBER`                            | The WhatsApp Business number, such as +92…                               |
   | `YCLOUD_API_KEY`                             | YCloud → Developers                                                      |
   | `YCLOUD_WEBHOOK_SECRET`                      | The signing secret of the YCloud webhook                                 |
   | `ALERT_WHATSAPP_NUMBER`                      | Staff's other WhatsApp number, for alerts. Must not be `WHATSAPP_NUMBER` |
   | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Only for a number connected to Meta directly, without YCloud             |
   | `MESSENGER_TOKEN`                            | Page access token                                                        |
   | `INSTAGRAM_TOKEN`                            | Instagram access token (long-lived tokens expire and must be renewed)    |

5. **Privacy page:** say that chats may be answered automatically and that messages are processed by YCloud and Anthropic's Claude. Claude Opus 5.6 needs 30-day data retention.
6. Switch it on under Admin → Enquiries, and send a test message on each channel.

## Costs that grow with use

- YCloud: advertises a free plan and no fee on top of Meta's prices (checked December 2026).
- Meta: from 1 October 2026 each WhatsApp number gets 1,000 free replies a month, then pays per reply. Check Meta's rate card for Pakistan.
- Staff alerts: one paid Utility message each, about $0.015 in Pakistan (third-party figures, December 2026).
- Claude: billed per reply. The model is set in `src/lib/assistant/brain.ts`.
