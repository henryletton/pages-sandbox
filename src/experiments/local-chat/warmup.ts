import type { MLCEngine } from "@mlc-ai/web-llm";
import { SYSTEM_PROMPT } from "./context.ts";

// Exercise both prefill and decoding before declaring the model ready. Keep
// sampling settings aligned with real replies so their first-use work runs here.
export async function warmUpModel(engine: Pick<MLCEngine, "chat" | "resetChat">, thinkingModel: boolean) {
  try {
    await engine.chat.completions.create({
      messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: "Say hello." }],
      stream: false,
      max_tokens: 2,
      temperature: 0.7,
      ...(thinkingModel ? { extra_body: { enable_thinking: false } } : {}),
    });
  } finally {
    // The throwaway exchange must never become part of a user's conversation.
    await engine.resetChat();
  }
}
