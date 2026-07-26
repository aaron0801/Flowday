import { RUNTIME_CONFIG } from "./config/runtime-config.js";
import {
  activateOfflineAccount,
  flowdayRuntime,
  hydrateLegacyStateFromRuntime,
  initializeFlowdayRuntime,
} from "./platform/runtime.js";
import { listLocalAccounts } from "./data/indexed-db.js";
import { renderLogin } from "./views/login.js";
import { needsFirstUseOnboarding, renderOnboarding } from "./views/onboarding.js";
import { initializeServiceWorkerRegistration } from "./pwa/service-worker-registration.js";

const root = document.querySelector("#app");
initializeServiceWorkerRegistration();

async function startApplication() {
  await hydrateLegacyStateFromRuntime();
  document.body.classList.remove("is-auth-gate");
  await import("./app.js");
  const runtime = flowdayRuntime();
  runtime?.sync?.startRealtime?.();
  runtime?.sync?.sync?.("startup");
}

async function continueAfterMigration(runtime) {
  const decision = await runtime.local.getMetadata("legacyDecision");
  const needsMigrationDecision =
    runtime.legacy?.hasData && decision?.checksum !== runtime.legacy.checksum;
  if (needsMigrationDecision || await needsFirstUseOnboarding(runtime)) {
    document.body.classList.add("is-auth-gate");
    renderOnboarding(root, {
      runtime,
      onComplete: () => startApplication(),
      skipLegacy: !needsMigrationDecision,
    });
    return;
  }
  await startApplication();
}

async function showAuthGate(runtime) {
  document.body.classList.add("is-auth-gate");
  const cachedAccounts = await listLocalAccounts({ appId: RUNTIME_CONFIG.appId });
  renderLogin(root, {
    authState: runtime.authState,
    cachedAccounts,
    onGoogle: async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "正在前往 Google…";
      const result = await runtime.auth.signInWithGoogle(location.hash || "#/");
      if (!result.ok) {
        button.disabled = false;
        button.textContent = "使用 Google 繼續";
        await showAuthGate({ ...runtime, authState: runtime.auth.getState() });
      }
    },
    onOffline: async () => {
      const account = cachedAccounts.find((item) => item.hasCompleteCache);
      if (!account) return;
      await activateOfflineAccount(account.id);
      await startApplication();
    },
  });
}

try {
  const runtime = await initializeFlowdayRuntime();
  if (runtime.repository) await continueAfterMigration(runtime);
  else await showAuthGate(runtime);
} catch (error) {
  document.body.classList.add("is-auth-gate");
  renderLogin(root, {
    authState: {
      status: "error",
      error: {
        title: "Flowday 無法完成啟動",
        message: "本機資料沒有被刪除。請重新開啟 App；若仍無法啟動，可到系統與診斷匯出報告。",
      },
    },
  });
  console.error("Flowday bootstrap failed", error);
}
