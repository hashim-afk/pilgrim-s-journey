import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  ReplySchema,
  systemPrompt,
  turnNote,
  type AssistantReply,
  type Channel,
  type Lead,
} from "./prompt";
import type { ChatMessage } from "./flow";

export const ASSISTANT_MODEL = "claude-opus-5-6";
const HISTORY = 40;

/** The conversation as Claude reads it: the customer is the user, the assistant and staff are both "us". */
export function toTurns(messages: ChatMessage[]): Anthropic.Beta.BetaMessageParam[] {
  const recent = messages.slice(-HISTORY);
  const first = recent.findIndex((m) => m.role === "customer");
  return (first < 0 ? [] : recent.slice(first)).map((m) => ({
    role: m.role === "customer" ? ("user" as const) : ("assistant" as const),
    content: m.text || "[empty message]",
  }));
}

/** One reply from Claude. Throws when there is no usable answer; the caller then hands the chat to staff. */
export async function askClaude(
  client: Anthropic,
  input: { facts: string; channel: Channel; lead: Lead; messages: ChatMessage[] },
): Promise<AssistantReply> {
  const response = await client.beta.messages.parse(
    {
      model: ASSISTANT_MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [
        { type: "text", text: systemPrompt(input.facts), cache_control: { type: "ephemeral" } },
      ],
      messages: [
        ...toTurns(input.messages),
        { role: "system", content: turnNote(input.channel, input.lead) },
      ],
      output_config: { effort: "low", format: zodOutputFormat(ReplySchema) },
    },
    { timeout: 60_000, maxRetries: 1 },
  );
  if (response.stop_reason !== "end_turn" || !response.parsed_output) {
    throw new Error(`no usable reply: ${response.stop_reason}`);
  }
  return response.parsed_output;
}
