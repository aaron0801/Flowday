const DEFAULT_WORKER_URL = new URL("./quick-paste-worker.js", import.meta.url);

/**
 * 在獨立 Worker 內執行快速貼上 Parser。cancel() 會真正 terminate Worker，
 * 不會只隱藏進度或讓主執行緒的同步 Parser 繼續在背景執行。
 */
export function createQuickPasteParseTask({
  sourceText,
  courses = [],
  assignments = [],
  preferences = {},
}, {
  WorkerCtor = globalThis.Worker,
  workerUrl = DEFAULT_WORKER_URL,
  signal = null,
} = {}) {
  if (typeof WorkerCtor !== "function") {
    throw new Error("目前瀏覽器無法啟動可取消的本機整理程序");
  }

  const id = crypto.randomUUID();
  const worker = new WorkerCtor(workerUrl, { type: "module", name: "flowday-quick-paste-parser" });
  let settled = false;
  let resolveTask;
  let rejectTask;

  const cleanup = () => {
    signal?.removeEventListener?.("abort", cancelFromSignal);
    worker.removeEventListener?.("message", onMessage);
    worker.removeEventListener?.("error", onError);
  };
  const finish = (callback, value) => {
    if (settled) return false;
    settled = true;
    cleanup();
    worker.terminate();
    callback(value);
    return true;
  };
  const cancel = (reason = "user-cancelled") => finish(resolveTask, {
    status: "cancelled",
    reason: String(reason),
    result: null,
  });
  function cancelFromSignal() {
    const reason = String(signal?.reason ?? "aborted");
    const error = new Error(reason);
    error.name = reason === "timeout" ? "TimeoutError" : "AbortError";
    finish(rejectTask, error);
  }
  function onMessage(event) {
    const message = event.data ?? {};
    if (message.id !== id) return;
    if (message.status === "complete") {
      finish(resolveTask, { status: "complete", result: message.result });
      return;
    }
    const error = new Error(String(message.error?.message ?? "本機整理程序無法完成"));
    error.name = String(message.error?.name ?? "Error");
    finish(rejectTask, error);
  }
  function onError(event) {
    finish(rejectTask, event?.error instanceof Error
      ? event.error
      : new Error("本機整理程序無法啟動"));
  }

  const promise = new Promise((resolve, reject) => {
    resolveTask = resolve;
    rejectTask = reject;
  });
  worker.addEventListener("message", onMessage);
  worker.addEventListener("error", onError);
  if (signal?.aborted) {
    cancelFromSignal();
  } else {
    signal?.addEventListener?.("abort", cancelFromSignal, { once: true });
    worker.postMessage({
      id,
      sourceText: String(sourceText ?? ""),
      courses,
      assignments,
      preferences: {
        courseAliases: preferences?.courseAliases,
        parserPersonalRules: preferences?.parserPersonalRules,
      },
    });
  }

  return Object.freeze({ promise, cancel, id });
}

export function cancelledQuickPasteTask(result) {
  return result?.status === "cancelled";
}
