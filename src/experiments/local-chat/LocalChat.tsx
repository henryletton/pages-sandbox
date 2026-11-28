import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { MODELS, findModel, formatBytes } from "./models.ts";
import type { LocalModel } from "./models.ts";
import {
  deleteModelDownload, downloadModel, getCacheStatus, withModelCacheLock,
} from "./model-cache.ts";
import type { CacheStatus, DownloadProgress } from "./model-cache.ts";
import {
  MAX_CONVERSATIONS, MAX_MESSAGE_LENGTH, STORAGE_KEY, conversationTitle,
  newConversation, readSavedState, retryHistory,
} from "./state.ts";
import type { ChatMessage, ChatState, Conversation } from "./state.ts";
import { ChatRuntime, ChatRuntimeError } from "./runtime.ts";
import { availableModels, isMobileDevice, modelBlockReason, preferredModel } from "./compatibility.ts";
import type { DeviceCapability } from "./compatibility.ts";
import "./local-chat.css";

type Operation = { kind: "download" | "load" | "delete" | "unload" | "reply"; modelId: string };

function friendlyError(error: unknown) {
  if (error instanceof DOMException && error.name === "QuotaExceededError") {
    return "The browser has run out of storage. Delete an unused model or free some device space, then try again.";
  }
  return error instanceof Error ? error.message.slice(0, 600) : "Something went wrong. Please try again.";
}

export default function LocalChat() {
  const [boot] = useState(readSavedState);
  const [state, setState] = useState(boot.state);
  const stateRef = useRef(state);
  const dirty = useRef(false);
  const canSave = useRef(boot.canSave);
  const [storageWarning, setStorageWarning] = useState(boot.warning);
  const [replaceSave, setReplaceSave] = useState(false);
  const [modelStatus, setModelStatus] = useState<Record<string, CacheStatus>>({});
  const [cacheError, setCacheError] = useState("");
  const [storageUsage, setStorageUsage] = useState("");
  const [modelsOpen, setModelsOpen] = useState(true);
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [capability, setCapability] = useState<DeviceCapability>({ checking: true, supported: false, f16: false, mobile: false, message: "Checking this browser…" });
  const [operation, setOperation] = useState<Operation | null>(null);
  const operationRef = useRef<Operation | null>(null);
  const runtime = useRef<ChatRuntime | null>(null);
  const downloadAbort = useRef<AbortController | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [warmingUp, setWarmingUp] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [draft, setDraft] = useState("");
  const [stopping, setStopping] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteChatId, setDeleteChatId] = useState<string | null>(null);
  const [deleteModelId, setDeleteModelId] = useState<string | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const followMessages = useRef(true);
  const mounted = useRef(true);

  const conversation = state.conversations.find((chat) => chat.id === state.activeId)!;
  const eligibleModels = availableModels(capability);
  const selectedModel = preferredModel(conversation.modelId, capability) ?? findModel(conversation.modelId)!;
  const selectedBlockReason = modelBlockReason(selectedModel, capability);
  // Keep cached files manageable even if a model is no longer offered here.
  const visibleModels = MODELS.filter((model) => showUnavailable || !modelBlockReason(model, capability)
    || modelStatus[model.id] === "downloaded" || modelStatus[model.id] === "partial");
  const busy = operation !== null;
  const generating = operation?.kind === "reply";
  const ready = loadedId === selectedModel.id && !selectedBlockReason;
  const latest = conversation.messages.at(-1);

  function commit(update: (current: ChatState) => ChatState) {
    const next = update(stateRef.current);
    stateRef.current = next;
    dirty.current = true;
    setState(next);
  }
  function updateConversation(id: string, update: (chat: Conversation) => Conversation) {
    commit((current) => ({ ...current, conversations: current.conversations.map((chat) => chat.id === id ? update(chat) : chat) }));
  }
  function setBusy(next: Operation | null) {
    operationRef.current = next;
    setOperation(next);
  }
  function persist() {
    if (!canSave.current || !dirty.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateRef.current));
      dirty.current = false;
      if (mounted.current) setStorageWarning("");
    } catch {
      dirty.current = false;
      if (mounted.current) setStorageWarning("Your latest changes could not be saved. This session is still available here. Free browser storage and try saving again.");
    }
  }
  const persistRef = useRef(persist);
  persistRef.current = persist;

  async function refreshCache() {
    try {
      const entries = await Promise.all(MODELS.map(async (model) => [model.id, await getCacheStatus(model)] as const));
      if (!mounted.current) return;
      setModelStatus(Object.fromEntries(entries));
      setCacheError("");
      const estimate = await navigator.storage?.estimate();
      if (mounted.current && estimate?.usage !== undefined && estimate.quota !== undefined) {
        setStorageUsage(`About ${formatBytes(estimate.usage)} of ${formatBytes(estimate.quota)} used by this site.`);
      }
    } catch {
      if (mounted.current) setCacheError("Model storage could not be inspected. Check that this browser allows site storage, then refresh the model list.");
    }
  }

  useEffect(() => {
    mounted.current = true;
    void (async () => {
      try {
        if (!window.isSecureContext || !navigator.gpu || !window.caches) {
          throw new Error("Local chat needs WebGPU and site storage, on HTTPS or localhost. Update your browser and operating system; on desktop, check graphics acceleration.");
        }
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error("This browser could not access a WebGPU adapter. Update your browser or check graphics acceleration.");
        const reportedMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
        if (mounted.current) setCapability({
          checking: false, supported: true, f16: adapter.features.has("shader-f16"),
          mobile: isMobileDevice(navigator.userAgent, navigator.maxTouchPoints),
          memoryGB: reportedMemory, message: "WebGPU available",
        });
      } catch (cause) {
        if (mounted.current) setCapability({ checking: false, supported: false, f16: false, mobile: false, message: friendlyError(cause) });
      }
    })();
    void refreshCache();
    const interval = window.setInterval(() => persistRef.current(), 1000);
    const save = () => persistRef.current();
    const focus = () => { if (!operationRef.current) void refreshCache(); };
    window.addEventListener("pagehide", save);
    window.addEventListener("focus", focus);
    return () => {
      persistRef.current();
      mounted.current = false;
      window.clearInterval(interval);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("focus", focus);
      downloadAbort.current?.abort();
      runtime.current?.dispose();
      runtime.current = null;
    };
  }, []);

  useEffect(() => {
    if (followMessages.current && transcript.current) {
      transcript.current.scrollTop = transcript.current.scrollHeight;
    }
  }, [conversation.messages, state.activeId]);

  function chooseModel(modelId: string) {
    const model = findModel(modelId);
    if (!model || modelBlockReason(model, capability)) return;
    updateConversation(conversation.id, (chat) => ({ ...chat, modelId, updatedAt: Date.now() }));
    setError("");
  }

  async function manageModel(model: LocalModel, kind: Exclude<Operation["kind"], "reply">) {
    if (operationRef.current) return;
    if ((kind === "download" || kind === "load") && modelBlockReason(model, capability)) {
      setError(modelBlockReason(model, capability));
      return;
    }
    setBusy({ modelId: model.id, kind });
    setError("");
    setAnnouncement(`${kind === "download" ? "Downloading" : kind === "load" ? "Loading" : kind === "delete" ? "Deleting" : "Unloading"} ${model.name}…`);
    setProgress(null);
    setLoadProgress(0);
    setWarmingUp(false);
    setDeleteModelId(null);
    try {
      await withModelCacheLock(async () => {
        if (kind === "download") {
          const controller = new AbortController();
          downloadAbort.current = controller;
          await downloadModel(model, controller.signal, setProgress);
          setAnnouncement(`${model.name} is downloaded. Choose Load model when you're ready.`);
        } else if (kind === "delete" || kind === "unload") {
          if (loadedId === model.id) {
            await runtime.current?.unload();
            runtime.current?.dispose();
            runtime.current = null;
            setLoadedId(null);
          }
          if (kind === "delete") await deleteModelDownload(model);
          setAnnouncement(kind === "delete" ? `${model.name} download deleted. Your chats are still saved.` : `${model.name} unloaded. Its download is still saved.`);
        } else {
          if (await getCacheStatus(model) !== "downloaded") throw new Error("This model needs an explicit download first. Open Models to download or restore its files.");
          if (modelBlockReason(model, capability)) throw new Error(modelBlockReason(model, capability));
          await runtime.current?.unload();
          runtime.current?.dispose();
          setLoadedId(null);
          const nextRuntime = new ChatRuntime();
          runtime.current = nextRuntime;
          await nextRuntime.load(model.id, (event) => {
            if (event.type === "progress") setLoadProgress(event.progress);
            if (event.type === "warming") {
              setWarmingUp(true);
              setAnnouncement(`Warming up ${model.name}. The first run may briefly pause the page.`);
            }
          });
          setLoadedId(model.id);
          chooseModel(model.id);
          setModelsOpen(false);
          setAnnouncement(`${model.name} is ready. You can start chatting.`);
          requestAnimationFrame(() => composer.current?.focus());
        }
      });
    } catch (cause) {
      if (kind === "load" || kind === "unload" || (kind === "delete" && loadedId === model.id)) {
        runtime.current?.dispose();
        runtime.current = null;
        setLoadedId(null);
      }
      if (cause instanceof DOMException && cause.name === "AbortError") {
        setAnnouncement(kind === "download" ? "Download cancelled. Completed files can be resumed or deleted in Models." : "Loading cancelled. The download is still saved.");
      } else {
        setAnnouncement("");
        setError(friendlyError(cause));
      }
    } finally {
      downloadAbort.current = null;
      await refreshCache();
      if (mounted.current) { setBusy(null); setProgress(null); }
    }
  }

  async function generate(history: ChatMessage[], chatId: string) {
    const activeRuntime = runtime.current;
    if (!activeRuntime || operationRef.current || !ready) return;
    const modelId = selectedModel.id;
    const responseId = crypto.randomUUID();
    const response: ChatMessage = { id: responseId, role: "assistant", modelId, content: "", status: "generating" };
    setBusy({ kind: "reply", modelId });
    setStopping(false);
    setError("");
    setAnnouncement("Writing a reply…");
    followMessages.current = true;
    updateConversation(chatId, (chat) => ({
      ...chat,
      title: chat.messages.length === 0 && chat.title === "New conversation" ? conversationTitle(history[0].content) : chat.title,
      messages: [...history, response], updatedAt: Date.now(),
    }));
    const changeResponse = (patch: Partial<ChatMessage>) => updateConversation(chatId, (chat) => ({
      ...chat, messages: chat.messages.map((message) => message.id === responseId ? { ...message, ...patch } : message), updatedAt: Date.now(),
    }));
    try {
      const result = await activeRuntime.generate(history.map(({ role, content }) => ({ role, content })), (event) => {
        if (!mounted.current) return;
        if (event.type === "chunk") changeResponse({ content: event.content });
        if (event.type === "context") changeResponse({ omitted: event.omitted });
      });
      if (!mounted.current) return;
      changeResponse({ status: result.stopped ? "stopped" : "complete", lengthLimited: result.lengthLimited });
      setAnnouncement(result.stopped ? "Reply stopped." : "Reply complete.");
    } catch (cause) {
      if (!mounted.current) return;
      changeResponse({ status: "error" });
      setError(friendlyError(cause));
      setAnnouncement("The reply could not be completed.");
      if (cause instanceof ChatRuntimeError && cause.recoverable) {
        setDraft(history.at(-1)?.content || "");
      } else {
        activeRuntime.dispose();
        runtime.current = null;
        setLoadedId(null);
      }
    } finally {
      if (mounted.current) {
        setBusy(null);
        setStopping(false);
        composer.current?.focus();
      }
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !ready || operationRef.current) return;
    const user: ChatMessage = { id: crypto.randomUUID(), role: "user", content, status: "complete" };
    setDraft("");
    void generate([...conversation.messages, user], conversation.id);
  }
  function addChat() {
    if (busy || state.conversations.length >= MAX_CONVERSATIONS) return;
    const chat = newConversation(selectedModel.id);
    commit((current) => ({ ...current, activeId: chat.id, conversations: [chat, ...current.conversations] }));
    setDraft(""); setError(""); setRenameId(null); setDeleteChatId(null);
    followMessages.current = true;
    composer.current?.focus();
  }
  function deleteChat(id: string) {
    commit((current) => {
      const remaining = current.conversations.filter((chat) => chat.id !== id);
      if (!remaining.length) remaining.push(newConversation(selectedModel.id));
      return { ...current, conversations: remaining, activeId: current.activeId === id ? remaining[0].id : current.activeId };
    });
    setDeleteChatId(null); setRenameId(null); setDraft(""); setError("");
    setAnnouncement("Conversation deleted. Model downloads are unchanged.");
  }

  return (
    <section className="local-chat wrap" aria-labelledby="lc-title">
      <div className="lc-intro">
        <div><p className="lc-eyebrow">LOCAL AI / YOUR DEVICE</p><h1 id="lc-title">A little room to <em>talk.</em></h1>
          <p>Pick a model. Make some space. Start a conversation.</p></div>
        <span className="lc-local-badge">Local Chat <span>Runs in your browser</span></span>
      </div>

      <div className="lc-note">Messages stay in this browser. Model downloads connect to Hugging Face and GitHub; your chat text is not sent to them.</div>
      {!capability.supported && <p className="lc-notice" role="status">{capability.message}</p>}
      {storageWarning && <div className="lc-notice lc-warning" role="status"><p>{storageWarning}</p>
        {!canSave.current && !replaceSave ? <button onClick={() => setReplaceSave(true)}>Save this session instead</button> : <>
          {!canSave.current && <p>This replaces any unreadable saved Local Chat conversations.</p>}
          <button onClick={() => { canSave.current = true; dirty.current = true; persist(); setReplaceSave(false); }}>Try saving now</button>
          {replaceSave && <button onClick={() => setReplaceSave(false)}>Cancel</button>}
        </>}
      </div>}
      {error && <div className="lc-notice lc-warning" role="alert"><p>{error}</p><button onClick={() => setError("")}>Dismiss</button></div>}

      <div className="lc-model-heading">
        <div><h2>Your models</h2><span>{MODELS.filter((m) => modelStatus[m.id] === "downloaded").length} of {MODELS.length} downloaded</span></div>
        <button className="lc-button lc-secondary" aria-expanded={modelsOpen} aria-controls="lc-models" onClick={() => setModelsOpen(!modelsOpen)}>{modelsOpen ? "Hide models" : "Manage models"}</button>
      </div>
      {modelsOpen && <div id="lc-models" className="lc-model-manager">
        <p className="lc-manager-note">Downloads are saved separately from chats. Loading uses GPU memory; unloading keeps the download.</p>
        {capability.supported && <p className="lc-manager-note">{capability.mobile ? "Phones and tablets are offered only the smallest models to reduce memory pressure. " : "Models are filtered using GPU features and device memory when available. "}Browsers cannot report available tab memory, so even an offered model may fail. SmolLM2 uses a shorter conversation context to save memory.</p>}
        {!capability.checking && <button className="lc-link-button" aria-pressed={showUnavailable} onClick={() => setShowUnavailable(!showUnavailable)}>{showUnavailable ? "Hide unavailable models" : "Show unavailable models"}</button>}
        {cacheError && <p className="lc-notice lc-warning" role="status">{cacheError} <button disabled={busy} onClick={() => void refreshCache()}>Refresh model list</button></p>}
        <div className="lc-model-grid">
          {visibleModels.map((model) => {
            const status = modelStatus[model.id];
            const isLoaded = loadedId === model.id;
            const isWorking = operation?.modelId === model.id;
            const blockReason = modelBlockReason(model, capability);
            const compatible = !blockReason;
            return <article className={`lc-model-card${isLoaded ? " lc-model-loaded" : ""}`} key={model.id}>
              <div className="lc-card-top"><span className="lc-eyebrow">{model.label}</span><span className="lc-model-status">{isWorking && operation.kind === "download" ? "Downloading" : isWorking && operation.kind === "load" ? (warmingUp ? "Warming up" : "Loading") : isLoaded ? "Loaded" : status === "downloaded" ? "Downloaded" : status === "partial" ? "Partial download" : status === "missing" ? "Not downloaded" : "Checking…"}</span></div>
              <h3>{model.name}</h3><p>{model.description}</p>
              <dl><div><dt>Download</dt><dd>≈ {formatBytes(model.approximateBytes)}</dd></div><div><dt>GPU memory</dt><dd>≈ {formatBytes(model.memoryMB * 1_000_000)}</dd></div></dl>
              <a className="lc-model-source" href={model.baseUrl.replace("/resolve/main/", "")} target="_blank" rel="noreferrer">Model details &amp; licence</a>
              {blockReason && <p className="lc-card-note">{blockReason}</p>}
              {isWorking && operation.kind === "download" && <div className="lc-progress" role="status"><progress aria-label={`Downloading ${model.name}`} value={progress?.completed || 0} max={progress?.total || model.approximateBytes} /><span>{progress ? `${formatBytes(progress.completed)} / ≈ ${formatBytes(progress.total)}` : "Preparing download…"}</span><small>{progress?.file}</small></div>}
              {isWorking && operation.kind === "load" && <div className="lc-progress" role="status"><progress aria-label={`Loading ${model.name}`} value={warmingUp ? undefined : loadProgress} max={1} /><span>{warmingUp ? "Warming up… The first run may briefly pause the page." : "Loading into GPU memory…"}</span></div>}
              {deleteModelId === model.id ? <div className="lc-delete-confirm"><p>Delete these model files? Saved chats will stay.</p><button className="lc-button lc-danger" disabled={busy} onClick={() => void manageModel(model, "delete")}>Delete files</button><button className="lc-button lc-secondary" onClick={() => setDeleteModelId(null)}>Cancel</button></div> : <div className="lc-card-actions">
                {status === "downloaded" ? <button className="lc-button" disabled={busy || (!compatible && !isLoaded)} onClick={() => void manageModel(model, isLoaded ? "unload" : "load")}>{isLoaded ? "Unload model" : "Load model"}</button> : <button className="lc-button" disabled={busy || !compatible || !status || !!cacheError} onClick={() => void manageModel(model, "download")}>{status === "partial" ? "Resume download" : "Download"}</button>}
                {status && status !== "missing" && <button className="lc-link-button" disabled={busy} onClick={() => setDeleteModelId(model.id)}>Delete download</button>}
              </div>}
              {isWorking && operation.kind === "download" && <button className="lc-link-button" onClick={() => downloadAbort.current?.abort()}>Cancel download</button>}
            </article>;
          })}
        </div>
        <p className="lc-storage-note">Sizes and GPU memory are estimates. {storageUsage} Browsers may clear cached files when storage is low.</p>
      </div>}

      <div className="lc-workspace">
        <aside className="lc-sidebar" aria-label="Saved conversations">
          <div className="lc-sidebar-heading"><h2>Conversations</h2><span>{state.conversations.length}/{MAX_CONVERSATIONS}</span></div>
          <button className="lc-button lc-new-chat" disabled={busy || state.conversations.length >= MAX_CONVERSATIONS} onClick={addChat}>+ New chat</button>
          <ul className="lc-chat-list">{[...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt).map((chat) => <li key={chat.id} className={chat.id === state.activeId ? "lc-current-chat" : ""}>
            {renameId === chat.id ? <form className="lc-rename" onSubmit={(event) => { event.preventDefault(); if (renameTitle.trim()) updateConversation(chat.id, (current) => ({ ...current, title: renameTitle.trim(), updatedAt: Date.now() })); setRenameId(null); }}>
              <label htmlFor="lc-rename-title">Conversation name</label><input id="lc-rename-title" autoFocus value={renameTitle} maxLength={100} onChange={(event) => setRenameTitle(event.target.value)} />
              <button type="submit">Save</button><button type="button" onClick={() => setRenameId(null)}>Cancel</button>
            </form> : <><button className="lc-chat-select" disabled={busy} aria-current={chat.id === state.activeId ? "true" : undefined} onClick={() => { commit((current) => ({ ...current, activeId: chat.id })); setDraft(""); setError(""); setDeleteChatId(null); followMessages.current = true; }}><span>{chat.title}</span><small>{chat.messages.filter((m) => m.role === "user").length} messages</small></button>
              <div className="lc-chat-actions"><button disabled={busy} aria-label={`Rename ${chat.title}`} onClick={() => { setRenameId(chat.id); setRenameTitle(chat.title); setDeleteChatId(null); }}>Rename</button><button disabled={busy} aria-label={`Delete ${chat.title}`} onClick={() => { setDeleteChatId(chat.id); setRenameId(null); }}>Delete</button></div></>}
            {deleteChatId === chat.id && <div className="lc-chat-confirm"><p>Delete this conversation?</p><button disabled={busy} onClick={() => deleteChat(chat.id)}>Delete chat</button><button onClick={() => setDeleteChatId(null)}>Cancel</button></div>}
          </li>)}</ul>
          <p className="lc-sidebar-note">{storageWarning ? "Session in this browser" : "Saved in this browser"}<br />No account. No cloud history.</p>
        </aside>

        <div className="lc-chat-pane">
          <div className="lc-chat-toolbar"><div className="lc-model-picker"><label htmlFor="lc-model-choice">Chat with</label><select id="lc-model-choice" value={selectedModel.id} disabled={busy || !eligibleModels.length} onChange={(event) => chooseModel(event.target.value)}>{!eligibleModels.length && <option value={selectedModel.id}>No models available</option>}{eligibleModels.map((model) => <option value={model.id} key={model.id}>{model.name}</option>)}</select></div>
            {operation?.kind === "load" ? <><span role="status">{warmingUp ? "Warming up…" : "Loading model…"}</span><button className="lc-button lc-secondary" onClick={() => runtime.current?.dispose("Loading cancelled. The download is still saved.", true)}>Cancel loading</button></> : ready ? <span className="lc-ready">Ready on your device</span> : <button className="lc-button lc-secondary" disabled={busy || !!selectedBlockReason} onClick={() => { if (modelStatus[selectedModel.id] === "downloaded") void manageModel(selectedModel, "load"); else setModelsOpen(true); }}>{modelStatus[selectedModel.id] === "downloaded" ? "Load selected model" : "Choose a download"}</button>}
          </div>
          <div className="lc-transcript" ref={transcript} role="region" aria-label="Conversation messages" tabIndex={0} onScroll={() => { const node = transcript.current; if (node) followMessages.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100; }}>
            {!conversation.messages.length ? <div className="lc-empty"><div className="lc-chat-mark" aria-hidden="true"><span /><span /><span /></div><p className="lc-eyebrow">A CONVERSATION, CLOSE TO HOME</p><h2>What's on your mind?</h2><p>{ready ? "You're ready. Say hello, follow a thought, or ask something you've been wondering." : "Download a model and load it to get started. Everything you say stays here."}</p>
              <div className="lc-starters">{["Help me untangle an idea", "Explain something surprising", "Let's make up a story"].map((text) => <button key={text} disabled={busy} onClick={() => { setDraft(text); composer.current?.focus(); }}>{text}</button>)}</div>
            </div> : <div className="lc-message-list">{conversation.messages.map((message) => <article className={`lc-message lc-message-${message.role}`} key={message.id} aria-label={message.role === "user" ? "Your message" : "Assistant reply"}>
              <div className="lc-message-meta"><span>{message.role === "user" ? "You" : findModel(message.modelId || "")?.name || "Local model"}</span>{message.role === "assistant" && <small>{message.status === "generating" ? "Writing…" : message.status === "stopped" ? "Stopped" : message.status === "error" ? "Incomplete" : "On your device"}</small>}</div>
              <div className="lc-message-content">{message.content || (message.status === "generating" ? "Thinking…" : message.status === "stopped" ? "Stopped before a reply was written." : "No reply was saved. You can retry this message.")}</div>
              {message.lengthLimited && <p className="lc-message-note">Reply reached its length limit. Ask the model to continue if you'd like more.</p>}
            </article>)}</div>}
          </div>
          <div className="lc-composer-area">
            {!!latest?.omitted && <p className="lc-context-note">{latest.omitted} earlier messages are saved but were outside this reply's context.</p>}
            {!ready && conversation.messages.length > 0 && <p className="lc-context-note">Load {selectedModel.name} to continue this conversation.</p>}
            <form onSubmit={send}><label className="lc-sr-only" htmlFor="lc-message">Your message</label><textarea ref={composer} id="lc-message" placeholder={ready ? "Say something…" : "Write a message while you choose a model…"} value={draft} maxLength={MAX_MESSAGE_LENGTH} rows={3} disabled={generating} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <div className="lc-composer-footer"><span>Enter to send · Shift + Enter for a new line</span>{generating ? <button type="button" className="lc-button" disabled={stopping} onClick={() => { setStopping(true); runtime.current?.stop(); }}>{stopping ? "Stopping…" : "Stop reply"}</button> : <button type="submit" className="lc-button" disabled={busy || !ready || !draft.trim()}>Send message</button>}</div>
            </form>
            <div className="lc-under-composer"><span>Small local models can get things wrong.</span>{latest?.role === "assistant" && <button className="lc-link-button" disabled={busy || !ready} onClick={() => void generate(retryHistory(conversation.messages), conversation.id)}>Retry reply</button>}</div>
          </div>
        </div>
      </div>
      <p className="lc-announcement" role="status" aria-live="polite">{announcement}</p>
    </section>
  );
}
