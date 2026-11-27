import { CONTEXT_TOKENS, REPLY_TOKENS } from "./models.ts";

export const SYSTEM_PROMPT =
  "You are a friendly conversational assistant. " +
  "Answer the user's message directly and naturally. " +
  "Keep replies concise unless more detail is requested. Be honest when you are unsure.";

export interface ContextMessage {
  role: "user" | "assistant";
  content: string;
}

export class ContextError extends Error {}

// WebLLM includes this forced empty prefix in its streamed output when thinking
// is disabled for Qwen. It is model formatting, not conversational reply text.
export function stripEmptyThinkingPrefix(text: string) {
  const prefix = "<think>\n\n</think>\n\n";
  return prefix.startsWith(text) ? "" : text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

// Budget using the loaded model's actual tokenizer. Leave headroom for its chat
// template and a reply, and remove whole older turns rather than orphan replies.
export async function selectContext(
  history: ContextMessage[],
  countTokens: (text: string) => Promise<number>,
  contextTokens = CONTEXT_TOKENS,
  replyTokens = REPLY_TOKENS,
) {
  const latest = history.at(-1);
  if (!latest || latest.role !== "user" || !latest.content.trim()) {
    throw new ContextError("A conversation must end with a user message.");
  }
  const budget = contextTokens - replyTokens - 256 - await countTokens(SYSTEM_PROMPT);
  let used = await countTokens(latest.content) + 32;
  if (used > budget) {
    throw new ContextError("This message is too long for the model's context. Please shorten it and try again.");
  }
  const turns: ContextMessage[][] = [];
  for (let i = 0; i < history.length - 1; i++) {
    const user = history[i];
    const assistant = history[i + 1];
    if (user.role === "user" && assistant?.role === "assistant" && assistant.content.trim()) {
      turns.push([user, assistant]);
      i++;
    }
  }
  let selected: ContextMessage[] = [latest];
  for (let i = turns.length - 1; i >= 0; i--) {
    const cost = (await Promise.all(turns[i].map(async (m) => await countTokens(m.content) + 32)))
      .reduce((sum, n) => sum + n, 0);
    if (used + cost > budget) break;
    used += cost;
    selected = [...turns[i], ...selected];
  }
  return {
    messages: [{ role: "system" as const, content: SYSTEM_PROMPT }, ...selected],
    omitted: history.length - selected.length,
  };
}
