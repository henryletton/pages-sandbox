/// <reference lib="webworker" />
import { MLCEngine } from "@mlc-ai/web-llm";
import { ContextError, selectContext, stripEmptyThinkingPrefix } from "./context.ts";
import { getCacheStatus, readOnlyCache } from "./model-cache.ts";
import { CONTEXT_TOKENS, REPLY_TOKENS, findModel, modelLimits } from "./models.ts";
import type { WorkerCommand, WorkerEvent } from "./protocol.ts";
import { warmUpModel } from "./warmup.ts";

const host = self as unknown as DedicatedWorkerGlobalScope;
const openCache = host.caches.open.bind(host.caches);
host.caches.open = async (name) => readOnlyCache(await openCache(name));
host.fetch = async () => {
  throw new Error("Model files are missing. Use Download in the model manager to restore them.");
};

let engine: MLCEngine | null = null;
let busy = false;
let stopped = false;
let thinkingModel = false;
let limits = { contextTokens: CONTEXT_TOKENS, replyTokens: REPLY_TOKENS };
function post(event: WorkerEvent) { host.postMessage(event); }

host.onmessage = async ({ data }: MessageEvent<WorkerCommand>) => {
  if (data.type === "stop") {
    stopped = true;
    engine?.interruptGenerate();
    return;
  }
  if (busy) {
    post({ id: data.id, type: "error", message: "The model is still busy. Wait for it to finish." });
    return;
  }
  busy = true;
  stopped = false;
  try {
    if (data.type === "load") {
      const model = findModel(data.modelId);
      if (!model) throw new Error("Unknown model.");
      if (await getCacheStatus(model) !== "downloaded") throw new Error("This download is incomplete. Open Models and download its missing files first.");
      await engine?.unload();
      limits = modelLimits(model);
      engine = new MLCEngine({
        logLevel: "ERROR",
        appConfig: {
          cacheBackend: "cache",
          model_list: [{
            model_id: model.id,
            model: model.baseUrl,
            model_lib: model.libraryUrl,
            overrides: {
              context_window_size: limits.contextTokens,
              ...(model.recurrent ? { max_history_size: 1, conv_config: { stop_token_ids: [248046, 248044] } } : {}),
            },
          }],
        },
        initProgressCallback: (report) => post({ id: data.id, type: "progress", progress: report.progress, text: report.text }),
      });
      await engine.reload(model.id);
      thinkingModel = !!model.recurrent;
      post({ id: data.id, type: "warming" });
      // Let the page display the warm-up stage before submitting GPU work.
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
      await warmUpModel(engine, thinkingModel);
    } else if (data.type === "unload") {
      await engine?.unload();
      engine = null;
    } else {
      const activeEngine = engine;
      if (!activeEngine) throw new Error("Load a model before sending a message.");
      const maxTokens = Math.min(data.options?.maxTokens ?? limits.replyTokens, limits.replyTokens);
      const context = await selectContext(data.history, async (text) => (await activeEngine.tokenize(text)).length, limits.contextTokens, maxTokens);
      post({ id: data.id, type: "context", omitted: context.omitted });
      let content = "";
      let finishReason: string | null = null;
      let lastPost = 0;
      if (!stopped) {
        const chunks = await activeEngine.chat.completions.create({
          messages: context.messages,
          stream: true,
          max_tokens: maxTokens,
          ...(data.options?.grammar ? { response_format: { type: "grammar" as const, grammar: data.options.grammar } } : {}),
          temperature: 0.7,
          ...(thinkingModel ? { extra_body: { enable_thinking: false } } : {}),
        });
        for await (const chunk of chunks) {
          const choice = chunk.choices[0];
          content += choice?.delta.content || "";
          finishReason = choice?.finish_reason || finishReason;
          if (performance.now() - lastPost > 50) {
            post({ id: data.id, type: "chunk", content: thinkingModel ? stripEmptyThinkingPrefix(content) : content });
            lastPost = performance.now();
          }
          if (stopped) activeEngine.interruptGenerate();
        }
      }
      const visibleContent = thinkingModel ? stripEmptyThinkingPrefix(content) : content;
      post({ id: data.id, type: "chunk", content: visibleContent });
      if (!visibleContent.trim() && !stopped) throw new Error("The model returned an empty reply. Try Retry reply or choose another model.");
      post({ id: data.id, type: "done", stopped, lengthLimited: finishReason === "length" });
      return;
    }
    post({ id: data.id, type: "done" });
  } catch (error) {
    post({ id: data.id, type: "error", message: error instanceof Error ? error.message : "The model could not complete this operation.", recoverable: error instanceof ContextError });
  } finally {
    busy = false;
  }
};
