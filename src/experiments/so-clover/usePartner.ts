import { useEffect, useRef, useState } from "react";
import { withModelCacheLock } from "../local-chat/model-cache.ts";
import type { LocalModel } from "../local-chat/models.ts";
import { ChatRuntime } from "../local-chat/runtime.ts";
import type { Ask, Update } from "./partner.ts";

export function usePartner() {
  const worker = useRef<{ id: string; runtime: ChatRuntime } | null>(null);
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function release() {
    worker.current?.runtime.dispose("Turn cancelled.", true);
    worker.current = null;
  }
  function cancel() {
    active.current?.abort();
    active.current = null;
    release();
    setStatus("");
  }
  useEffect(() => () => {
    active.current?.abort();
    release();
  }, []);

  async function run(model: LocalModel, task: (ask: Ask, update: Update) => Promise<void>) {
    if (active.current) return;
    const op = new AbortController();
    active.current = op;
    const update: Update = step => {
      op.signal.throwIfAborted();
      setStatus(`${model.name} · ${step}`);
    };
    setError("");
    try {
      update("Getting ready…");
      if (worker.current?.id !== model.id) {
        release();
        const runtime = new ChatRuntime();
        worker.current = { id: model.id, runtime };
        await withModelCacheLock(() => {
          op.signal.throwIfAborted();
          return runtime.load(model.id, event => {
            if (event.type === "progress") update(`Loading ${Math.round(event.progress * 100)}%…`);
            if (event.type === "warming") update("Warming up…");
          });
        });
      }
      op.signal.throwIfAborted();
      const { runtime } = worker.current!;
      const ask: Ask = async (prompt, options) => {
        op.signal.throwIfAborted();
        let text = "";
        await runtime.generate([{ role: "user", content: prompt }], event => {
          if (event.type === "chunk") text = event.content;
        }, options);
        op.signal.throwIfAborted();
        return text.trim();
      };
      await task(ask, update);
    } catch (cause) {
      if (!op.signal.aborted) {
        release();
        setError(cause instanceof Error ? cause.message : "The model could not finish this turn. Try again.");
      }
    } finally {
      if (active.current === op && !op.signal.aborted) {
        active.current = null;
        setStatus("");
      }
    }
  }
  return { run, cancel, status, error, release };
}
