import type { ContextMessage } from "./context.ts";
import type { GenerationOptions, WorkerCommand, WorkerEvent } from "./protocol.ts";

type DoneEvent = Extract<WorkerEvent, { type: "done" }>;
type Pending = {
  resolve: (event: DoneEvent) => void;
  reject: (error: Error) => void;
  onEvent?: (event: WorkerEvent) => void;
};

export class ChatRuntimeError extends Error {
  recoverable: boolean;
  constructor(message: string, recoverable = false) {
    super(message);
    this.recoverable = recoverable;
  }
}

export class ChatRuntime {
  private worker = new Worker(new URL("./inference.worker.ts", import.meta.url), { type: "module" });
  private nextId = 0;
  private pending = new Map<number, Pending>();
  private disposed = false;

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<WorkerEvent>) => {
      const pending = this.pending.get(data.id);
      if (!pending) return;
      if (data.type === "done" || data.type === "error") {
        this.pending.delete(data.id);
        if (data.type === "error") pending.reject(new ChatRuntimeError(data.message, data.recoverable));
        else pending.resolve(data);
      } else pending.onEvent?.(data);
    };
    this.worker.onerror = (event) => {
      event.preventDefault();
      this.dispose("The inference worker stopped. Reload the model and try again.");
    };
    this.worker.onmessageerror = () => this.dispose("The model's reply could not be read. Reload the model and try again.");
  }

  private request(command: WorkerCommand, onEvent?: Pending["onEvent"]) {
    return new Promise<DoneEvent>((resolve, reject) => {
      if (this.disposed) { reject(new ChatRuntimeError("Reload the model to continue chatting.")); return; }
      this.pending.set(command.id, { resolve, reject, onEvent });
      this.worker.postMessage(command);
    });
  }

  load(modelId: string, onEvent: Pending["onEvent"]) {
    return this.request({ id: ++this.nextId, type: "load", modelId }, onEvent);
  }
  generate(history: ContextMessage[], onEvent: Pending["onEvent"], options?: GenerationOptions) {
    return this.request({ id: ++this.nextId, type: "generate", history, options }, onEvent);
  }
  stop() { this.worker.postMessage({ id: 0, type: "stop" } satisfies WorkerCommand); }
  unload() { return this.request({ id: ++this.nextId, type: "unload" }); }
  dispose(message = "The model was unloaded.", cancelled = false) {
    this.disposed = true;
    this.worker.terminate();
    for (const pending of this.pending.values()) pending.reject(cancelled ? new DOMException(message, "AbortError") : new Error(message));
    this.pending.clear();
  }
}
