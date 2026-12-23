import { createFileRoute } from "@tanstack/react-router";
import { handleWebhook, verifyWebhook } from "@/lib/assistant/webhook.server";

/** Meta (Facebook, Instagram) and YCloud (WhatsApp) call this address for new messages. Setup: docs/enquiry-assistant.md */
export const Route = createFileRoute("/api/assistant/webhook")({
  server: {
    handlers: {
      GET: ({ request }) => verifyWebhook(request),
      POST: ({ request }) => handleWebhook(request),
    },
  },
});
