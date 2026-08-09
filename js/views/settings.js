import { showToast } from "../components/feedback.js";
import { pageHeader } from "../components/ui.js";
import { updatePreferences } from "../data/durable-actions.js";
import {
  clearResolvedIssues,
  configureDiagnostics,
  diagnosticsSummary,
  reportIssue,
} from "../diagnostics/diagnostics.js";
import { healthSummary, runSystemHealthCheck } from "../diagnostics/health-check.js";
import { runOperation, runStateTransaction } from "../diagnostics/operations.js";
import { buildDiagnosticReport } from "../diagnostics/report.js";
import { APP_METADATA, shortGitCommit } from "../metadata.js?v=19";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { flowdayRuntime } from "../platform/runtime.js";
import {
  AUDIENCE_LABELS,
  CATEGORY_LABELS,
  IMPORTANCE_LABELS,
  SCHOOL_EVENT_CATEGORIES,
  SCHOOL_EVENT_IMPORTANCE,
  SCHOOL_PROFILE,
} from "../school-calendar/constants.js";
import { downloadSchoolCalendarIcs } from "../school-calendar/ics.js";
import { schoolCalendarNotificationCapability } from "../school-calendar/reminders.js";
import {
  getSchoolCalendarState,
  reloadSchoolCalendarData,
  schoolCalendarMetrics,
  updateSchoolCalendarPreferences,
} from "../school-calendar/store.js";
import {
  clearAllData,
  exportSnapshot,
  getState,
  importSnapshot,
  restoreDemoData,
} from "../state.js";
import { html, qs, raw, safeExternalUrl, setHTML } from "../utils/dom.js";
import { localDateKey } from "../utils/date.js";
import { applyTheme } from "../utils/theme.js";

export function renderSettings(root) {
  const { preferences: settings, courses, assignments } = getState();
  const diagnosticStatus = diagnosticsSummary();
  const systemHealth = healthSummary();
  const schoolCalendar = getSchoolCalendarState();
  const schoolMetrics = schoolCalendarMetrics();
  const schoolSourceUrl = safeExternalUrl(schoolCalendar.metadata?.sourcePageUrl);
  const notificationCapability = schoolCalendarNotificationCapability();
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
          <div class="section-heading"><h2>學校與校務行事曆</h2></div>
          <div class="settings-group">
            <div class="settings-row"><span>學校</span><span class="muted">${SCHOOL_PROFILE.schoolName}</span></div>
            <div class="settings-row"><span>學制</span><span class="muted">${SCHOOL_PROFILE.educationSystem}</span></div>
            <div class="settings-row"><span>身分</span><span class="muted">${SCHOOL_PROFILE.identity}</span></div>
            <div class="settings-row"><span>學年度</span><span class="muted">${SCHOOL_PROFILE.academicYear}</span></div>
            <div class="settings-row"><span>官方更新</span><span class="muted">${schoolMetrics.sourceUpdatedAt ?? "尚未載入"}</span></div>
            <div class="settings-row"><span>最近匯入</span><span class="muted">${schoolMetrics.lastImportAt ? schoolMetrics.lastImportAt.slice(0, 10) : "尚未載入"}</span></div>
            <div class="settings-row"><span>事件數量</span><span class="muted">${schoolMetrics.eventCount} 項</span></div>
            <div class="settings-row"><span>已隱藏</span><span class="muted">${schoolMetrics.hiddenEventCount} 項</span></div>
            <div class="settings-row">
              <span>顯示其他學制事件</span>
              <label class="switch">
                <input
                  type="checkbox"
                  data-school-setting="showOtherAudiences"
                  ${schoolCalendar.preferences.showOtherAudiences ? raw("checked") : ""}
                  aria-label="顯示研究所、進修部與 EMBA 等其他學制事件"
                />
                <span class="switch-track"></span>
              </label>
            </div>
            <button class="settings-action" type="button" data-action="view-school-calendar">
              查看校務行事曆
            </button>
            <button class="settings-action" type="button" data-action="export-school-calendar">
              匯出 Apple 行事曆
            </button>
            <button class="settings-action" type="button" data-action="reload-school-calendar">
              重新載入官方資料
            </button>
            <button class="settings-action" type="button" data-action="manage-school-event-types">
              管理事件類型
            </button>
            <button class="settings-action" type="button" data-action="manage-school-reminders">
              管理提醒
            </button>
            ${schoolSourceUrl
              ? raw(html`
                  <a class="settings-action" href="${schoolSourceUrl}" target="_blank" rel="noopener noreferrer">
                    查看官方來源
                  </a>
                `)
              : ""}
          </div>
          <p class="prototype-note">
            預設顯示${SCHOOL_PROFILE.defaultAudiences.map((value) => AUDIENCE_LABELS[value]).join("、")}事件；
            ${notificationCapability.explanation}
          </p>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>系統與診斷</h2></div>
          <div class="settings-group">
            <button class="settings-action diagnostic-settings-action" type="button" data-action="view-diagnostics">
              <span>系統狀態</span>
              <span class="health-status is-${systemHealth.status === "正常" ? "healthy" : systemHealth.status === "發現問題" ? "error" : "warning"}">
                ${systemHealth.status}
              </span>
            </button>
            <button class="settings-action diagnostic-settings-action" type="button" data-action="view-diagnostics">
              <span>已檢查到的問題</span>
              <span class="muted">${diagnosticStatus.unresolved} 項未解決</span>
            </button>
            <button class="settings-action" type="button" data-action="diagnostic-info">
              診斷資訊
            </button>
            <button class="settings-action" type="button" data-action="run-health-check">
              立即執行系統檢查
            </button>
            <div class="settings-row">
              <span>顯示操作錯誤提示</span>
              <label class="switch">
                <input
                  type="checkbox"
                  data-setting="showOperationErrors"
                  ${settings.showOperationErrors ? raw("checked") : ""}
                  aria-label="顯示操作錯誤提示"
                />
                <span class="switch-track"></span>
              </label>
            </div>
            <div class="settings-row">
              <label for="diagnostic-retention">診斷資料保留</label>
              <select id="diagnostic-retention" data-setting="diagnosticRetentionDays" aria-label="診斷資料保留時間">
                ${[7, 30, 90].map((days) => raw(html`
                  <option value="${days}" ${settings.diagnosticRetentionDays === days ? raw("selected") : ""}>
                    ${days} 天
                  </option>
                `))}
              </select>
            </div>
            <button class="settings-action" type="button" data-action="export-diagnostics">
              匯出診斷報告
            </button>
            <button class="settings-action" type="button" data-action="clear-resolved-issues">
              清除已解決問題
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
          <div class="section-heading"><h2>關於 Flowday</h2></div>
          <div class="settings-group">
            <div class="settings-row"><span>版本</span><span class="muted">${APP_METADATA.appVersion}</span></div>
            <div class="settings-row"><span>Build</span><span class="muted">${APP_METADATA.buildId}</span></div>
            <div class="settings-row"><span>提交</span><span class="muted">${shortGitCommit()}</span></div>
            <div class="settings-row"><span>Parser</span><span class="muted">${APP_METADATA.parserVersion}</span></div>
            <div class="settings-row">
              <span>Service Worker</span>
              <span class="muted">${APP_METADATA.serviceWorkerCache}</span>
            </div>
            <div class="settings-row">
              <span>校務 Schema</span>
              <span class="muted">${APP_METADATA.schoolCalendarSchemaVersion}</span>
            </div>
            <div class="settings-row">
              <span>校務資料</span>
              <span class="muted">${APP_METADATA.schoolCalendarDataVersion}</span>
            </div>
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
    radio.addEventListener("change", async () => {
      await updatePreferences({ theme: radio.value });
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
  qs("[data-action='diagnostic-info']", root)?.addEventListener("click", () =>
    navigate("/diagnostics/info"),
  );
  qs("[data-action='view-school-calendar']", root)?.addEventListener("click", () =>
    navigate("/school-calendar"),
  );
  qs("[data-action='export-school-calendar']", root)?.addEventListener("click", exportSchoolCalendar);
  qs("[data-action='reload-school-calendar']", root)?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "重新載入中…";
    const ok = await reloadSchoolCalendarData();
    showToast(ok ? "已重新載入 App 內的官方資料" : "官方資料目前無法重新載入");
    renderSettings(root);
  });
  qs("[data-action='manage-school-event-types']", root)?.addEventListener("click", () =>
    openSchoolEventTypeSettings(root),
  );
  qs("[data-action='manage-school-reminders']", root)?.addEventListener("click", () =>
    openSchoolReminderSettings(root),
  );
  qs("[data-school-setting='showOtherAudiences']", root)?.addEventListener("change", (event) => {
    updateSchoolCalendarPreferences({ showOtherAudiences: event.currentTarget.checked });
    showToast(event.currentTarget.checked ? "已顯示其他學制事件" : "已恢復預設學制篩選");
  });
  qs("[data-action='run-health-check']", root)?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "檢查中…";
    await runSystemHealthCheck({ state: getState(), runtime: flowdayRuntime() });
    showToast("系統檢查已完成");
    renderSettings(root);
  });
  qs("[data-action='export-diagnostics']", root)?.addEventListener("click", exportDiagnosticData);
  qs("[data-action='clear-resolved-issues']", root)?.addEventListener("click", () => {
    const summary = diagnosticsSummary();
    const resolved = summary.total - summary.unresolved;
    if (!resolved) {
      showToast("目前沒有已解決問題");
      return;
    }
    openConfirm({
      title: "清除已解決問題？",
      message: `將移除 ${resolved} 筆已恢復紀錄；未解決與嚴重問題會保留。`,
      confirmLabel: "清除已解決",
      onConfirm: () => {
        const removed = clearResolvedIssues();
        renderSettings(root);
        showToast(`已清除 ${removed} 筆已解決問題`);
      },
    });
  });
  root.querySelectorAll("[data-setting]").forEach((input) => {
    if (input.name === "theme") return;
    input.addEventListener("change", async () => {
      const value = input.type === "checkbox" ? input.checked : input.value;
      const normalizedValue = input.dataset.setting === "diagnosticRetentionDays"
        ? Number(value)
        : value;
      await updatePreferences({ [input.dataset.setting]: normalizedValue });
      if (input.dataset.setting === "diagnosticRetentionDays") {
        configureDiagnostics({ diagnosticRetentionDays: normalizedValue });
      }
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
  const result = runStateTransaction({
    key: "data:export",
    label: "匯出示範備份",
    issueType: "export-failed",
    location: "設定 → 資料",
    blockedAction: "匯出示範備份",
    reason: "瀏覽器無法建立下載檔案",
    recommendation: "資料沒有變更；確認 Safari 允許下載後再試一次。",
    execute: () => {
      const blob = new Blob([JSON.stringify(exportSnapshot(), null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `flowday-backup-${localDateKey()}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
  });
  if (result.ok) showToast("示範備份已匯出");
}

function exportDiagnosticData() {
  const result = runStateTransaction({
    key: "diagnostics:export",
    label: "匯出診斷報告",
    issueType: "export-failed",
    location: "設定 → 系統與診斷",
    blockedAction: "匯出診斷報告",
    reason: "瀏覽器無法建立診斷下載檔案",
    recommendation: "前往診斷資訊頁複製純文字報告，或確認 Safari 允許下載。",
    execute: () => {
      const payload = buildDiagnosticReport({ state: getState(), route: window.location.hash });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `flowday-diagnostics-${localDateKey()}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
  });
  if (result.ok) showToast("診斷報告已匯出");
}

function exportSchoolCalendar() {
  const events = getSchoolCalendarState().events.filter((event) => !event.isHidden);
  try {
    const result = downloadSchoolCalendarIcs(events, {
      filename: "flowday-stust-115-full-year.ics",
    });
    if (result.ok) {
      showToast("已建立 Apple 行事曆檔案");
      return;
    }
    const sheet = openSheet({
      title: "手動儲存 Apple 行事曆",
      body: html`
        <p>目前瀏覽器無法直接下載。請手動選取內容，儲存成 .ics 檔案後以 Apple 行事曆開啟。</p>
        <textarea class="school-ics-fallback" readonly>${result.content}</textarea>
      `,
    });
    qs("textarea", sheet)?.focus();
    reportIssue({
      type: "school-calendar-export",
      location: "設定 → 學校與校務行事曆",
      blockedAction: "直接下載 Apple 行事曆檔案",
      reason: "目前 Safari 環境不支援 Blob 檔案下載",
      recommendation: "使用畫面提供的內容手動儲存成 .ics，或改在 Safari 中操作。",
    });
  } catch (error) {
    reportIssue({
      type: "school-calendar-export",
      location: "設定 → 學校與校務行事曆",
      blockedAction: "匯出 Apple 行事曆",
      reason: "ICS 檔案建立期間發生中斷",
      recommendation: "校務事件不會遺失；請重新嘗試匯出。",
      error,
    });
    showToast("目前無法匯出 Apple 行事曆");
  }
}

function openSchoolEventTypeSettings(root) {
  const calendar = getSchoolCalendarState();
  const hidden = new Set(calendar.preferences.hiddenCategories);
  const sheet = openSheet({
    title: "管理事件類型",
    body: html`
      <div class="school-settings-checklist">
        <p>關閉的類型不會從官方資料刪除，可隨時恢復顯示。</p>
        ${SCHOOL_EVENT_CATEGORIES.map((category) => raw(html`
          <label class="settings-row">
            <span>${CATEGORY_LABELS[category]}</span>
            <input type="checkbox" value="${category}" ${hidden.has(category) ? "" : raw("checked")} />
          </label>
        `))}
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-school-types-cancel>取消</button>
      <button class="button primary" type="button" data-school-types-save>儲存</button>
    `,
  });
  qs("[data-school-types-cancel]", sheet)?.addEventListener("click", () => closeSheet());
  qs("[data-school-types-save]", sheet)?.addEventListener("click", () => {
    const visible = new Set(
      [...sheet.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value),
    );
    updateSchoolCalendarPreferences({
      hiddenCategories: SCHOOL_EVENT_CATEGORIES.filter((category) => !visible.has(category)),
    });
    closeSheet(() => {
      renderSettings(root);
      showToast("校務事件類型已更新");
    });
  });
}

function openSchoolReminderSettings(root) {
  const calendar = getSchoolCalendarState();
  const offsets = [14, 7, 3, 1, 0];
  const sheet = openSheet({
    title: "管理校務提醒",
    body: html`
      <div class="school-reminder-defaults">
        <p>此設定套用到尚未個別調整的事件。App 完全關閉時，請使用 Apple 行事曆的提醒。</p>
        ${SCHOOL_EVENT_IMPORTANCE.map((importance) => raw(html`
          <fieldset data-reminder-importance="${importance}">
            <legend>${IMPORTANCE_LABELS[importance]}</legend>
            <div class="school-reminder-offsets">
              ${offsets.map((offset) => raw(html`
                <label>
                  <input
                    type="checkbox"
                    value="${offset}"
                    ${calendar.preferences.reminderDefaults[importance].includes(offset) ? raw("checked") : ""}
                  />
                  ${offset ? `${offset} 天前` : "當天"}
                </label>
              `))}
            </div>
          </fieldset>
        `))}
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-school-reminders-cancel>取消</button>
      <button class="button primary" type="button" data-school-reminders-save>儲存</button>
    `,
  });
  qs("[data-school-reminders-cancel]", sheet)?.addEventListener("click", () => closeSheet());
  qs("[data-school-reminders-save]", sheet)?.addEventListener("click", () => {
    const reminderDefaults = Object.fromEntries(SCHOOL_EVENT_IMPORTANCE.map((importance) => {
      const fieldset = qs(`[data-reminder-importance="${importance}"]`, sheet);
      return [
        importance,
        [...fieldset.querySelectorAll('input[type="checkbox"]:checked')]
          .map((input) => Number(input.value)),
      ];
    }));
    updateSchoolCalendarPreferences({ reminderDefaults });
    closeSheet(() => {
      renderSettings(root);
      showToast("校務提醒偏好已更新");
    });
  });
}

async function importData(input, root) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const result = await runOperation({
      key: "data:read-import",
      label: "讀取示範備份",
      issueType: "import-failed",
      location: "設定 → 資料",
      blockedAction: "讀取示範備份",
      reason: "備份檔案格式不正確或讀取時間過長",
      recommendation: "原本資料已保留；請選擇有效的 Flowday JSON 備份。",
      timeoutMs: 5000,
      execute: async () => JSON.parse(await file.text()),
    });
    if (!result.ok) return;
    importSnapshot(result.value);
    applyTheme(getState().preferences.theme);
    renderSettings(root);
    showToast("示範備份已匯入");
  } catch (error) {
    reportIssue({
      type: "import-failed",
      location: "設定 → 資料",
      blockedAction: "匯入示範備份",
      reason: "備份檔案格式不正確",
      recommendation: "原本資料已保留；請重新選擇有效的 Flowday JSON 備份。",
      error,
    });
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
          <p>課程與作業只保留在目前記憶體；稱呼、首頁問候、主題與校務事件的已處理、隱藏及提醒狀態會以版本化資料儲存在這台裝置。</p>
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
  qs("[data-name-save]", sheet.parentElement).addEventListener("click", async () => {
    await updatePreferences({ displayName: input.value });
    closeSheet(() => {
      renderSettings(root);
      showToast("稱呼已更新");
    });
  });
}
