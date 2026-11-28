import type { ContextMessage } from "./context.ts";

export interface GenerationOptions { grammar?: string; maxTokens?: number }

export type WorkerCommand =
  | { id: number; type: "load"; modelId: string }
  | { id: number; type: "generate"; history: ContextMessage[]; options?: GenerationOptions }
  | { id: number; type: "unload" }
  | { id: number; type: "stop" };
export type WorkerEvent =
  | { id: number; type: "warming" }
  | { id: number; type: "progress"; progress: number; text: string }
  | { id: number; type: "chunk"; content: string }
  | { id: number; type: "context"; omitted: number }
  | { id: number; type: "done"; stopped?: boolean; lengthLimited?: boolean }
  | { id: number; type: "error"; message: string; recoverable?: boolean };
