import { createFileRoute } from "@tanstack/react-router";
import { handleWebhook, verifyWebhook } from "@/lib/assistant/webhook.server";

/** Meta calls this address for new WhatsApp, Facebook and Instagram messages. Setup: docs/enquiry-assistant.md */
export const Route = createFileRoute("/api/assistant/webhook")({
  server: {
    handlers: {
      GET: ({ request }) => verifyWebhook(request),
      POST: ({ request }) => handleWebhook(request),
    },
  },
});
