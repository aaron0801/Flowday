import { showToast } from "../components/feedback.js";
import { pageHeader } from "../components/ui.js";
import { diagnosticsSummary } from "../diagnostics/diagnostics.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import {
  clearAllData,
  exportSnapshot,
  getState,
  importSnapshot,
  restoreDemoData,
  updatePreferences,
  updateSetting,
} from "../state.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { localDateKey } from "../utils/date.js";
import { applyTheme } from "../utils/theme.js";

export function renderSettings(root) {
  const { preferences: settings, courses, assignments } = getState();
  const diagnosticStatus = diagnosticsSummary();
  setHTML(
    root,
    html`
      <div class="page settings-page">
        ${pageHeader({ title: "設定" })}

        <section class="page-section">
          <div class="section-heading"><h2>個人化</h2></div>
          <div class="settings-group">
            <button class="settings-action settings-value-action" type="button" data-action="edit-display-name">
              <span>稱呼</span>
              <span class="muted">${settings.displayName || "未設定"}</span>
            </button>
            <div class="settings-row">
              <span>首頁問候</span>
              <label class="switch">
                <input
                  type="checkbox"
                  data-setting="greetingEnabled"
                  ${settings.greetingEnabled ? raw("checked") : ""}
                  aria-label="首頁問候"
                />
                <span class="switch-track"></span>
              </label>
            </div>
          </div>
          <p class="prototype-note">稱呼、首頁問候、主題、顯示模式、排序、篩選保留與置頂會保留在這台裝置。</p>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>顯示</h2></div>
          <div class="settings-group">
            <div class="settings-row" style="display: block; padding-block: var(--space-3)">
              <div class="segmented" role="radiogroup" aria-label="顯示模式">
                ${[
                  ["auto", "自動"],
                  ["light", "淺色"],
                  ["dark", "深色"],
                ].map(([value, label]) => raw(html`
                  <label>
                    <input type="radio" name="theme" value="${value}" ${settings.theme === value ? raw("checked") : ""} />
                    ${label}
                  </label>
                `))}
              </div>
            </div>
          </div>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>作業顯示</h2></div>
          <div class="settings-group">
            <div class="settings-row settings-choice-row">
              <span>預設作業顯示</span>
              <div class="segmented compact-segmented view-mode-setting" role="radiogroup" aria-label="預設作業顯示">
                <label>
                  <input type="radio" name="assignmentViewMode" value="detailed" data-setting="assignmentViewMode" ${settings.assignmentViewMode === "detailed" ? raw("checked") : ""} />
                  詳細
                </label>
                <label>
                  <input type="radio" name="assignmentViewMode" value="compact" data-setting="assignmentViewMode" ${settings.assignmentViewMode === "compact" ? raw("checked") : ""} />
                  緊湊
                </label>
              </div>
            </div>
            <div class="settings-row settings-choice-row">
              <span>預設課程顯示</span>
              <div class="segmented compact-segmented view-mode-setting" role="radiogroup" aria-label="預設課程顯示">
                <label>
                  <input type="radio" name="courseViewMode" value="detailed" data-setting="courseViewMode" ${settings.courseViewMode === "detailed" ? raw("checked") : ""} />
                  詳細
                </label>
                <label>
                  <input type="radio" name="courseViewMode" value="compact" data-setting="courseViewMode" ${settings.courseViewMode === "compact" ? raw("checked") : ""} />
                  緊湊
                </label>
              </div>
            </div>
            <div class="settings-row">
              <span>離開作業頁後保留篩選</span>
              <label class="switch">
                <input
                  type="checkbox"
                  data-setting="preserveAssignmentFilters"
                  ${settings.preserveAssignmentFilters ? raw("checked") : ""}
                  aria-label="離開作業頁後保留篩選"
                />
                <span class="switch-track"></span>
              </label>
            </div>
            <button class="settings-action" type="button" data-action="view-completed-assignments">
              已完成作業
            </button>
          </div>
          <p class="prototype-note">顯示模式與排序永遠保留；開啟篩選保留後，返回作業頁會恢復狀態與進階條件，搜尋文字仍會清除。</p>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>偏好</h2></div>
          <div class="settings-group">
            <div class="settings-row">
              <label for="default-deadline">預設截止時間</label>
              <input id="default-deadline" type="time" value="${settings.defaultDeadline}" data-setting="defaultDeadline" />
            </div>
            <div class="settings-row">
              <span>一週開始日</span>
              <div class="segmented compact-segmented" role="radiogroup" aria-label="一週開始日">
                <label>
                  <input type="radio" name="weekStart" value="monday" data-setting="weekStart" ${settings.weekStart === "monday" ? raw("checked") : ""} />
                  一
                </label>
                <label>
                  <input type="radio" name="weekStart" value="sunday" data-setting="weekStart" ${settings.weekStart === "sunday" ? raw("checked") : ""} />
                  日
                </label>
              </div>
            </div>
          </div>
          <p class="prototype-note">截止時間與一週開始日仍只保留在本次開啟期間。</p>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>系統與診斷</h2></div>
          <div class="settings-group">
            <button class="settings-action diagnostic-settings-action" type="button" data-action="view-diagnostics">
              <span>系統狀態</span>
              <span class="muted">${diagnosticStatus.status}</span>
            </button>
            <button class="settings-action diagnostic-settings-action" type="button" data-action="view-diagnostics">
              <span>已檢查到的問題</span>
              <span class="muted">${diagnosticStatus.unresolved} 項未解決</span>
            </button>
          </div>
          <p class="prototype-note">操作失敗與系統異常會以可理解的方式保存在這台裝置。</p>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>資料</h2><span class="status-badge">原型</span></div>
          <div class="settings-group">
            <button class="settings-action" type="button" data-action="export-data">
              匯出示範備份
            </button>
            <button class="settings-action" type="button" data-action="import-data">
              匯入示範備份
            </button>
            <input type="file" accept="application/json,.json" hidden data-import-file />
            <button class="settings-action danger-text" type="button" data-action="clear-data">
              清除全部示範資料
            </button>
            ${!courses.length && !assignments.length
              ? raw(html`<button class="settings-action" type="button" data-action="restore-demo">恢復示範資料</button>`)
              : ""}
          </div>
          <p class="prototype-note">匯入、匯出與清除只作用於目前的記憶體資料，不會寫入雲端。</p>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>關於</h2></div>
          <div class="settings-group">
            <div class="settings-row"><span>Flowday</span><span class="muted">版本 0.1.4</span></div>
            <div class="settings-row"><span>作業資料</span><span class="muted">本次開啟期間</span></div>
            <button class="settings-action" type="button" data-action="privacy">隱私說明</button>
          </div>
        </section>
      </div>
    `,
  );
  bindSettings(root);
}

function bindSettings(root) {
  root.querySelectorAll('input[name="theme"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      updateSetting("theme", radio.value);
      applyTheme(radio.value);
      showToast("顯示模式已更新");
    });
  });
  qs("[data-action='edit-display-name']", root)?.addEventListener("click", () => openDisplayName(root));
  qs("[data-action='view-completed-assignments']", root)?.addEventListener("click", () =>
    navigate("/assignments/completed"),
  );
  root.querySelectorAll("[data-action='view-diagnostics']").forEach((button) => {
    button.addEventListener("click", () => navigate("/diagnostics"));
  });
  root.querySelectorAll("[data-setting]").forEach((input) => {
    if (input.name === "theme") return;
    input.addEventListener("change", () => {
      const value = input.type === "checkbox" ? input.checked : input.value;
      updateSetting(input.dataset.setting, value);
      showToast("偏好已更新");
    });
  });
  qs("[data-action='export-data']", root)?.addEventListener("click", exportData);
  const fileInput = qs("[data-import-file]", root);
  qs("[data-action='import-data']", root)?.addEventListener("click", () => fileInput.click());
  fileInput?.addEventListener("change", () => importData(fileInput, root));
  qs("[data-action='clear-data']", root)?.addEventListener("click", () => {
    openConfirm({
      title: "清除全部示範資料？",
      message: "目前課程與作業會從這次原型工作階段移除。你仍可在設定頁恢復預設示範資料。",
      confirmLabel: "清除資料",
      danger: true,
      onConfirm: () => {
        clearAllData();
        renderSettings(root);
        showToast("示範資料已清除");
      },
    });
  });
  qs("[data-action='restore-demo']", root)?.addEventListener("click", () => {
    restoreDemoData();
    renderSettings(root);
    showToast("示範資料已恢復");
  });
  qs("[data-action='privacy']", root)?.addEventListener("click", openPrivacy);
}

function exportData() {
  const blob = new Blob([JSON.stringify(exportSnapshot(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `flowday-backup-${localDateKey()}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("示範備份已匯出");
}

async function importData(input, root) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const snapshot = JSON.parse(await file.text());
    importSnapshot(snapshot);
    applyTheme(getState().preferences.theme);
    renderSettings(root);
    showToast("示範備份已匯入");
  } catch {
    showToast("匯入失敗：請選擇有效的 Flowday JSON 備份");
  } finally {
    input.value = "";
  }
}

function openPrivacy() {
  const sheet = openSheet({
    title: "隱私說明",
    body: html`
      <div class="stack-lg">
        <div>
          <h3>第一階段原型</h3>
          <p>Flowday 目前不包含登入、分析工具、廣告或雲端服務。</p>
        </div>
        <div>
          <h3>資料範圍</h3>
          <p>課程與作業只保留在目前記憶體；稱呼、首頁問候與主題會以版本化偏好儲存在這台裝置。</p>
        </div>
        <div>
          <h3>外部連結</h3>
          <p>作業資源會在新分頁開啟。離開 Flowday 後，將適用該網站自己的隱私規則。</p>
        </div>
      </div>
    `,
    footer: html`<button class="button primary full" type="button" data-privacy-close>知道了</button>`,
  });
  qs("[data-privacy-close]", sheet.parentElement).addEventListener("click", () => closeSheet());
}

function openDisplayName(root) {
  const current = getState().preferences.displayName;
  const sheet = openSheet({
    title: "編輯稱呼",
    body: html`
      <div class="field">
        <label for="display-name">你希望 Flowday 怎麼稱呼你？</label>
        <input id="display-name" value="${current}" maxlength="20" autocomplete="name" autofocus />
        <span class="muted">最多 20 個字；留空時只顯示問候文字。</span>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-name-cancel>取消</button>
      <button class="button primary" type="button" data-name-save>儲存</button>
    `,
  });
  const input = qs("#display-name", sheet);
  qs("[data-name-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  qs("[data-name-save]", sheet.parentElement).addEventListener("click", () => {
    updatePreferences({ displayName: input.value });
    closeSheet(() => {
      renderSettings(root);
      showToast("稱呼已更新");
    });
  });
}
