import { RUNTIME_CONFIG } from "./config/runtime-config.js";
import {
  activateOfflineAccount,
  flowdayRuntime,
  hydrateLegacyStateFromRuntime,
  initializeFlowdayRuntime,
} from "./platform/runtime.js";
import { listLocalAccounts } from "./data/indexed-db.js";
import { needsLegacyMigrationDecision } from "./data/legacy-migration.js";
import {
  bootstrapRecoveryAuthState,
  bootstrapRecoveryPrimaryLabel,
  completeCachedAccounts,
  createBootstrapRecoveryLock,
} from "./auth/bootstrap-recovery.js";
import { reportIssue } from "./diagnostics/diagnostics.js";
import { renderLogin } from "./views/login.js";
import {
  needsFirstUseOnboarding,
  readLegacyMigrationDecision,
  renderOnboarding,
} from "./views/onboarding.js";
import { initializeServiceWorkerRegistration } from "./pwa/service-worker-registration.js";

const root = document.querySelector("#app");
const recoveryLock = createBootstrapRecoveryLock();
initializeServiceWorkerRegistration();

function reportBootstrapFailure(error, {
  blockedAction = "開啟帳號與本機資料",
  fingerprint = "bootstrap:startup-failed",
} = {}) {
  try {
    reportIssue({
      type: "bootstrap-failed",
      fingerprint,
      location: "Flowday 啟動",
      blockedAction,
      description: `${blockedAction}沒有完成；既有資料未被清除。`,
      reason: "登入或本機資料層沒有完成初始化",
      recommendation: "重新嘗試登入；若這台裝置已有完整資料，也可以離線進入。",
      severity: "嚴重",
      error,
      technicalSummary: error?.message || "Bootstrap initialization failed",
    });
  } catch {
    // 問題中心不可用時仍顯示最小復原介面，避免診斷失敗形成遞迴。
  }
}

async function readCompleteCachedAccounts() {
  try {
    const accounts = await listLocalAccounts({ appId: RUNTIME_CONFIG.appId });
    return completeCachedAccounts(accounts);
  } catch (error) {
    reportBootstrapFailure(error, {
      blockedAction: "確認這台裝置的離線資料",
      fingerprint: "bootstrap:offline-cache-inspection-failed",
    });
    return [];
  }
}

function setPendingButton(button, pending, label) {
  if (!(button instanceof HTMLButtonElement)) return;
  button.disabled = pending;
  if (label) button.textContent = label;
}

async function startApplication() {
  await hydrateLegacyStateFromRuntime();
  document.body.classList.remove("is-auth-gate");
  await import("./app.js");
  const runtime = flowdayRuntime();
  runtime?.syncCoordinator?.start?.();
}

async function continueAfterMigration(runtime) {
  const decision = await readLegacyMigrationDecision(runtime, runtime.legacy);
  const needsMigrationDecision = needsLegacyMigrationDecision(runtime.legacy, decision);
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
  const cachedAccounts = await readCompleteCachedAccounts();
  renderLogin(root, {
    authState: runtime.authState,
    cachedAccounts,
    onGoogle: async (event) => {
      const button = event.currentTarget;
      setPendingButton(button, true, "正在前往 Google…");
      const attempt = await recoveryLock.run(async () => {
        const result = await runtime.auth.signInWithGoogle(location.hash || "#/");
        if (!result.ok) throw new Error(result.error?.message || "Google sign-in did not start");
      });
      if (!attempt.ok && attempt.reason === "failed") {
        reportBootstrapFailure(attempt.error, {
          blockedAction: "開始 Google 登入",
          fingerprint: "bootstrap:google-sign-in-failed",
        });
        await showAuthGate({ ...runtime, authState: runtime.auth.getState() });
        return;
      }
      if (!attempt.ok) setPendingButton(button, false, "使用 Google 繼續");
    },
    onOffline: async (event) => {
      const account = cachedAccounts[0];
      if (!account) return;
      const button = event.currentTarget;
      setPendingButton(button, true, "正在開啟離線資料…");
      const attempt = await recoveryLock.run(async () => {
        await activateOfflineAccount(account.id);
        await startApplication();
      });
      if (!attempt.ok && attempt.reason === "failed") {
        await showBootstrapFailure(attempt.error, {
          blockedAction: "離線開啟這台裝置的資料",
          fingerprint: "bootstrap:offline-entry-failed",
        });
        return;
      }
      if (!attempt.ok) setPendingButton(button, false, "離線進入");
    },
  });
}

async function retryBootstrap() {
  const runtime = await initializeFlowdayRuntime();
  if (runtime.repository) {
    await continueAfterMigration(runtime);
    return;
  }
  if (!RUNTIME_CONFIG.supabase.enabled) {
    throw new Error("Account sign-in is disabled in this environment");
  }
  const result = await runtime.auth.signInWithGoogle(location.hash || "#/");
  if (!result.ok) throw new Error(result.error?.message || "Google sign-in did not start");
}

async function showBootstrapFailure(error, reportOptions = {}) {
  reportBootstrapFailure(error, reportOptions);
  document.body.classList.add("is-auth-gate");
  const cachedAccounts = await readCompleteCachedAccounts();
  const render = () => renderLogin(root, {
    authState: bootstrapRecoveryAuthState({ offlineAvailable: cachedAccounts.length > 0 }),
    cachedAccounts,
    googleLabel: bootstrapRecoveryPrimaryLabel(RUNTIME_CONFIG),
    onGoogle: async (event) => {
      const button = event.currentTarget;
      setPendingButton(
        button,
        true,
        RUNTIME_CONFIG.supabase.enabled ? "正在重新連線…" : "正在重新啟動…",
      );
      const attempt = await recoveryLock.run(retryBootstrap);
      if (!attempt.ok && attempt.reason === "failed") {
        reportBootstrapFailure(attempt.error, {
          blockedAction: RUNTIME_CONFIG.supabase.enabled ? "重新開始 Google 登入" : "重新啟動 Flowday",
          fingerprint: "bootstrap:manual-retry-failed",
        });
        render();
        return;
      }
      if (!attempt.ok) {
        setPendingButton(button, false, bootstrapRecoveryPrimaryLabel(RUNTIME_CONFIG));
      }
    },
    onOffline: cachedAccounts.length
      ? async (event) => {
          const button = event.currentTarget;
          setPendingButton(button, true, "正在開啟離線資料…");
          const attempt = await recoveryLock.run(async () => {
            await activateOfflineAccount(cachedAccounts[0].id);
            await startApplication();
          });
          if (!attempt.ok && attempt.reason === "failed") {
            reportBootstrapFailure(attempt.error, {
              blockedAction: "離線開啟這台裝置的資料",
              fingerprint: "bootstrap:offline-entry-failed",
            });
            render();
            return;
          }
          if (!attempt.ok) setPendingButton(button, false, "離線進入");
        }
      : undefined,
  });
  try {
    render();
  } catch (renderError) {
    reportBootstrapFailure(renderError, {
      blockedAction: "顯示啟動復原畫面",
      fingerprint: "bootstrap:recovery-render-failed",
    });
    root?.replaceChildren();
    const status = document.createElement("p");
    status.className = "auth-offline-note";
    status.setAttribute("role", "alert");
    status.textContent = "Flowday 暫時無法顯示登入畫面。本機資料沒有被刪除，請重新開啟 App。";
    root?.append(status);
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "button primary";
    retry.textContent = "重新開啟 Flowday";
    retry.addEventListener("click", () => globalThis.location?.reload?.(), { once: true });
    root?.append(retry);
  }
}

async function bootstrap() {
  try {
    const runtime = await initializeFlowdayRuntime();
    if (runtime.repository) await continueAfterMigration(runtime);
    else await showAuthGate(runtime);
  } catch (error) {
    await showBootstrapFailure(error);
  }
}

await bootstrap();
