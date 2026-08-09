import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { openConfirm } from "../modals/sheet.js";
import {
  emptyTrash,
  listTrash,
  permanentlyDeleteTrashItem,
  restoreTrashItem,
  TRASH_TYPE_LABELS,
} from "../data/trash-service.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

export async function renderTrash(root, { signal = null } = {}) {
  const items = (await listTrash()).filter((item) => (
    TRASH_TYPE_LABELS[item.entityType]
    && !item.hiddenByParent
  ));
  if (signal?.aborted) return;
  setHTML(root, html`
    <div class="page settings-subpage trash-page">
      ${backHeader("垃圾桶", "/settings/data", items.length
        ? raw(html`<button class="text-button danger-text" type="button" data-empty-trash>全部清空</button>`)
        : "")}
      <p class="prototype-note">一般刪除會先保留在這裡。永久刪除需連線確認，避免雲端舊資料重新出現。</p>
      ${items.length
        ? raw(html`
            <div class="trash-list settings-group">
              ${items.map((item) => raw(html`
                <article class="trash-row" data-trash-key="${item.entityType}:${item.entityId}">
                  <div>
                    <strong>${item.title}</strong>
                    <span>${item.typeLabel}・${new Date(item.deletedAt).toLocaleDateString("zh-TW")}</span>
                  </div>
                  <button class="button secondary" type="button" data-trash-restore>復原</button>
                  <button class="button ghost danger-text" type="button" data-trash-delete>永久刪除</button>
                </article>
              `))}
            </div>
          `)
        : raw(html`
            <div class="empty-state card">
              <div class="empty-state-content">
                <h2>垃圾桶是空的</h2>
                <p>刪除的課程、作業、考試、專案項目與提醒會先保留在這裡。</p>
              </div>
            </div>
          `)}
    </div>
  `);
  root.querySelectorAll("[data-trash-key]").forEach((row) => {
    const [entityType, entityId] = row.dataset.trashKey.split(":");
    qs("[data-trash-restore]", row).addEventListener("click", async (event) => {
      const result = await withPendingButton(event.currentTarget, "復原中…", () => runOperation({
        key: `trash:restore:${entityType}:${entityId}`,
        label: "復原垃圾桶資料",
        location: "設定 → 資料 → 垃圾桶",
        blockedAction: `復原「${row.querySelector("strong").textContent}」`,
        reason: "資料目前無法從垃圾桶復原",
        recommendation: "項目仍保留在垃圾桶；請稍後再試一次。",
        execute: () => restoreTrashItem(entityType, entityId),
      }));
      if (result.ok) showToast("資料已復原");
      await renderTrash(root);
    });
    qs("[data-trash-delete]", row).addEventListener("click", () => openConfirm({
      title: `準備永久刪除「${row.querySelector("strong").textContent}」？`,
      message: "下一步仍會再次確認；目前資料尚未刪除。",
      confirmLabel: "繼續確認",
      danger: true,
      onConfirm: () => openConfirm({
        title: `最後確認：永久刪除「${row.querySelector("strong").textContent}」？`,
        message: "永久刪除後無法從 Flowday 或其他裝置復原。",
        confirmLabel: "確認永久刪除",
        danger: true,
        onConfirm: async () => {
          const result = await runOperation({
            key: `trash:delete:${entityType}:${entityId}`,
            label: "永久刪除",
            location: "設定 → 資料 → 垃圾桶",
            blockedAction: `永久刪除「${row.querySelector("strong").textContent}」`,
            reason: "雲端尚未確認永久刪除",
            recommendation: "項目仍保留在垃圾桶；請保持連線並稍後再試。",
            severity: "嚴重",
            timeoutMs: 20_000,
            execute: () => permanentlyDeleteTrashItem(entityType, entityId),
          });
          if (result.ok) showToast("已永久刪除");
          await renderTrash(root);
        },
      }),
    }));
  });
  qs("[data-empty-trash]", root)?.addEventListener("click", () => openConfirm({
    title: `準備清空垃圾桶內 ${items.length} 項資料？`,
    message: "下一步仍會再次確認；離線時 Flowday 不會執行這項操作。",
    confirmLabel: "繼續確認",
    danger: true,
    onConfirm: () => openConfirm({
      title: `最後確認：永久刪除 ${items.length} 項資料？`,
      message: "所有項目都無法復原，且會依序等待雲端確認。",
      confirmLabel: "確認全部永久刪除",
      danger: true,
      onConfirm: async () => {
        const result = await runOperation({
          key: "trash:empty",
          label: "清空垃圾桶",
          location: "設定 → 資料 → 垃圾桶",
          blockedAction: "永久刪除垃圾桶全部資料",
          reason: "部分或全部項目尚未完成雲端刪除",
          recommendation: "尚未刪除的項目會繼續留在垃圾桶；請稍後重新檢查。",
          severity: "嚴重",
          timeoutMs: 30_000,
          execute: () => emptyTrash(),
        });
        if (result.ok) showToast("垃圾桶已清空");
        await renderTrash(root);
      },
    }),
  }));
}
