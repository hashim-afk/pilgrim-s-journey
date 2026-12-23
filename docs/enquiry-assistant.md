# Enquiry assistant

Answers new messages on WhatsApp, Facebook Messenger and Instagram, and hands the customer to staff when they are ready
to send documents. Merging the code turns nothing on: it needs the database tables, the settings below, Meta's webhook
and the switch under Admin → Enquiries.

## How it works

1. Meta calls `/api/assistant/webhook` (`src/routes/api.assistant.webhook.ts`). The signature is checked and Meta gets its answer at once.
2. `src/lib/assistant/flow.ts` stores the message, waits a few seconds for the customer to finish, and asks Claude for a reply.
3. Claude gets the rules in `prompt.ts` and the facts in `facts.ts`. The facts are the website's own prices, hotels, group dates and FAQs, read each time.
4. On a handover the chat stops being answered and the lead is saved as an enquiry.

A chat is handed over when the customer is ready to send documents, asks for a person, has an existing booking, sends any
photo or document, or needs something the facts don't cover. It also happens when staff reply themselves, and when Claude or Meta fails.
Staff give a chat back with "Let the assistant answer".

## Turning it on

1. **Database:** run `supabase/migrations/20261223_enquiry_assistant.sql` on staging, then production. Undo: `supabase/rollback/20261223_enquiry_assistant_rollback.sql`.
2. **Meta:** a Meta app in the agency's business portfolio, connected to the Facebook page, the Instagram professional account and the WhatsApp number.
   - A number used in the WhatsApp Business app stays usable on the phone only if it is connected through a Meta partner ("coexistence"). A new number can be added to the app directly.
   - Meta's documentation says Instagram Standard Access is enough for an account the business owns. Check in the app dashboard whether Messenger needs App Review.
   - Webhook address: `https://karwanehasnat.com/api/assistant/webhook`. Fields: WhatsApp `messages` and `smb_message_echoes`; Page `messages` and `message_echoes`; Instagram `messages`.
3. **Vercel environment variables (Production only, marked sensitive):**

   | Name | What it is |
   | --- | --- |
   | `ANTHROPIC_API_KEY` | Claude API key, with a monthly spend limit set in the Console |
   | `SUPABASE_SECRET_KEY` | Supabase secret key (server only) |
   | `META_VERIFY_TOKEN` | Any long random text, typed again in Meta's webhook form |
   | `META_APP_SECRET` | Meta app → Basic settings |
   | `INSTAGRAM_APP_SECRET` | Instagram login's own app secret, if used |
   | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | System user token and number id |
   | `MESSENGER_TOKEN` | Page access token |
   | `INSTAGRAM_TOKEN` | Instagram access token (long-lived tokens expire and must be renewed) |

4. **Privacy page:** say that an automated assistant answers chats and that messages are processed by Anthropic's Claude. Claude Opus 5.6 needs 30-day data retention.
5. Switch it on under Admin → Enquiries, and send a test message on each channel.

## Costs that grow with use

- Meta: from 1 October 2026 each WhatsApp number gets 1,000 free replies a month, then pays per reply. Check Meta's rate card for Pakistan.
- Claude: billed per reply. The model is set in `src/lib/assistant/brain.ts`.
