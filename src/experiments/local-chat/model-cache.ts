import type { LocalModel } from "./models.ts";

export const CACHE_NAMES = { model: "webllm/model", config: "webllm/config", wasm: "webllm/wasm" } as const;
export type CacheStatus = "missing" | "partial" | "downloaded";
interface Shard { dataPath: string; nbytes: number }
interface ModelConfig { tokenizer_files: string[] }
export interface DownloadProgress { completed: number; total: number; file: string }

function fileUrl(model: LocalModel, path: string) {
  const url = new URL(path, model.baseUrl).href;
  if (!url.startsWith(model.baseUrl)) throw new Error("Unexpected path in the model manifest.");
  return url;
}
function parseManifest(value: unknown): Shard[] {
  const records = (value as { records?: unknown })?.records;
  if (!Array.isArray(records) || !records.length || records.some((r) =>
    typeof r.dataPath !== "string" || !Number.isSafeInteger(r.nbytes) || r.nbytes <= 0)) {
    throw new Error("The model download manifest is invalid.");
  }
  return records;
}
function tokenizerPath(config: ModelConfig) {
  const path = ["tokenizer.json", "tokenizer.model"].find((name) => config.tokenizer_files?.includes(name));
  if (!path) throw new Error("This model's tokenizer is not supported.");
  return path;
}

export async function withModelCacheLock<T>(action: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return action();
  return navigator.locks.request("pages-lab:local-chat:model-cache", { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error("Another tab is managing model files. Wait for it to finish and try again.");
    return action();
  });
}

// Cache inspection never makes a network request, including after eviction.
export async function getCacheStatus(model: LocalModel): Promise<CacheStatus> {
  const modelCache = await caches.open(CACHE_NAMES.model);
  const configCache = await caches.open(CACHE_NAMES.config);
  const wasmCache = await caches.open(CACHE_NAMES.wasm);
  const manifest = await modelCache.match(fileUrl(model, "tensor-cache.json"));
  const config = await configCache.match(fileUrl(model, "mlc-chat-config.json"));
  const wasm = await wasmCache.match(model.libraryUrl);
  if (manifest && config && wasm) {
    try {
      const shards = parseManifest(await manifest.json());
      const tokenizer = tokenizerPath(await config.json());
      const keys = new Set((await modelCache.keys()).map((key) => key.url));
      if ([tokenizer, ...shards.map((s) => s.dataPath)].every((path) => keys.has(fileUrl(model, path)))) {
        return "downloaded";
      }
    } catch { /* Invalid metadata is a partial download, never ready to load. */ }
  }
  const keys = await modelCache.keys();
  return manifest || config || wasm || keys.some((key) => key.url.startsWith(model.baseUrl)) ? "partial" : "missing";
}

export async function downloadModel(
  model: LocalModel,
  signal: AbortSignal,
  onProgress: (progress: DownloadProgress) => void,
) {
  let completed = 0;
  let total = model.approximateBytes;
  let lastReport = 0;
  const report = (file: string, force = false) => {
    if (force || performance.now() - lastReport > 100) {
      lastReport = performance.now();
      onProgress({ completed, total: Math.max(total, completed), file });
    }
  };
  const saveFile = async (scope: string, url: string, expectedBytes?: number, label = "Reading model information") => {
    signal.throwIfAborted();
    const cache = await caches.open(scope);
    const cached = await cache.match(url);
    const file = new URL(url).pathname.split("/").at(-1) || "model file";
    if (cached) {
      completed += expectedBytes ?? Number(cached.headers.get("content-length") || 0);
      report(label, true);
      return;
    }
    const response = await fetch(url, { signal, credentials: "omit" });
    if (!response.ok || !response.body) throw new Error(`Could not download ${file} (HTTP ${response.status}).`);
    let received = 0;
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        signal.throwIfAborted();
        received += chunk.byteLength;
        completed += chunk.byteLength;
        report(label);
        controller.enqueue(chunk);
      },
      flush() {
        signal.throwIfAborted();
        if (expectedBytes !== undefined && received !== expectedBytes) {
          throw new Error(`The download of ${file} was incomplete. Try downloading again.`);
        }
      },
    }), { signal });
    // Cache.put commits only a complete response. Aborted shards are not marked
    // as downloaded; completed shards can be reused by the next explicit action.
    try {
      await cache.put(url, new Response(body, { headers: response.headers }));
    } catch (error) {
      // Chromium wraps an aborted streamed Cache.put as a network TypeError.
      // Preserve the user's cancellation instead of displaying a false failure.
      signal.throwIfAborted();
      throw error;
    }
    report(label, true);
  };
  const manifestUrl = fileUrl(model, "tensor-cache.json");
  const configUrl = fileUrl(model, "mlc-chat-config.json");
  await saveFile(CACHE_NAMES.model, manifestUrl);
  await saveFile(CACHE_NAMES.config, configUrl);
  const manifest = await (await caches.open(CACHE_NAMES.model)).match(manifestUrl);
  const configResponse = await (await caches.open(CACHE_NAMES.config)).match(configUrl);
  const shards = parseManifest(await manifest!.json());
  const config: ModelConfig = await configResponse!.json();
  const metadataBytes = completed;
  total = Math.max(total, shards.reduce((sum, shard) => sum + shard.nbytes, 0) + metadataBytes);
  await saveFile(CACHE_NAMES.wasm, model.libraryUrl, undefined, "Downloading model runtime");
  await saveFile(CACHE_NAMES.model, fileUrl(model, tokenizerPath(config)), undefined, "Downloading language data");
  for (const [index, shard] of shards.entries()) {
    await saveFile(CACHE_NAMES.model, fileUrl(model, shard.dataPath), shard.nbytes, `Model weights · file ${index + 1} of ${shards.length}`);
  }
  signal.throwIfAborted();
  if (await getCacheStatus(model) !== "downloaded") throw new Error("The browser did not retain all model files. Check available storage and try again.");
  onProgress({ completed, total: completed, file: "Download complete" });
}

export async function deleteModelDownload(model: LocalModel) {
  // Enumerate only this model's URLs. Never clear a whole origin or cache, and
  // never fetch a missing manifest just to delete a partial download.
  for (const scope of [CACHE_NAMES.model, CACHE_NAMES.config]) {
    const cache = await caches.open(scope);
    const keys = await cache.keys();
    for (const key of keys) if (key.url.startsWith(model.baseUrl)) await cache.delete(key);
  }
  await (await caches.open(CACHE_NAMES.wasm)).delete(model.libraryUrl);
}

// The inference worker gets a read-only view of the runtime caches. Even if
// storage disappears between inspection and loading, a cache miss cannot cause
// an implicit network download via Cache.add or fetch.
export function readOnlyCache(cache: Cache): Cache {
  return new Proxy(cache, {
    get(target, property) {
      if (["add", "addAll", "put", "delete"].includes(String(property))) {
        return () => Promise.reject(new Error("Model files are missing. Use Download in the model manager to restore them."));
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
