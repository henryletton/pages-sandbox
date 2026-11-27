import { DEFAULT_MODEL_ID, findModel } from "./models.ts";

export const STORAGE_KEY = "pages-lab:local-chat:v1";
export const MAX_CONVERSATIONS = 30;
export const MAX_MESSAGE_LENGTH = 12_000;

export type MessageStatus = "generating" | "complete" | "stopped" | "error";
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  modelId?: string;
  status: MessageStatus;
  omitted?: number;
  lengthLimited?: boolean;
}
export interface Conversation {
  id: string;
  title: string;
  modelId: string;
  updatedAt: number;
  messages: ChatMessage[];
}
export interface ChatState {
  version: 1;
  activeId: string;
  conversations: Conversation[];
}

export function newConversation(modelId = DEFAULT_MODEL_ID): Conversation {
  return {
    id: crypto.randomUUID(),
    title: "New conversation",
    modelId,
    updatedAt: Date.now(),
    messages: [],
  };
}

export function initialState(): ChatState {
  const conversation = newConversation();
  return { version: 1, activeId: conversation.id, conversations: [conversation] };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

// Treat localStorage as untrusted input; do not overwrite an unreadable save.
export function restoreState(value: unknown): ChatState | null {
  if (!record(value) || value.version !== 1 || !Array.isArray(value.conversations) ||
      value.conversations.length < 1 || value.conversations.length > MAX_CONVERSATIONS) return null;
  const conversations: Conversation[] = [];
  const ids = new Set<string>();
  for (const item of value.conversations) {
    if (!record(item) || !validString(item.id, 100) || !item.id || ids.has(item.id) ||
        !validString(item.title, 100) || !validString(item.modelId, 200) ||
        typeof item.updatedAt !== "number" || !Number.isFinite(item.updatedAt) ||
        !Array.isArray(item.messages)) return null;
    const messages: ChatMessage[] = [];
    const messageIds = new Set<string>();
    for (const message of item.messages) {
      if (!record(message) || !validString(message.id, 100) || !message.id || messageIds.has(message.id) ||
          !["user", "assistant"].includes(String(message.role)) ||
          !validString(message.content, 100_000) ||
          !["generating", "complete", "stopped", "error"].includes(String(message.status)) ||
          (message.modelId !== undefined && !validString(message.modelId, 200))) return null;
      messageIds.add(message.id);
      messages.push({
        id: message.id,
        role: message.role as ChatMessage["role"],
        content: message.content,
        modelId: message.modelId as string | undefined,
        status: message.status === "generating" ? "stopped" : message.status as MessageStatus,
        omitted: typeof message.omitted === "number" && Number.isSafeInteger(message.omitted) && message.omitted >= 0
          ? message.omitted : undefined,
        lengthLimited: message.lengthLimited === true,
      });
    }
    ids.add(item.id);
    conversations.push({
      id: item.id,
      title: item.title,
      modelId: findModel(item.modelId) ? item.modelId : DEFAULT_MODEL_ID,
      updatedAt: item.updatedAt,
      messages,
    });
  }
  return {
    version: 1,
    activeId: typeof value.activeId === "string" && ids.has(value.activeId) ? value.activeId : conversations[0].id,
    conversations,
  };
}

export function readSavedState(): { state: ChatState; warning: string; canSave: boolean } {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return { state: initialState(), warning: "", canSave: true };
    const state = restoreState(JSON.parse(saved));
    if (state) return { state, warning: "", canSave: true };
    throw new Error("Unreadable save");
  } catch {
    return {
      state: initialState(),
      warning: "Saved chats could not be read. This session is in memory; existing saved data has not been overwritten.",
      canSave: false,
    };
  }
}

export function conversationTitle(content: string) {
  const line = content.replace(/\s+/g, " ").trim();
  return line.length > 48 ? line.slice(0, 47) + "…" : line;
}

export function retryHistory(messages: ChatMessage[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") return messages.slice(0, i + 1);
  }
  return [];
}
