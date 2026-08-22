import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { openConfirm } from "../modals/sheet.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { navigate } from "../router.js";
import {
  databaseStatusLabel,
  networkStatusLabel,
  realtimeStatusLabel,
  realtimeStatusMessage,
  syncStatusLabel,
} from "../sync/sync-presentation.js";
import { html, qs, raw, safeExternalUrl, setHTML } from "../utils/dom.js";

function maskedEmail(email = "") {
  const [name, domain] = email.split("@");
  if (!domain) return "未提供";
  return `${name.slice(0, 2)}${name.length > 2 ? "•••" : ""}@${domain}`;
}

export async function renderAccountSync(root, { signal = null } = {}) {
  const runtime = flowdayRuntime();
  const [outbox, conflicts, account] = await Promise.all([
    runtime?.local?.listOutbox?.() ?? [],
    runtime?.local?.listConflicts?.() ?? [],
    runtime?.local?.getAccount?.() ?? null,
  ]);
  if (signal?.aborted) return;
  const syncState = runtime?.sync?.state?.() ?? { status: runtime?.offline ? "offline" : "idle" };
  const user = runtime?.authState?.user;
  const avatar = safeExternalUrl(user?.user_metadata?.avatar_url);
  setHTML(root, html`
    <div class="page settings-subpage account-sync-page">
      ${backHeader("帳號與同步", "/settings")}
      <section class="account-profile-card card">
        ${avatar
          ? raw(html`<img src="${avatar}" alt="" width="56" height="56" referrerpolicy="no-referrer" />`)
          : raw(html`<span class="account-avatar-fallback" aria-hidden="true">${(user?.email || "F").slice(0, 1).toUpperCase()}</span>`)}
        <div>
          <strong>${user?.user_metadata?.full_name || account?.displayName || "Flowday 使用者"}</strong>
          <span>${maskedEmail(user?.email || account?.emailHint)}</span>
        </div>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>同步</h2></div>
        <div class="settings-group">
          <div class="settings-row"><span>狀態</span><strong data-sync-status>${syncStatusLabel(syncState.status)}</strong></div>
          <div class="settings-row"><span>網路</span><span data-sync-network>${networkStatusLabel(syncState.networkStatus)}</span></div>
          <div class="settings-row"><span>雲端資料庫</span><span data-sync-database>${databaseStatusLabel(syncState.databaseStatus)}</span></div>
          <div class="settings-row settings-row-with-note">
            <span><strong>即時更新</strong><small data-sync-realtime-note>${realtimeStatusMessage(syncState.realtimeStatus)}</small></span>
            <span data-sync-realtime>${realtimeStatusLabel(syncState.realtimeStatus)}</span>
          </div>
          <div class="settings-row"><span>等待同步</span><span data-sync-pending>${outbox.filter((item) => item.status !== "conflict").length} 項</span></div>
          <a class="settings-action" href="#/settings/conflicts">
            <span data-sync-conflict-label>${conflicts.length ? `資料已安全保存，但有 ${conflicts.length} 筆需要處理` : "衝突"}</span><span data-sync-conflict-count>${conflicts.length} 項&nbsp;›</span>
          </a>
          <div class="settings-row"><span>最後同步</span><span data-sync-last>${syncState.lastSuccessfulSync ? new Date(syncState.lastSuccessfulSync).toLocaleString("zh-TW") : "尚未完成"}</span></div>
          <button class="settings-action" type="button" data-sync-now>立即同步</button>
        </div>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>這台裝置</h2></div>
        <div class="settings-group">
          <div class="settings-row"><span>裝置名稱</span><span>${navigator.platform || "iPhone／瀏覽器"}</span></div>
          <div class="settings-row"><span>本機資料</span><span>${account?.hasCompleteCache ? "可離線使用" : "尚未完整下載"}</span></div>
        </div>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>帳號</h2></div>
        <button class="button secondary full" type="button" data-sign-out>登出</button>
      </section>
      <section class="page-section danger-settings">
        <div class="section-heading"><h2>資料管理</h2></div>
        <button class="button ghost danger-text full" type="button" data-clear-local>清除這台裝置資料</button>
      </section>
      <section class="page-section danger-zone">
        <div class="section-heading"><h2>危險操作</h2></div>
        <p class="section-note">永久刪除雲端資料無法復原，且不會刪除 Google 帳號。</p>
        <button class="button ghost danger-text full" type="button" data-delete-cloud>刪除 Flowday 雲端資料</button>
      </section>
    </div>
  `);

  let disposed = false;
  let refreshVersion = 0;
  const refreshSummary = async () => {
    const version = ++refreshVersion;
    const [latestOutbox, latestConflicts] = await Promise.all([
      runtime?.local?.listOutbox?.() ?? [],
      runtime?.local?.listConflicts?.() ?? [],
    ]);
    if (disposed || signal?.aborted || version !== refreshVersion) return;
    const latest = runtime?.sync?.state?.() ?? { status: runtime?.offline ? "offline" : "idle" };
    const setText = (selector, value) => {
      const target = qs(selector, root);
      if (target) target.textContent = value;
    };
    setText("[data-sync-status]", syncStatusLabel(latest.status));
    setText("[data-sync-network]", networkStatusLabel(latest.networkStatus));
    setText("[data-sync-database]", databaseStatusLabel(latest.databaseStatus));
    setText("[data-sync-realtime]", realtimeStatusLabel(latest.realtimeStatus));
    setText("[data-sync-realtime-note]", realtimeStatusMessage(latest.realtimeStatus));
    const pendingCount = latestOutbox.filter((item) => item.status !== "conflict").length;
    setText("[data-sync-pending]", `${pendingCount} 項`);
    setText("[data-sync-conflict-label]", latestConflicts.length
      ? `資料已安全保存，但有 ${latestConflicts.length} 筆需要處理`
      : "衝突");
    setText("[data-sync-conflict-count]", `${latestConflicts.length} 項 ›`);
    setText("[data-sync-last]", latest.lastSuccessfulSync
      ? new Date(latest.lastSuccessfulSync).toLocaleString("zh-TW")
      : "尚未完成");
  };
  const unsubscribeSync = runtime?.sync?.subscribe?.(() => {
    refreshSummary().catch(() => {
      // 狀態摘要失敗不得影響同步本身；深度檢查會安全探測資料層。
    });
  });

  qs("[data-sync-now]", root)?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const operation = await withPendingButton(button, "同步中…", () => runOperation({
      key: "sync:manual",
      label: "手動同步",
      location: "設定 → 帳號與同步",
      blockedAction: "同步本機與雲端資料",
      reason: "目前無法連上 Flowday 雲端",
      recommendation: "本機資料與待同步操作仍安全保留；連線恢復後可再次同步。",
      routeSensitive: false,
      timeoutMs: 20_000,
      execute: () => runtime.syncCoordinator?.syncNow("manual")
        ?? runtime.sync?.sync("manual"),
    }));
    showToast(operation.ok && operation.value?.fullySynced
      ? "同步已完成"
      : operation.ok && operation.value?.ok
        ? `仍有 ${operation.value.pending ?? outbox.length} 項安全保留在這台裝置，等待雲端支援`
        : "目前無法完成同步，本機資料仍安全保留");
    await refreshSummary();
  });
  qs("[data-sign-out]", root)?.addEventListener("click", () => openConfirm({
    title: "登出 Flowday？",
    message: "已同步資料會保留在雲端；這台裝置的離線資料不會自動刪除。",
    confirmLabel: "登出",
    onConfirm: async () => {
      const result = await runOperation({
        key: "auth:sign-out",
        label: "登出",
        location: "設定 → 帳號與同步",
        blockedAction: "登出 Google 帳號",
        reason: "登入工作階段暫時無法安全結束",
        recommendation: "本機資料仍保留；請稍後再試一次。",
        routeSensitive: false,
        execute: async () => {
          await runtime.sync?.stop?.();
          return runtime.auth.signOut();
        },
      });
      if (result.ok && result.value) location.reload();
    },
  }));
  qs("[data-clear-local]", root)?.addEventListener("click", () => openConfirm({
    title: "清除這台裝置的帳號資料？",
    message: outbox.length
      ? `目前有 ${outbox.length} 項尚未同步，清除會造成這些變更遺失。請先完成同步。`
      : "只清除這台裝置的離線副本，不會刪除雲端資料。",
    confirmLabel: outbox.length ? "返回同步" : "清除本機資料",
    danger: !outbox.length,
    onConfirm: async () => {
      if (outbox.length) return;
      const result = await runOperation({
        key: "account:clear-local",
        label: "清除本機帳號資料",
        location: "設定 → 帳號與同步",
        blockedAction: "清除這台裝置的離線副本",
        reason: "本機帳號資料未能完整清除",
        recommendation: "請不要重複操作；先重新開啟 Flowday 並到診斷頁確認狀態。",
        severity: "嚴重",
        routeSensitive: false,
        timeoutMs: 15_000,
        execute: async () => {
          await runtime.sync?.stop?.();
          await runtime.local.clearAccountData();
          await runtime.auth.signOut();
          return true;
        },
      });
      if (result.ok) location.reload();
    },
  }));
  qs("[data-delete-cloud]", root)?.addEventListener("click", () => openConfirm({
    title: "準備刪除 Flowday 雲端資料？",
    message: "只會刪除 Flowday 課程、作業與偏好，不會刪除 Google 帳號。下一步仍會再次確認。",
    confirmLabel: "繼續確認",
    danger: true,
    onConfirm: () => openConfirm({
      title: "最後確認：永久刪除雲端資料？",
      message: "此操作無法復原。刪除完成前，本機資料不會先被清除。",
      confirmLabel: "確認永久刪除",
      danger: true,
      onConfirm: async () => {
        const result = await runOperation({
          key: "account:delete-cloud",
          label: "刪除 Flowday 雲端資料",
          location: "設定 → 帳號與同步",
          blockedAction: "永久刪除我的 Flowday 雲端資料",
          reason: "雲端刪除尚未完成",
          recommendation: "本機與雲端資料尚未被完整清除；請稍後再試，勿重複建立帳號。",
          severity: "嚴重",
          routeSensitive: false,
          timeoutMs: 20_000,
          execute: async () => {
            const { error } = await runtime.auth.client.rpc("delete_my_flowday_data");
            if (error) throw error;
            await runtime.local.clearAccountData();
            await runtime.auth.signOut();
            return true;
          },
        });
        if (!result.ok) {
          showToast("雲端資料尚未刪除，本機資料仍保留");
          return;
        }
        navigate("/", { replace: true, bypassGuard: true });
        location.reload();
      },
    }),
  }));
  return () => {
    disposed = true;
    unsubscribeSync?.();
  };
}
