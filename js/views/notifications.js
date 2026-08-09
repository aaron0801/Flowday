import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import {
  dismissNotification,
  listNotifications,
  markNotificationRead,
  notificationTargetRoute,
  snoozeNotification,
} from "../notifications/service.js";
import { navigate } from "../router.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

async function notificationOperation({
  key,
  label,
  blockedAction,
  button,
  execute,
}) {
  return withPendingButton(button, "處理中…", () => runOperation({
    key,
    label,
    location: "通知中心",
    blockedAction,
    reason: "通知狀態目前無法安全寫入本機資料",
    recommendation: "通知仍保留；請稍後再試一次。",
    routeSensitive: false,
    execute: async () => {
      const result = await execute();
      if (result === false) throw new Error("Notification state was not persisted");
      return result;
    },
  }));
}

export function renderNotifications(root) {
  const items = listNotifications().filter((item) => !item.dismissed_at);
  const unread = items.filter((item) => !item.read_at).length;
  setHTML(root, html`
    <div class="page settings-subpage notifications-page">
      ${backHeader("通知中心", "/settings/notifications")}
      <div class="toolbar-row">
        <span>${unread} 項未讀</span>
        ${unread ? raw(html`<button class="text-button" type="button" data-read-all>全部標為已讀</button>`) : ""}
      </div>
      ${items.length
        ? raw(html`
            <div class="notification-list settings-group">
              ${items.map((item) => raw(html`
                <article class="notification-row ${item.read_at ? "" : "is-unread"}" data-notification-id="${item.id}">
                  <button class="notification-open" type="button" data-notification-open>
                    <strong>${item.title}</strong>
                    <span>${item.body}</span>
                    <small>${new Date(item.created_at).toLocaleString("zh-TW")}</small>
                  </button>
                  <div class="compact-actions">
                    <button class="text-button" type="button" data-notification-snooze>稍後提醒</button>
                    <button class="text-button" type="button" data-notification-dismiss>關閉</button>
                  </div>
                </article>
              `))}
            </div>
          `)
        : raw(html`
            <div class="empty-state card">
              <div class="empty-state-content"><h2>目前沒有通知</h2><p>到期作業與校務提醒會整理在這裡。</p></div>
            </div>
          `)}
    </div>
  `);
  root.querySelectorAll("[data-notification-id]").forEach((row) => {
    const id = row.dataset.notificationId;
    const item = items.find((candidate) => candidate.id === id);
    qs("[data-notification-open]", row).addEventListener("click", async (event) => {
      const operation = await notificationOperation({
        key: `notifications:read:${id}`,
        label: "開啟通知",
        blockedAction: "將通知標為已讀",
        button: event.currentTarget,
        execute: () => markNotificationRead(id),
      });
      if (!operation.ok) return;
      const targetRoute = notificationTargetRoute(item);
      if (targetRoute) {
        navigate(targetRoute);
      } else {
        renderNotifications(root);
      }
    });
    qs("[data-notification-snooze]", row).addEventListener("click", async (event) => {
      const operation = await notificationOperation({
        key: `notifications:snooze:${id}`,
        label: "延後通知",
        blockedAction: "將提醒延後 1 天",
        button: event.currentTarget,
        execute: () => snoozeNotification(
          id,
          new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        ),
      });
      if (!operation.ok) return;
      showToast("已延後 1 天提醒");
      renderNotifications(root);
    });
    qs("[data-notification-dismiss]", row).addEventListener("click", async (event) => {
      const operation = await notificationOperation({
        key: `notifications:dismiss:${id}`,
        label: "關閉通知",
        blockedAction: "關閉這則通知",
        button: event.currentTarget,
        execute: () => dismissNotification(id),
      });
      if (!operation.ok) return;
      renderNotifications(root);
    });
  });
  qs("[data-read-all]", root)?.addEventListener("click", async (event) => {
    const pending = items.filter((item) => !item.read_at);
    const operation = await notificationOperation({
      key: "notifications:read-all",
      label: "全部標為已讀",
      blockedAction: "將所有通知標為已讀",
      button: event.currentTarget,
      execute: async () => {
        const results = await Promise.all(pending.map((item) => markNotificationRead(item.id)));
        if (results.some((result) => result === false)) return false;
        return results;
      },
    });
    if (!operation.ok) return;
    renderNotifications(root);
  });
}
