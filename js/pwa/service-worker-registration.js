import { showToast } from "../components/feedback.js";
import { RUNTIME_CONFIG } from "../config/runtime-config.js";
import { reportIssue } from "../diagnostics/diagnostics.js";
import { closeSheet, openSheet } from "../modals/sheet.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { navigationSafetyState } from "../router.js";
import { html, qs, raw } from "../utils/dom.js";

let initialized = false;
let refreshingForWorker = false;

async function pendingUpdateBlockers() {
  const runtime = flowdayRuntime();
  const [outbox, conflicts] = runtime?.local
    ? await Promise.all([
        runtime.local.listOutbox().catch(() => []),
        runtime.local.listConflicts().catch(() => []),
      ])
    : [[], []];
  return {
    ...navigationSafetyState(),
    outbox: outbox.length,
    conflicts: conflicts.length,
  };
}

function promptServiceWorkerUpdate(worker) {
  showToast("Flowday 有新版本", {
    actionLabel: "查看",
    duration: 8000,
    onAction: async () => {
      const blockers = await pendingUpdateBlockers();
      const sheet = openSheet({
        title: "Flowday 有新版本",
        body: html`
          <div class="confirm-copy">
            <h3>同步完成後再更新</h3>
            <p>${blockers.hasUnsavedGuard
              ? "目前頁面有尚未儲存的內容，請先完成或取消編輯。"
              : blockers.conflicts
                ? `目前有 ${blockers.conflicts} 項同步衝突，請先處理後再更新。`
                : blockers.outbox
                  ? `目前有 ${blockers.outbox} 項操作等待同步；Flowday 會先嘗試同步。`
                  : "更新不會刪除 IndexedDB、待同步操作或登入 Session。"}</p>
          </div>
        `,
        footer: html`
          <button class="button secondary" type="button" data-update-later>稍後</button>
          <button class="button primary" type="button" data-sync-update ${blockers.hasUnsavedGuard || blockers.conflicts ? raw("disabled") : ""}>
            同步並更新
          </button>
        `,
      });
      qs("[data-update-later]", sheet.parentElement).addEventListener("click", () => closeSheet());
      qs("[data-sync-update]", sheet.parentElement).addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = "同步中…";
        const runtime = flowdayRuntime();
        if (runtime?.sync) await runtime.sync.sync("app-update");
        const latest = await pendingUpdateBlockers();
        if (latest.hasUnsavedGuard || latest.outbox || latest.conflicts) {
          button.textContent = "尚未可更新";
          showToast("資料尚未安全同步，已保留目前版本");
          return;
        }
        closeSheet(() => worker.postMessage({ type: "SKIP_WAITING" }));
      });
    },
  });
}

async function registerServiceWorker() {
  const workerUrl = `${RUNTIME_CONFIG.serviceWorkerPath}?v=${encodeURIComponent(RUNTIME_CONFIG.cacheName)}`;
  try {
    const registration = await navigator.serviceWorker.register(workerUrl, {
      scope: RUNTIME_CONFIG.serviceWorkerScope,
      updateViaCache: "none",
    });
    if (registration.waiting) promptServiceWorkerUpdate(registration.waiting);
    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      installing?.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          promptServiceWorkerUpdate(installing);
        }
      });
    });
  } catch (error) {
    reportIssue({
      type: "service-worker-failed",
      location: "Flowday 啟動",
      blockedAction: "準備離線 App Shell",
      reason: "離線內容目前無法完成註冊",
      recommendation: "仍可在連線狀態使用；請重新開啟 Flowday 後再試。",
      error,
      technicalSummary: error?.message,
    });
  }
}

export function initializeServiceWorkerRegistration() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  if ("serviceWorker" in navigator && window.isSecureContext) {
    let hasExistingController = Boolean(navigator.serviceWorker.controller);
    if (document.readyState === "complete") registerServiceWorker();
    else window.addEventListener("load", registerServiceWorker, { once: true });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hasExistingController) {
        hasExistingController = true;
        return;
      }
      if (refreshingForWorker) return;
      refreshingForWorker = true;
      window.location.reload();
    });
    return;
  }
  if (
    location.protocol === "http:"
    && location.hostname !== "localhost"
    && location.hostname !== "127.0.0.1"
  ) {
    window.addEventListener("load", () => {
      showToast("加入主畫面完整測試需要 HTTPS。");
    }, { once: true });
  }
}
