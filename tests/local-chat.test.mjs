import test from "node:test";
import assert from "node:assert/strict";
import { MODELS, DEFAULT_MODEL_ID, modelLimits } from "../src/experiments/local-chat/models.ts";
import { availableModels, isMobileDevice, modelBlockReason, preferredModel } from "../src/experiments/local-chat/compatibility.ts";
import { initialState, restoreState, retryHistory, STORAGE_KEY, readSavedState } from "../src/experiments/local-chat/state.ts";
import { selectContext, stripEmptyThinkingPrefix, SYSTEM_PROMPT } from "../src/experiments/local-chat/context.ts";
import { CACHE_NAMES, getCacheStatus, downloadModel, deleteModelDownload, readOnlyCache } from "../src/experiments/local-chat/model-cache.ts";
import { warmUpModel } from "../src/experiments/local-chat/warmup.ts";

const desktop = { checking: false, supported: true, f16: true, mobile: false, message: "WebGPU available" };

test("phones and desktop-UA iPads receive only small models; saved large choices fall back", () => {
  assert.equal(isMobileDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", 5), true);
  assert.equal(isMobileDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 5), true);
  assert.equal(isMobileDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 0), false);
  assert.equal(isMobileDevice("Mozilla/5.0 (Linux; Android 16)", 5), true);
  const phone = { ...desktop, mobile: true };
  assert.deepEqual(availableModels(phone).map((model) => model.id), MODELS.slice(0, 2).map((model) => model.id));
  const llama = MODELS.find((model) => model.id.startsWith("Llama"));
  assert.match(modelBlockReason(llama, phone), /phone\/tablet/);
  assert.equal(preferredModel(llama.id, phone).id, DEFAULT_MODEL_ID);
  assert.equal(preferredModel(llama.id, desktop).id, llama.id);
});

test("missing float16 falls back to small float32; unsupported browsers offer nothing", () => {
  const device = { ...desktop, mobile: true, f16: false };
  assert.deepEqual(availableModels(device).map((model) => model.id), [MODELS[1].id]);
  assert.equal(preferredModel(DEFAULT_MODEL_ID, device).id, MODELS[1].id);
  assert.deepEqual(availableModels({ ...desktop, checking: true }), []);
  assert.deepEqual(availableModels({ ...desktop, supported: false, message: "No WebGPU" }), []);
});

test("reported RAM conservatively filters models without treating missing RAM as zero", () => {
  assert.equal(availableModels(desktop).length, MODELS.length);
  assert.deepEqual(availableModels({ ...desktop, memoryGB: 2 }).map((model) => model.id), [MODELS[0].id]);
  assert.deepEqual(availableModels({ ...desktop, memoryGB: 0.25 }), []);
  assert.equal(preferredModel(DEFAULT_MODEL_ID, { ...desktop, memoryGB: 0.25 }), undefined);
  assert.equal(availableModels({ ...desktop, memoryGB: NaN }).length, MODELS.length);
});

test("small models budget both history and replies for their reduced context", async () => {
  const limits = modelLimits(MODELS[0]);
  assert.deepEqual(limits, { contextTokens: 1024, replyTokens: 256 });
  const count = async (text) => text === SYSTEM_PROMPT ? 20 : 150;
  const history = [{ role: "user", content: "old" }, { role: "assistant", content: "old reply" }, { role: "user", content: "latest" }];
  const context = await selectContext(history, count, limits.contextTokens, limits.replyTokens);
  assert.deepEqual(context.messages.slice(1), history.slice(-1));
  assert.equal(context.omitted, 2);
  const large = MODELS.find((model) => model.id.startsWith("Llama"));
  assert.deepEqual(modelLimits(large), { contextTokens: 4096, replyTokens: 512 });
});

test("warm-up waits for generation and resets its throwaway conversation for both model types", async () => {
  for (const thinking of [false, true]) {
    const calls = [];
    let finish;
    const generated = new Promise((resolve) => { finish = resolve; });
    const engine = {
      chat: { completions: { create: async (request) => { calls.push(request); await generated; } } },
      resetChat: async () => { calls.push("reset"); },
    };
    let ready = false;
    const warming = warmUpModel(engine, thinking).then(() => { ready = true; });
    await Promise.resolve();
    assert.equal(ready, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].max_tokens, 2);
    assert.equal(calls[0].temperature, 0.7);
    assert.equal(calls[0].messages[0].content, SYSTEM_PROMPT);
    assert.deepEqual(calls[0].extra_body, thinking ? { enable_thinking: false } : undefined);
    finish();
    await warming;
    assert.equal(ready, true);
    assert.equal(calls.at(-1), "reset");
  }
});

test("failed warm-up resets the conversation and propagates the error instead of reporting ready", async () => {
  const failure = new Error("GPU unavailable");
  let reset = false;
  await assert.rejects(warmUpModel({
    chat: { completions: { create: async () => { throw failure; } } },
    resetChat: async () => { reset = true; },
  }, false), (error) => error === failure);
  assert.equal(reset, true);
});

function mockGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => { if (original) Object.defineProperty(globalThis, name, original); else delete globalThis[name]; });
}

test("saved chats recover interrupted replies and unavailable model preferences", () => {
  const state = initialState();
  state.conversations[0].modelId = "retired-model";
  state.conversations[0].messages.push({ id: "reply", role: "assistant", content: "Half a thought", status: "generating", modelId: "retired-model" });
  const restored = restoreState(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.conversations[0].modelId, DEFAULT_MODEL_ID);
  assert.equal(restored.conversations[0].messages[0].modelId, "retired-model");
  assert.equal(restored.conversations[0].messages[0].status, "stopped");
  assert.equal(state.conversations[0].messages[0].status, "generating");
});

test("invalid saves are rejected without overwriting browser data", (t) => {
  let writes = 0;
  mockGlobal(t, "localStorage", { getItem: (key) => { assert.equal(key, STORAGE_KEY); return "{invalid"; }, setItem: () => writes++ });
  const result = readSavedState();
  assert.equal(result.canSave, false);
  assert.equal(result.state.conversations.length, 1);
  assert.equal(writes, 0);
  const duplicate = initialState();
  duplicate.conversations.push(duplicate.conversations[0]);
  assert.equal(restoreState(duplicate), null);
  assert.equal(restoreState({ version: 2, conversations: [] }), null);
});

test("long saved transcripts remain restorable after they exceed the model context", () => {
  const state = initialState();
  state.conversations[0].messages = Array.from({ length: 2002 }, (_, index) => ({
    id: `message-${index}`, role: index % 2 ? "assistant" : "user", content: "A short message", status: "complete",
  }));
  assert.equal(restoreState(JSON.parse(JSON.stringify(state))).conversations[0].messages.length, 2002);
});

test("retry replaces only the latest assistant reply, preserving earlier turns and model labels", () => {
  const messages = [
    { id: "1", role: "user", content: "Hello" },
    { id: "2", role: "assistant", content: "Hi", modelId: MODELS[0].id },
    { id: "3", role: "user", content: "Tell me more" },
    { id: "4", role: "assistant", content: "An incomplete answer", modelId: MODELS[1].id },
  ];
  assert.deepEqual(retryHistory(messages), messages.slice(0, 3));
  assert.equal(messages.length, 4);
});

test("context uses the fixed prompt and retains recent whole turns within the reply budget", async () => {
  const history = [
    { role: "user", content: "old" }, { role: "assistant", content: "old reply" },
    { role: "user", content: "recent" }, { role: "assistant", content: "recent reply" },
    { role: "user", content: "latest" },
  ];
  const count = async (text) => text === SYSTEM_PROMPT ? 20 : 50;
  const context = await selectContext(history, count, 650, 100);
  assert.deepEqual(context.messages, [{ role: "system", content: SYSTEM_PROMPT }, ...history.slice(2)]);
  assert.equal(context.omitted, 2);
  assert.equal(history.length, 5);
  await assert.rejects(selectContext([{ role: "user", content: "too long" }], async () => 5000), /too long/);
});

test("context excludes failed empty replies and their unmatched older user turns", async () => {
  const context = await selectContext([
    { role: "user", content: "failed request" }, { role: "assistant", content: "" },
    { role: "user", content: "new request" },
  ], async () => 10);
  assert.deepEqual(context.messages.slice(1), [{ role: "user", content: "new request" }]);
  assert.equal(context.omitted, 2);
});

test("Qwen's forced empty thinking prefix is hidden while preserving ordinary reply text", () => {
  assert.equal(stripEmptyThinkingPrefix("<think>\n\n</think>\n\nHello"), "Hello");
  assert.equal(stripEmptyThinkingPrefix("<think>\n"), "");
  assert.equal(stripEmptyThinkingPrefix("Here is a <think> tag"), "Here is a <think> tag");
});

class MemoryCache {
  entries = new Map();
  async match(input) { return this.entries.get(typeof input === "string" ? input : input.url)?.clone(); }
  async put(input, response) {
    const bytes = await response.arrayBuffer();
    this.entries.set(typeof input === "string" ? input : input.url, new Response(bytes, { headers: response.headers }));
  }
  async keys() { return [...this.entries.keys()].map((url) => new Request(url)); }
  async delete(input) { return this.entries.delete(typeof input === "string" ? input : input.url); }
  async add() { throw new Error("Unexpected implicit download"); }
}

function mockCaches(t) {
  const caches = new Map();
  mockGlobal(t, "caches", { open: async (name) => {
    if (!caches.has(name)) caches.set(name, new MemoryCache());
    return caches.get(name);
  } });
  return caches;
}

test("explicit downloads populate every required runtime cache; inspection and deletion stay offline and scoped", async (t) => {
  const caches = mockCaches(t);
  const model = MODELS[0];
  const manifest = { records: [{ dataPath: "params_shard_0.bin", nbytes: 3 }, { dataPath: "params_shard_1.bin", nbytes: 2 }] };
  let requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (url.endsWith("tensor-cache.json")) return Response.json(manifest);
    if (url.endsWith("mlc-chat-config.json")) return Response.json({ tokenizer_files: ["tokenizer.json"] });
    if (url.endsWith("params_shard_0.bin")) return new Response(new Uint8Array(3));
    if (url.endsWith("params_shard_1.bin")) return new Response(new Uint8Array(2));
    return new Response("fixture");
  });
  assert.equal(await getCacheStatus(model), "missing");
  assert.equal(requests.length, 0);
  await downloadModel(model, new AbortController().signal, () => {});
  assert.equal(await getCacheStatus(model), "downloaded");
  assert.equal(requests.length, 6);
  requests = [];
  await caches.get(CACHE_NAMES.model).delete(model.baseUrl + "params_shard_1.bin");
  assert.equal(await getCacheStatus(model), "partial");
  await downloadModel(model, new AbortController().signal, () => {});
  assert.deepEqual(requests, [model.baseUrl + "params_shard_1.bin"]);
  const unrelatedUrl = MODELS[1].baseUrl + "other.bin";
  await caches.get(CACHE_NAMES.model).put(unrelatedUrl, new Response("keep"));
  requests = [];
  await deleteModelDownload(model);
  assert.equal(await getCacheStatus(model), "missing");
  assert(await caches.get(CACHE_NAMES.model).match(unrelatedUrl));
  assert.equal(requests.length, 0);
});

test("cancellation and truncated shards cannot become complete downloads", async (t) => {
  mockCaches(t);
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("tensor-cache.json")) return Response.json({ records: [{ dataPath: "shard.bin", nbytes: 3 }] });
    if (url.endsWith("mlc-chat-config.json")) return Response.json({ tokenizer_files: ["tokenizer.json"] });
    return new Response(new Uint8Array(2));
  });
  await assert.rejects(downloadModel(MODELS[0], controller.signal, () => {}), /incomplete/);
  assert.equal(await getCacheStatus(MODELS[0]), "partial");
  controller.abort();
  await assert.rejects(downloadModel(MODELS[0], controller.signal, () => {}), { name: "AbortError" });
  assert.equal(await getCacheStatus(MODELS[0]), "partial");
});

test("inference cache allows reads but blocks implicit downloads and modifications", async () => {
  const cache = new MemoryCache();
  await cache.put("https://example.com/file", new Response("cached"));
  const readonly = readOnlyCache(cache);
  assert.equal(await (await readonly.match("https://example.com/file")).text(), "cached");
  for (const method of ["add", "addAll", "put", "delete"]) await assert.rejects(readonly[method]("https://example.com/file"), /Use Download/);
  assert.equal((await readonly.keys()).length, 1);
});

test("a browser's wrapped Cache.put error still reports an explicit cancellation", async (t) => {
  const caches = mockCaches(t);
  await getCacheStatus(MODELS[0]);
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async () => Response.json({ records: [] }));
  t.mock.method(caches.get(CACHE_NAMES.model), "put", async () => {
    controller.abort();
    throw new TypeError("Cache.put() encountered a network error");
  });
  await assert.rejects(downloadModel(MODELS[0], controller.signal, () => {}), { name: "AbortError" });
});
