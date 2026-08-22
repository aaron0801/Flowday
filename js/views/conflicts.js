import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runOperation } from "../diagnostics/operations.js";
import {
  flowdayRuntime,
  hydrateLegacyStateFromRuntime,
} from "../platform/runtime.js";
import { navigate } from "../router.js";
import { threeWayMerge } from "../sync/sync-engine.js";
import { semanticEntityDifferences } from "../sync/entity-comparison.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function differences(conflict) {
  const local = conflict.localEntity ?? {};
  const cloud = conflict.serverEntity ?? {};
  return semanticEntityDifferences(local, cloud)
    .map((key) => ({
      key,
      local: typeof local[key] === "string" ? local[key] : JSON.stringify(local[key]),
      cloud: typeof cloud[key] === "string" ? cloud[key] : JSON.stringify(cloud[key]),
    }));
}

export async function renderConflicts(root, { signal = null } = {}) {
  const runtime = flowdayRuntime();
  const conflicts = await runtime.local.listConflicts();
  if (signal?.aborted) return;
  setHTML(root, html`
    <div class="page settings-subpage conflicts-page">
      ${backHeader("同步衝突", "/settings/account")}
      <p class="prototype-note">資料已安全保存在這台裝置。只有同一欄位在本機與雲端都被修改時，才需要你選擇；等價的重送與伺服器回音會自動處理。</p>
      ${conflicts.length
        ? raw(html`
            <div class="conflict-list stack">
              ${conflicts.map((conflict) => raw(html`
                <article class="conflict-card card" data-conflict-key="${conflict.key}">
                  <span class="status-badge is-overdue">需要處理</span>
                  <h2>${conflict.localEntity?.title || conflict.localEntity?.name || "同步資料"}</h2>
                  <p>${differences(conflict).length} 個欄位不同</p>
                  <details>
                    <summary>查看差異</summary>
                    <div class="conflict-differences">
                      ${differences(conflict).map((item) => raw(html`
                        <div class="conflict-field">
                          <strong>${item.key}</strong>
                          <p>這台裝置：${item.local ?? "未設定"}</p>
                          <p>雲端：${item.cloud ?? "未設定"}</p>
                        </div>
                      `))}
                    </div>
                  </details>
                  <div class="compact-actions">
                    <button class="button secondary" type="button" data-use-cloud>使用雲端版本</button>
                    <button class="button primary" type="button" data-use-local>保留本機版本</button>
                    ${threeWayMerge(conflict.baseEntity, conflict.localEntity, conflict.serverEntity).canMerge
                      ? raw(html`<button class="button secondary" type="button" data-use-merge>合併不衝突欄位</button>`)
                      : ""}
                  </div>
                </article>
              `))}
            </div>
          `)
        : raw(html`
            <div class="empty-state card">
              <div class="empty-state-content"><h2>沒有同步衝突</h2><p>本機與雲端資料目前一致。</p></div>
            </div>
          `)}
    </div>
  `);
  root.querySelectorAll("[data-conflict-key]").forEach((card) => {
    const resolve = async (strategy) => {
      card.setAttribute("aria-busy", "true");
      card.querySelectorAll("button").forEach((button) => {
        button.disabled = true;
      });
      const operation = await runOperation({
        key: `sync:conflict:${card.dataset.conflictKey}`,
        label: "處理同步衝突",
        location: "設定 → 帳號與同步 → 同步衝突",
        blockedAction: "套用選取的資料版本",
        reason: "衝突選擇尚未安全寫入或同步",
        recommendation: "本機與雲端版本都仍保留；請重新開啟衝突頁後再試。",
        severity: "錯誤",
        routeSensitive: false,
        timeoutMs: 20_000,
        execute: () => runtime.sync.resolveConflict(card.dataset.conflictKey, strategy),
      });
      if (operation.ok && operation.value?.ok) {
        await hydrateLegacyStateFromRuntime();
        showToast("衝突已處理並重新同步");
      } else {
        showToast("衝突選擇已保留，等待下次同步");
      }
      await renderConflicts(root);
    };
    qs("[data-use-cloud]", card).addEventListener("click", () => resolve("cloud"));
    qs("[data-use-local]", card).addEventListener("click", () => resolve("local"));
    qs("[data-use-merge]", card)?.addEventListener("click", () => resolve("merge"));
  });
  if (conflicts.length) {
    const later = document.createElement("button");
    later.className = "button ghost full";
    later.type = "button";
    later.textContent = "稍後處理";
    later.addEventListener("click", () => navigate("/settings/account"));
    root.querySelector(".conflict-list")?.after(later);
  }
}
