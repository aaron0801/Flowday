import { RUNTIME_CONFIG } from "../config/runtime-config.js";
import { html, qs, raw } from "../utils/dom.js";

function errorPanel(error) {
  if (!error) return "";
  return raw(html`
    <section class="auth-error" role="alert">
      <strong>${error.title}</strong>
      <p>${error.message}</p>
    </section>
  `);
}

export function renderLogin(root, {
  authState,
  onGoogle,
  onOffline,
  cachedAccounts = [],
  googleLabel = "使用 Google 繼續",
} = {}) {
  const googleAvailable = typeof onGoogle === "function";
  const offlineAvailable = authState?.status === "offline-available"
    && cachedAccounts.some((account) => account?.hasCompleteCache === true)
    && typeof onOffline === "function";
  root.replaceChildren();
  root.insertAdjacentHTML("beforeend", html`
    <main class="auth-page page" aria-labelledby="flowday-login-title">
      <section class="auth-card">
        <img src="${RUNTIME_CONFIG.basePath}icons/flowday-icon-192.png" alt="" width="72" height="72" />
        <div>
          <p class="eyebrow">FLOWDAY</p>
          <h1 id="flowday-login-title">把作業與校務安排留在自己的節奏裡</h1>
          <p>登入後，資料會先保存在這台裝置，再安全同步到你的 Flowday 帳號。</p>
        </div>
        ${errorPanel(authState?.error)}
        ${googleAvailable
          ? raw(html`
              <button class="button primary auth-google-button" type="button" data-auth-google>
                ${googleLabel}
              </button>
            `)
          : raw('<p class="auth-offline-note" role="status">登入服務尚未準備好，請重新開啟 Flowday。</p>')}
        ${offlineAvailable
          ? raw(html`
              <button class="button secondary" type="button" data-auth-offline>
                離線進入
              </button>
              <p class="auth-offline-note">只會開啟這台裝置已完整保存的資料；變更會等待下次連線同步。</p>
            `)
          : ""}
        ${authState?.status === "offline-unavailable"
          ? raw('<p class="auth-offline-note" role="status">目前離線，而且這台裝置尚未保存可用資料。請連線後登入。</p>')
          : ""}
        <details class="auth-privacy">
          <summary>隱私與資料保存</summary>
          <p>OAuth Token 不會匯出到備份。作業先存入裝置 IndexedDB，再以帳號隔離同步。</p>
        </details>
      </section>
    </main>
  `);
  if (googleAvailable) {
    qs("[data-auth-google]", root)?.addEventListener("click", onGoogle);
  }
  if (offlineAvailable) {
    qs("[data-auth-offline]", root)?.addEventListener("click", onOffline);
  }
}
