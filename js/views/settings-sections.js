import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { updatePreferences } from "../data/durable-actions.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { APP_METADATA, shortGitCommit } from "../metadata.js?v=18";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import {
  notificationRules,
  saveNotificationRules,
} from "../notifications/service.js";
import { flowdayRuntime } from "../platform/runtime.js";
import {
  CATEGORY_LABELS,
  DEFAULT_REMINDER_PRESETS,
  IMPORTANCE_LABELS,
  SCHOOL_EVENT_CATEGORIES,
  SCHOOL_EVENT_IMPORTANCE,
} from "../school-calendar/constants.js";
import { updateSchoolPreferencesDurable } from "../school-calendar/durable-store.js";
import {
  getSchoolCalendarState,
  reloadSchoolCalendarData,
  schoolCalendarMetrics,
} from "../school-calendar/store.js";
import { getState } from "../state.js";
import { applyTheme } from "../utils/theme.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function page(root, title, content) {
  setHTML(root, html`
    <div class="page settings-subpage">
      ${backHeader(title, "/settings")}
      ${content}
    </div>
  `);
}

const SCHOOL_CATEGORY_GROUPS = Object.freeze([
  ["學期與開學", ["semester", "class-start"]],
  ["選課與註冊", ["course-selection", "registration", "add-drop"]],
  ["考試", ["examination"]],
  ["申請期限", ["application-deadline"]],
  ["放假", ["holiday"]],
  ["校務活動", ["school-event", "other"]],
  ["畢業", ["graduation"]],
]);

function askDiscardChanges(onDiscard) {
  openConfirm({
    title: "放棄尚未儲存的設定？",
    message: "目前的變更尚未套用。",
    confirmLabel: "放棄",
    danger: true,
    onConfirm: onDiscard,
  });
}

function openSchoolEventTypeSettings(root) {
  const calendar = getSchoolCalendarState();
  const hidden = new Set(calendar.preferences.hiddenCategories);
  let dirty = false;
  let sheet;
  const closeOrConfirm = () => {
    if (!dirty) {
      closeSheet();
      return;
    }
    askDiscardChanges(() => closeSheet());
  };
  sheet = openSheet({
    title: "管理事件類型",
    className: "school-type-sheet",
    onRequestClose: closeOrConfirm,
    body: html`
      <p class="prototype-note">關閉只會停止顯示，不會刪除官方資料。</p>
      <div class="school-type-toolbar">
        <button class="text-button" type="button" data-types-all>全部開啟</button>
        <button class="text-button" type="button" data-types-common>只顯示常用</button>
        <button class="text-button" type="button" data-types-default>恢復預設</button>
      </div>
      <div class="school-type-groups">
        ${SCHOOL_CATEGORY_GROUPS.map(([label, categories]) => raw(html`
          <fieldset>
            <legend>${label}</legend>
            <div class="settings-group">
              ${categories.map((category) => raw(html`
                <label class="settings-row">
                  <span>${CATEGORY_LABELS[category]}<small>${calendar.events.filter((event) => event.category === category).length} 項</small></span>
                  <span class="switch">
                    <input type="checkbox" value="${category}" ${hidden.has(category) ? "" : raw("checked")} />
                    <span class="switch-track"></span>
                  </span>
                </label>
              `))}
            </div>
          </fieldset>
        `))}
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-types-cancel>取消</button>
      <button class="button primary" type="button" data-types-save disabled>儲存</button>
    `,
  });
  const markDirty = () => {
    dirty = true;
    qs("[data-types-save]", sheet).disabled = false;
  };
  sheet.querySelectorAll('input[type="checkbox"]').forEach((input) =>
    input.addEventListener("change", markDirty));
  qs("[data-types-all]", sheet).addEventListener("click", () => {
    sheet.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      input.checked = true;
    });
    markDirty();
  });
  qs("[data-types-common]", sheet).addEventListener("click", () => {
    const common = new Set(["semester", "class-start", "course-selection", "registration", "add-drop", "examination", "application-deadline", "holiday"]);
    sheet.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      input.checked = common.has(input.value);
    });
    markDirty();
  });
  qs("[data-types-default]", sheet).addEventListener("click", () => {
    sheet.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      input.checked = true;
    });
    markDirty();
  });
  qs("[data-types-cancel]", sheet).addEventListener("click", closeOrConfirm);
  qs("[data-types-save]", sheet).addEventListener("click", async (event) => {
    const visible = new Set(
      [...sheet.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value),
    );
    const result = await withPendingButton(event.currentTarget, "儲存中…", () => runOperation({
      key: "school-calendar:category-preferences",
      label: "儲存校務事件類型",
      location: "設定 → 校務行事曆 → 管理事件類型",
      blockedAction: "儲存要顯示的事件類型",
      reason: "事件類型偏好目前無法安全寫入",
      recommendation: "目前勾選內容仍保留在畫面上；請稍後再試。",
      routeSensitive: false,
      execute: () => updateSchoolPreferencesDurable({
        hiddenCategories: SCHOOL_EVENT_CATEGORIES.filter((category) => !visible.has(category)),
      }),
    }));
    if (!result.ok) return;
    dirty = false;
    closeSheet(() => {
      showToast("校務事件類型已更新");
      renderSchoolCalendarSettings(root);
    });
  });
}

function openSchoolReminderSettings(root) {
  const calendar = getSchoolCalendarState();
  const offsets = [14, 7, 3, 1, 0];
  let dirty = false;
  let sheet;
  const closeOrConfirm = () => {
    if (!dirty) {
      closeSheet();
      return;
    }
    askDiscardChanges(() => closeSheet());
  };
  sheet = openSheet({
    title: "管理校務提醒",
    className: "school-reminder-settings-sheet",
    onRequestClose: closeOrConfirm,
    body: html`
      <p class="prototype-note">App 完全關閉時不保證背景推播；可使用 Apple 行事曆的 VALARM 提醒。</p>
      <div class="school-reminder-defaults">
        ${SCHOOL_EVENT_IMPORTANCE.map((importance, index) => raw(html`
          <details data-reminder-importance="${importance}" ${index === 0 ? raw("open") : ""}>
            <summary>
              <span>${IMPORTANCE_LABELS[importance]}</span>
              <span data-reminder-summary>${calendar.preferences.reminderDefaults[importance].length} 次提醒</span>
            </summary>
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
          </details>
        `))}
      </div>
      <button class="text-button" type="button" data-reminders-default>恢復預設</button>
    `,
    footer: html`
      <button class="button secondary" type="button" data-reminders-cancel>取消</button>
      <button class="button primary" type="button" data-reminders-save disabled>儲存</button>
    `,
  });
  const refresh = () => {
    dirty = true;
    qs("[data-reminders-save]", sheet).disabled = false;
    SCHOOL_EVENT_IMPORTANCE.forEach((importance) => {
      const block = qs(`[data-reminder-importance="${importance}"]`, sheet);
      qs("[data-reminder-summary]", block).textContent =
        `${block.querySelectorAll('input:checked').length} 次提醒`;
    });
  };
  sheet.querySelectorAll('input[type="checkbox"]').forEach((input) =>
    input.addEventListener("change", refresh));
  qs("[data-reminders-default]", sheet).addEventListener("click", () => {
    SCHOOL_EVENT_IMPORTANCE.forEach((importance) => {
      const block = qs(`[data-reminder-importance="${importance}"]`, sheet);
      block.querySelectorAll('input[type="checkbox"]').forEach((input) => {
        input.checked = DEFAULT_REMINDER_PRESETS[importance].includes(Number(input.value));
      });
    });
    refresh();
  });
  qs("[data-reminders-cancel]", sheet).addEventListener("click", closeOrConfirm);
  qs("[data-reminders-save]", sheet).addEventListener("click", async (event) => {
    const reminderDefaults = Object.fromEntries(SCHOOL_EVENT_IMPORTANCE.map((importance) => {
      const block = qs(`[data-reminder-importance="${importance}"]`, sheet);
      return [
        importance,
        [...block.querySelectorAll('input[type="checkbox"]:checked')]
          .map((input) => Number(input.value)),
      ];
    }));
    const result = await withPendingButton(event.currentTarget, "儲存中…", () => runOperation({
      key: "school-calendar:reminder-preferences",
      label: "儲存校務提醒",
      location: "設定 → 校務行事曆 → 管理提醒",
      blockedAction: "儲存校務提醒時間",
      reason: "校務提醒偏好目前無法安全寫入",
      recommendation: "目前勾選內容仍保留在畫面上；請稍後再試。",
      routeSensitive: false,
      execute: () => updateSchoolPreferencesDurable({ reminderDefaults }),
    }));
    if (!result.ok) return;
    dirty = false;
    closeSheet(() => {
      showToast("校務提醒偏好已更新");
      renderSchoolCalendarSettings(root);
    });
  });
}

export function renderPersonalizationSettings(root) {
  const preferences = getState().preferences;
  page(root, "個人化", raw(html`
    <section class="page-section">
      <div class="settings-group">
        <label class="settings-field">
          <span>稱呼</span>
          <input name="displayName" value="${preferences.displayName}" maxlength="20" autocomplete="name" />
        </label>
        <label class="settings-row">
          <span>首頁問候</span>
          <span class="switch">
            <input type="checkbox" name="greetingEnabled" ${preferences.greetingEnabled ? raw("checked") : ""} />
            <span class="switch-track"></span>
          </span>
        </label>
      </div>
      <button class="button primary full settings-save-button" type="button" data-save-personalization>儲存</button>
    </section>
  `));
  qs("[data-save-personalization]", root).addEventListener("click", async () => {
    const result = await runOperation({
      key: "preferences:personalization",
      label: "儲存個人化設定",
      location: "設定 → 個人化",
      blockedAction: "儲存稱呼與首頁問候",
      recommendation: "原本設定仍保留；目前輸入不會被清除。",
      execute: () => updatePreferences({
        displayName: qs("[name='displayName']", root).value,
        greetingEnabled: qs("[name='greetingEnabled']", root).checked,
      }),
    });
    if (result.ok) showToast("個人化設定已儲存");
  });
}

export function renderDisplaySettings(root) {
  const preferences = getState().preferences;
  page(root, "顯示與作業", raw(html`
    <section class="page-section">
      <div class="section-heading"><h2>外觀</h2></div>
      <div class="settings-group">
        <div class="settings-choice-block">
          <span>主題</span>
          <div class="segmented" role="radiogroup" aria-label="主題">
            ${[["auto", "自動"], ["light", "淺色"], ["dark", "深色"]].map(([value, label]) => raw(html`
              <label><input type="radio" name="theme" value="${value}" ${preferences.theme === value ? raw("checked") : ""} />${label}</label>
            `))}
          </div>
        </div>
      </div>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>作業與課程</h2></div>
      <div class="settings-group">
        <div class="settings-choice-block">
          <span>作業顯示</span>
          <div class="segmented" role="radiogroup" aria-label="作業顯示">
            <label><input type="radio" name="assignmentViewMode" value="detailed" ${preferences.assignmentViewMode === "detailed" ? raw("checked") : ""} />詳細</label>
            <label><input type="radio" name="assignmentViewMode" value="compact" ${preferences.assignmentViewMode === "compact" ? raw("checked") : ""} />緊湊</label>
          </div>
        </div>
        <div class="settings-choice-block">
          <span>課程顯示</span>
          <div class="segmented" role="radiogroup" aria-label="課程顯示">
            <label><input type="radio" name="courseViewMode" value="detailed" ${preferences.courseViewMode === "detailed" ? raw("checked") : ""} />詳細</label>
            <label><input type="radio" name="courseViewMode" value="compact" ${preferences.courseViewMode === "compact" ? raw("checked") : ""} />緊湊</label>
          </div>
        </div>
        <label class="settings-row">
          <span>離開作業頁後保留篩選</span>
          <span class="switch">
            <input type="checkbox" name="preserveAssignmentFilters" ${preferences.preserveAssignmentFilters ? raw("checked") : ""} />
            <span class="switch-track"></span>
          </span>
        </label>
      </div>
    </section>
  `));
  root.querySelectorAll("input").forEach((input) => {
    input.addEventListener("change", async () => {
      const value = input.type === "checkbox" ? input.checked : input.value;
      const result = await runOperation({
        key: `preferences:display:${input.name}`,
        label: "更新顯示偏好",
        location: "設定 → 顯示與作業",
        blockedAction: "儲存顯示偏好",
        recommendation: "原本顯示設定仍保留；請稍後再試。",
        execute: () => updatePreferences({ [input.name]: value }),
      });
      if (!result.ok) {
        renderDisplaySettings(root);
        return;
      }
      if (input.name === "theme") applyTheme(value);
      showToast("顯示偏好已更新");
    });
  });
}

export function renderNotificationSettings(root) {
  const assignmentRules = notificationRules("assignments");
  const quietHours = assignmentRules.quietHours;
  page(root, "通知與提醒", raw(html`
    <section class="status-summary card">
      <strong>App 內提醒已啟用</strong>
      <p>Flowday 會在 App 啟動、回到前景及跨日時檢查提醒。</p>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>作業提醒</h2></div>
      <form class="settings-group notification-rule-form" data-notification-rules>
        <label class="settings-row">
          <span>App 內作業提醒</span>
          <span class="switch">
            <input type="checkbox" name="enabled" ${assignmentRules.enabled ? raw("checked") : ""} />
            <span class="switch-track"></span>
          </span>
        </label>
        <fieldset class="notification-offsets">
          <legend>提醒時間</legend>
          ${[7, 3, 1, 0].map((offset) => raw(html`
            <label>
              <input type="checkbox" name="offset" value="${offset}" ${assignmentRules.offsets.includes(offset) ? raw("checked") : ""} />
              <span>${offset ? `${offset} 天前` : "當天"}</span>
            </label>
          `))}
        </fieldset>
        <div class="settings-choice-block">
          <span>勿擾時間</span>
          <div class="quiet-hours-grid">
            <label><span>開始</span><input type="time" name="quietStart" value="${quietHours.start ?? "22:00"}" /></label>
            <label><span>結束</span><input type="time" name="quietEnd" value="${quietHours.end ?? "08:00"}" /></label>
          </div>
          <small>勿擾期間不彈出 App 內提醒；下次回到 App 時會再檢查。</small>
        </div>
        <button class="button primary full" type="submit" data-save-notification-rules>儲存提醒設定</button>
      </form>
    </section>
    <section class="page-section">
      <div class="settings-group">
        <a class="settings-action" href="#/notifications"><span>通知中心</span><span>›</span></a>
        <a class="settings-action" href="#/settings/school-calendar"><span>校務提醒規則</span><span>›</span></a>
        <div class="settings-row"><span>背景 Web Push</span><strong>尚未啟用</strong></div>
        <div class="settings-row"><span>Apple 行事曆</span><span>可匯出提醒</span></div>
      </div>
    </section>
    <p class="diagnostics-privacy-note">未提供 VAPID 私鑰與排程服務，因此 App 完全關閉時不宣稱可準時推播。iPhone 可使用 Apple 行事曆提醒。</p>
  `));
  qs("[data-notification-rules]", root).addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = qs("[data-save-notification-rules]", form);
    const values = new FormData(form);
    const quiet = {
      start: String(values.get("quietStart") || "22:00"),
      end: String(values.get("quietEnd") || "08:00"),
    };
    const offsets = values.getAll("offset").map(Number).sort((a, b) => b - a);
    const result = await withPendingButton(button, "儲存中…", () => runOperation({
      key: "notifications:rules",
      label: "儲存提醒設定",
      location: "設定 → 通知與提醒",
      blockedAction: "儲存作業提醒與勿擾時間",
      reason: "提醒設定目前無法寫入本機資料",
      recommendation: "原本的提醒設定仍保留；請稍後再試。",
      execute: () => Promise.all([
        saveNotificationRules("assignments", {
          enabled: values.get("enabled") === "on",
          offsets,
          quietHours: quiet,
        }),
        saveNotificationRules("school", {
          ...notificationRules("school"),
          quietHours: quiet,
        }),
      ]),
    }));
    if (result.ok) showToast("提醒與勿擾時間已儲存");
    renderNotificationSettings(root);
  });
}

export function renderSchoolCalendarSettings(root) {
  const calendar = getSchoolCalendarState();
  const metrics = schoolCalendarMetrics();
  page(root, "校務行事曆", raw(html`
    <section class="page-section">
      <div class="settings-group">
        <div class="settings-row"><span>學校</span><strong>南臺科技大學</strong></div>
        <div class="settings-row"><span>學年度</span><span>${calendar.metadata?.academicYear ?? "尚未載入"}</span></div>
        <div class="settings-row"><span>官方更新</span><span>${calendar.metadata?.sourceUpdatedAt ?? "尚未載入"}</span></div>
        <div class="settings-row"><span>事件</span><span>${metrics.eventCount ?? 0} 項</span></div>
        <a class="settings-action" href="#/school-calendar"><span>查看校務行事曆</span><span>›</span></a>
        <a class="settings-action" href="#/school-calendar/hidden"><span>管理事件狀態</span><span>›</span></a>
        <a class="settings-action" href="#/school-calendar/export"><span>匯出 Apple 行事曆</span><span>›</span></a>
        <button class="settings-action" type="button" data-manage-school-types><span>管理事件類型</span><span>›</span></button>
        <button class="settings-action" type="button" data-manage-school-reminders><span>管理提醒</span><span>›</span></button>
        <button class="settings-action" type="button" data-reload-school-data><span>重新載入內建官方資料</span><span>›</span></button>
      </div>
    </section>
    <p class="prototype-note">「重新載入」只會使用 App 內經核對的官方資料，不會在執行階段爬取校方網站。</p>
  `));
  qs("[data-manage-school-types]", root).addEventListener("click", () =>
    openSchoolEventTypeSettings(root));
  qs("[data-manage-school-reminders]", root).addEventListener("click", () =>
    openSchoolReminderSettings(root));
  qs("[data-reload-school-data]", root).addEventListener("click", async (event) => {
    const result = await withPendingButton(event.currentTarget, "重新載入中…", () => runOperation({
      key: "school-calendar:reload-bundled-data",
      label: "重新載入內建官方資料",
      location: "設定 → 校務行事曆",
      blockedAction: "重新載入已核對的校務行事曆資料",
      reason: "內建官方資料目前無法完成載入或驗證",
      recommendation: "既有校務事件仍保留；請稍後再試。",
      routeSensitive: false,
      execute: async () => {
        const ok = await reloadSchoolCalendarData();
        if (!ok) throw new Error("Bundled school calendar reload failed");
        return true;
      },
    }));
    showToast(result.ok ? "已重新載入內建官方資料" : "內建官方資料目前無法載入");
    renderSchoolCalendarSettings(root);
  });
}

export function renderSystemSettings(root) {
  const runtime = flowdayRuntime();
  page(root, "系統與診斷", raw(html`
    <section class="page-section">
      <div class="settings-group">
        <div class="settings-row"><span>本機資料</span><strong>${runtime?.repository ? "正常" : "需要注意"}</strong></div>
        <div class="settings-row"><span>同步</span><strong>${runtime?.sync?.state?.().status ?? "離線／未啟用"}</strong></div>
        <a class="settings-action" href="#/diagnostics"><span>問題紀錄</span><span>›</span></a>
        <a class="settings-action" href="#/diagnostics/info"><span>技術資訊</span><span>›</span></a>
        <a class="settings-action" href="#/safe-mode"><span>安全模式與恢復工具</span><span>›</span></a>
      </div>
    </section>
  `));
}

export function renderAboutSettings(root) {
  page(root, "關於 Flowday", raw(html`
    <section class="about-flowday card">
      <img src="./icons/flowday-icon-192.png" alt="" width="72" height="72" />
      <h1>Flowday</h1>
      <p>iPhone-first 的作業、課程與校務安排工具。</p>
    </section>
    <section class="page-section">
      <div class="settings-group">
        <div class="settings-row"><span>版本</span><strong>${APP_METADATA.appVersion}</strong></div>
        <div class="settings-row"><span>Build</span><span>${APP_METADATA.buildId}</span></div>
        <div class="settings-row"><span>提交</span><span>${shortGitCommit()}</span></div>
        <div class="settings-row"><span>Parser</span><span>${APP_METADATA.parserVersion}</span></div>
        <div class="settings-row"><span>Service Worker</span><span>${APP_METADATA.serviceWorkerCache}</span></div>
      </div>
    </section>
  `));
}
