import { showToast } from "../components/feedback.js";
import { backHeader, bindSettingsPickerRows, settingsPickerRow } from "../components/ui.js";
import { updatePreferences } from "../data/durable-actions.js";
import {
  healthSummary,
  runQuickHealthCheck,
  runSystemHealthCheck,
} from "../diagnostics/health-check.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { APP_METADATA, shortGitCommit } from "../metadata.js?v=20";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import {
  notificationRules,
  saveNotificationRules,
} from "../notifications/service.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { realtimeStatusLabel, syncStatusLabel } from "../sync/sync-presentation.js";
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
import { applyDisplayPreferences } from "../utils/theme.js";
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

const HOME_MODULE_OPTIONS = Object.freeze([
  ["brief", "今日摘要"],
  ["preclass", "下一堂課準備"],
  ["focus", "現在最重要"],
  ["today", "今天安排"],
  ["tomorrow", "明天安排"],
  ["schoolReminders", "校務提醒"],
  ["overdue", "逾期摘要"],
  ["upcoming", "即將到期"],
  ["weekImportant", "本週重要事項"],
]);

function collectAliasRows(root) {
  return [...root.querySelectorAll("[data-course-alias-row]")].map((row) => ({
    alias: qs("[name='courseAlias']", row)?.value ?? "",
    courseId: qs("[name='courseAliasTarget']", row)?.value ?? "",
  }));
}

function collectRuleRows(root) {
  return [...root.querySelectorAll("[data-parser-rule-row]")].map((row) => ({
    trigger: qs("[name='parserRuleTrigger']", row)?.value ?? "",
    instruction: qs("[name='parserRuleInstruction']", row)?.value ?? "",
  }));
}

function aliasRowsMarkup(aliases, courses) {
  if (!aliases.length) return html`<p class="settings-inline-empty">尚未設定課程別名。</p>`;
  return html`${aliases.map((entry, index) => raw(html`
    <div class="settings-editable-row" data-course-alias-row>
      <label class="field">
        <span>別名</span>
        <input name="courseAlias" value="${entry.alias}" maxlength="40" placeholder="例如：視傳" />
      </label>
      <label class="field">
        <span>對應課程</span>
        <select name="courseAliasTarget" aria-label="${entry.alias || `第 ${index + 1} 個別名`}對應課程">
          <option value="">選擇課程</option>
          ${courses.map((course) => raw(html`
            <option value="${course.id}" ${course.id === entry.courseId ? raw("selected") : ""}>${course.name}</option>
          `))}
          ${entry.courseId && !courses.some((course) => course.id === entry.courseId)
            ? raw(html`<option value="${entry.courseId}" selected>已移除的課程</option>`)
            : ""}
        </select>
      </label>
      <button class="icon-button subtle" type="button" data-remove-course-alias="${index}" aria-label="移除${entry.alias || `第 ${index + 1} 個`}課程別名">×</button>
    </div>
  `))}`;
}

function ruleRowsMarkup(rules) {
  if (!rules.length) return html`<p class="settings-inline-empty">尚未設定 Parser 個人規則。</p>`;
  return html`${rules.map((entry, index) => raw(html`
    <div class="settings-editable-row is-rule" data-parser-rule-row>
      <label class="field">
        <span>出現文字</span>
        <input name="parserRuleTrigger" value="${entry.trigger}" maxlength="60" placeholder="例如：期末提案" />
      </label>
      <label class="field">
        <span>確認提示</span>
        <input name="parserRuleInstruction" value="${entry.instruction}" maxlength="160" placeholder="例如：確認是否包含展板" />
      </label>
      <button class="icon-button subtle" type="button" data-remove-parser-rule="${index}" aria-label="移除第 ${index + 1} 個 Parser 規則">×</button>
    </div>
  `))}`;
}

export function renderPersonalizationSettings(root) {
  const preferences = getState().preferences;
  const courses = getState().courses;
  let aliases = structuredClone(preferences.courseAliases ?? []);
  let rules = structuredClone(preferences.parserPersonalRules ?? []);
  page(root, "個人化", raw(html`
    <section class="page-section">
      <div class="section-heading"><h2>稱呼</h2></div>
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
    </section>
    <section class="page-section">
      <div class="section-heading">
        <div><h2>常用課程別名</h2><p>讓「視傳」等慣用名稱對應到既有課程。</p></div>
        <button class="text-button" type="button" data-add-course-alias>新增</button>
      </div>
      <div class="settings-editable-list" data-course-alias-list>${raw(aliasRowsMarkup(aliases, courses))}</div>
    </section>
    <section class="page-section">
      <div class="section-heading">
        <div><h2>Parser 個人規則</h2><p>命中指定文字時，在確認頁顯示你的提醒，不會跳過人工確認。</p></div>
        <button class="text-button" type="button" data-add-parser-rule>新增</button>
      </div>
      <div class="settings-editable-list" data-parser-rule-list>${raw(ruleRowsMarkup(rules))}</div>
      <button class="text-button danger-text" type="button" data-clear-parser-rules>清除全部規則</button>
    </section>
    <button class="button primary full settings-save-button" type="button" data-save-personalization>儲存個人化設定</button>
  `));

  const aliasList = qs("[data-course-alias-list]", root);
  const ruleList = qs("[data-parser-rule-list]", root);
  const refreshAliases = () => {
    setHTML(aliasList, aliasRowsMarkup(aliases, courses));
    aliasList.querySelectorAll("[data-remove-course-alias]").forEach((button) => {
      button.addEventListener("click", () => {
        aliases = collectAliasRows(aliasList).filter((_entry, index) => index !== Number(button.dataset.removeCourseAlias));
        refreshAliases();
      });
    });
  };
  const refreshRules = () => {
    setHTML(ruleList, ruleRowsMarkup(rules));
    ruleList.querySelectorAll("[data-remove-parser-rule]").forEach((button) => {
      button.addEventListener("click", () => {
        rules = collectRuleRows(ruleList).filter((_entry, index) => index !== Number(button.dataset.removeParserRule));
        refreshRules();
      });
    });
  };
  refreshAliases();
  refreshRules();
  qs("[data-add-course-alias]", root).addEventListener("click", () => {
    aliases = [...collectAliasRows(aliasList), { alias: "", courseId: "" }].slice(0, 50);
    refreshAliases();
    qs("[data-course-alias-row]:last-child input", aliasList)?.focus();
  });
  qs("[data-add-parser-rule]", root).addEventListener("click", () => {
    rules = [...collectRuleRows(ruleList), { trigger: "", instruction: "" }].slice(0, 20);
    refreshRules();
    qs("[data-parser-rule-row]:last-child input", ruleList)?.focus();
  });
  qs("[data-clear-parser-rules]", root)?.addEventListener("click", () => {
    rules = [];
    refreshRules();
  });
  qs("[data-save-personalization]", root).addEventListener("click", async () => {
    const result = await runOperation({
      key: "preferences:personalization",
      label: "儲存個人化設定",
      location: "設定 → 個人化",
      blockedAction: "儲存稱呼、課程別名與 Parser 規則",
      recommendation: "原本設定仍保留；目前輸入不會被清除。",
      execute: () => updatePreferences({
        displayName: qs("[name='displayName']", root).value,
        greetingEnabled: qs("[name='greetingEnabled']", root).checked,
        courseAliases: collectAliasRows(aliasList),
        parserPersonalRules: collectRuleRows(ruleList),
      }),
    });
    if (result.ok) {
      showToast("個人化設定已儲存");
      renderPersonalizationSettings(root);
    }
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
        <div class="settings-choice-block">
          <span>字體大小</span>
          <div class="segmented" role="radiogroup" aria-label="字體大小">
            ${[["standard", "標準"], ["large", "大"], ["extra-large", "特大"]].map(([value, label]) => raw(html`
              <label><input type="radio" name="fontSize" value="${value}" ${preferences.fontSize === value ? raw("checked") : ""} />${label}</label>
            `))}
          </div>
        </div>
        <label class="settings-row">
          <span><strong>減少動態效果</strong><small>停用非必要動畫，功能維持不變。</small></span>
          <span class="switch"><input type="checkbox" name="reduceMotion" ${preferences.reduceMotion ? raw("checked") : ""} /><span class="switch-track"></span></span>
        </label>
        <div class="settings-choice-block">
          <span>課程色彩</span>
          <div class="segmented" role="radiogroup" aria-label="課程色彩">
            ${[["standard", "標準"], ["high-contrast", "高對比"], ["monochrome", "單色"]].map(([value, label]) => raw(html`
              <label><input type="radio" name="courseColorMode" value="${value}" ${preferences.courseColorMode === value ? raw("checked") : ""} />${label}</label>
            `))}
          </div>
        </div>
      </div>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>日期與時間</h2></div>
      <div class="settings-group">
        ${settingsPickerRow({
          label: "時區",
          name: "timeZone",
          value: preferences.timeZone,
          options: [["system", "依裝置"], ["Asia/Taipei", "台北（UTC+8）"], ["Asia/Tokyo", "東京（UTC+9）"], ["America/New_York", "紐約"], ["Europe/London", "倫敦"]],
        })}
        ${settingsPickerRow({
          label: "日期格式",
          name: "dateFormat",
          value: preferences.dateFormat,
          options: [["month-day", "7 月 30 日"], ["year-month-day", "2026 年 7 月 30 日"], ["iso", "2026-07-30"]],
        })}
        <div class="settings-choice-block"><span>一週開始日</span><div class="segmented" role="radiogroup" aria-label="一週開始日">
          <label><input type="radio" name="weekStart" value="monday" ${preferences.weekStart === "monday" ? raw("checked") : ""} />星期一</label>
          <label><input type="radio" name="weekStart" value="sunday" ${preferences.weekStart === "sunday" ? raw("checked") : ""} />星期日</label>
        </div></div>
        <label class="settings-row settings-time-setting-row">
          <span><strong>預設截止時間</strong><small>選擇截止日期後才會套用；清空代表不預設時間。</small></span>
          <input type="time" name="defaultDeadline" value="${preferences.defaultDeadline}" aria-label="預設截止時間" />
        </label>
      </div>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>首頁顯示項目</h2></div>
      <div class="settings-group home-module-settings">
        ${HOME_MODULE_OPTIONS.map(([key, label]) => raw(html`<label class="settings-row"><span>${label}</span><span class="switch"><input type="checkbox" name="homeModule.${key}" ${preferences.homeModules?.[key] !== false ? raw("checked") : ""} /><span class="switch-track"></span></span></label>`))}
      </div>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>作業與課程</h2></div>
      <div class="settings-group">
        <div class="settings-choice-block"><span>作業顯示</span><div class="segmented" role="radiogroup" aria-label="作業顯示">
          <label><input type="radio" name="assignmentViewMode" value="detailed" ${preferences.assignmentViewMode === "detailed" ? raw("checked") : ""} />詳細</label>
          <label><input type="radio" name="assignmentViewMode" value="compact" ${preferences.assignmentViewMode === "compact" ? raw("checked") : ""} />緊湊</label>
        </div></div>
        <div class="settings-choice-block"><span>課程顯示</span><div class="segmented" role="radiogroup" aria-label="課程顯示">
          <label><input type="radio" name="courseViewMode" value="detailed" ${preferences.courseViewMode === "detailed" ? raw("checked") : ""} />詳細</label>
          <label><input type="radio" name="courseViewMode" value="compact" ${preferences.courseViewMode === "compact" ? raw("checked") : ""} />緊湊</label>
        </div></div>
        <label class="settings-row"><span>離開作業頁後保留篩選</span><span class="switch"><input type="checkbox" name="preserveAssignmentFilters" ${preferences.preserveAssignmentFilters ? raw("checked") : ""} /><span class="switch-track"></span></span></label>
      </div>
    </section>
  `));
  bindSettingsPickerRows(root);
  root.querySelectorAll("input, select").forEach((input) => {
    input.addEventListener("change", async () => {
      let updates;
      if (input.name.startsWith("homeModule.")) {
        const key = input.name.slice("homeModule.".length);
        updates = { homeModules: { ...getState().preferences.homeModules, [key]: input.checked } };
      } else {
        updates = { [input.name]: input.type === "checkbox" ? input.checked : input.value };
      }
      const result = await runOperation({
        key: `preferences:display:${input.name}`,
        label: "更新顯示偏好",
        location: "設定 → 顯示與作業",
        blockedAction: "儲存顯示偏好",
        recommendation: "原本顯示設定仍保留；請稍後再試。",
        execute: () => updatePreferences(updates),
      });
      if (!result.ok) {
        renderDisplaySettings(root);
        return;
      }
      applyDisplayPreferences(getState().preferences);
      showToast("顯示偏好已更新");
    });
  });
}

const REMINDER_RULE_SECTIONS = Object.freeze([
  Object.freeze({
    type: "assignments",
    title: "作業截止",
    description: "依正式截止日期安排多段提醒。",
    options: Object.freeze([[10_080, "7 天前"], [4_320, "3 天前"], [1_440, "1 天前"], [60, "1 小時前"], [0, "截止時"]]),
  }),
  Object.freeze({
    type: "before-class",
    title: "課前提醒",
    description: "在課程開始前提醒教室、連結與待辦。",
    options: Object.freeze([[1_440, "1 天前"], [60, "1 小時前"], [30, "30 分鐘前"], [15, "15 分鐘前"]]),
  }),
  Object.freeze({
    type: "packing",
    title: "攜帶物品",
    description: "只提醒已連結至課程或行程的攜帶項目。",
    options: Object.freeze([[1_440, "1 天前"], [120, "2 小時前"], [30, "30 分鐘前"]]),
  }),
]);

function reminderRuleMarkup(section) {
  const rule = notificationRules(section.type);
  const selected = new Set(rule.offsetsMinutes);
  return raw(html`
    <form class="settings-group notification-rule-form" data-reminder-rule="${section.type}">
      <label class="settings-row">
        <span><strong>${section.title}</strong><small>${section.description}</small></span>
        <span class="switch">
          <input type="checkbox" name="enabled" ${rule.enabled ? raw("checked") : ""} aria-label="啟用${section.title}" />
          <span class="switch-track"></span>
        </span>
      </label>
      <fieldset class="notification-offsets">
        <legend>提醒時間</legend>
        ${section.options.map(([minutes, label]) => raw(html`
          <label>
            <input type="checkbox" name="offsetMinutes" value="${minutes}" ${selected.has(minutes) ? raw("checked") : ""} />
            <span>${label}</span>
          </label>
        `))}
      </fieldset>
      <button class="button secondary full" type="submit" data-save-reminder-rule>儲存${section.title}</button>
    </form>
  `);
}

export function renderNotificationSettings(root) {
  const quietHours = notificationRules("assignments").quietHours;
  const summaries = getState().preferences.summaryNotifications;
  page(root, "通知與提醒", raw(html`
    <section class="status-summary card">
      <strong>App 內提醒已啟用</strong>
      <p>Flowday 會在 App 啟動、回到前景及跨日時檢查提醒；完成後會取消後續提醒，延期後會重新安排。</p>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>提醒類型</h2></div>
      <div class="notification-rule-stack">
        ${REMINDER_RULE_SECTIONS.map(reminderRuleMarkup)}
      </div>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>摘要提醒</h2></div>
      <form class="settings-group summary-notification-form" data-summary-notifications>
        <div class="summary-notification-row">
          <label class="settings-row">
            <span><strong>早晨摘要</strong><small>整理今天的課程與待辦。</small></span>
            <span class="switch"><input type="checkbox" name="morningEnabled" ${summaries.morningEnabled ? raw("checked") : ""} /><span class="switch-track"></span></span>
          </label>
          <label class="settings-time-row"><span>時間</span><input type="time" name="morningTime" value="${summaries.morningTime}" /></label>
        </div>
        <div class="summary-notification-row">
          <label class="settings-row">
            <span><strong>晚間摘要</strong><small>回顧未完成事項與明日安排。</small></span>
            <span class="switch"><input type="checkbox" name="eveningEnabled" ${summaries.eveningEnabled ? raw("checked") : ""} /><span class="switch-track"></span></span>
          </label>
          <label class="settings-time-row"><span>時間</span><input type="time" name="eveningTime" value="${summaries.eveningTime}" /></label>
        </div>
        <div class="summary-notification-row">
          <label class="settings-row">
            <span><strong>每週摘要</strong><small>整理下一週課程、考試與截止日。</small></span>
            <span class="switch"><input type="checkbox" name="weeklyEnabled" ${summaries.weeklyEnabled ? raw("checked") : ""} /><span class="switch-track"></span></span>
          </label>
          <div class="summary-notification-schedule">
            <label><span>星期</span><select name="weeklyWeekday">
              ${[[1, "一"], [2, "二"], [3, "三"], [4, "四"], [5, "五"], [6, "六"], [0, "日"]].map(([value, label]) => raw(html`<option value="${value}" ${summaries.weeklyWeekday === value ? raw("selected") : ""}>星期${label}</option>`))}
            </select></label>
            <label><span>時間</span><input type="time" name="weeklyTime" value="${summaries.weeklyTime}" /></label>
          </div>
        </div>
        <button class="button primary full" type="submit" data-save-summary-notifications>儲存摘要提醒</button>
      </form>
      <p class="prototype-note">摘要會由 Flowday 在 App 啟動或回到前景時檢查；App 完全關閉時不宣稱能背景準時推播。</p>
    </section>
    <section class="page-section">
      <div class="section-heading"><h2>勿擾時間</h2></div>
      <form class="settings-group notification-quiet-form" data-notification-quiet>
        <div class="settings-choice-block">
          <span>勿擾時間</span>
          <div class="quiet-hours-grid">
            <label><span>開始</span><input type="time" name="quietStart" value="${quietHours.start ?? "22:00"}" /></label>
            <label><span>結束</span><input type="time" name="quietEnd" value="${quietHours.end ?? "08:00"}" /></label>
          </div>
          <small>勿擾期間會延後 App 內提醒，不會丟棄；這項設定套用至課程、作業、攜帶與校務提醒。</small>
        </div>
        <button class="button primary full" type="submit" data-save-notification-quiet>儲存勿擾時間</button>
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
  root.querySelectorAll("[data-reminder-rule]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const type = form.dataset.reminderRule;
      const values = new FormData(form);
      const button = qs("[data-save-reminder-rule]", form);
      const offsetsMinutes = values.getAll("offsetMinutes").map(Number).sort((a, b) => b - a);
      const result = await withPendingButton(button, "儲存中…", () => runOperation({
        key: `notifications:rule:${type}`,
        label: "儲存提醒規則",
        location: "設定 → 通知與提醒",
        blockedAction: `儲存${REMINDER_RULE_SECTIONS.find((item) => item.type === type)?.title ?? "提醒"}規則`,
        reason: "提醒規則目前無法寫入本機資料",
        recommendation: "原本的提醒設定仍保留；請稍後再試。",
        execute: () => saveNotificationRules(type, {
          enabled: values.get("enabled") === "on",
          offsetsMinutes,
          quietHours: notificationRules(type).quietHours,
        }),
      }));
      if (result.ok) showToast("提醒規則已儲存");
      renderNotificationSettings(root);
    });
  });
  qs("[data-summary-notifications]", root).addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const button = qs("[data-save-summary-notifications]", form);
    const result = await withPendingButton(button, "儲存中…", () => runOperation({
      key: "preferences:summary-notifications",
      label: "儲存摘要提醒",
      location: "設定 → 通知與提醒 → 摘要提醒",
      blockedAction: "儲存早晨、晚間與每週摘要時間",
      recommendation: "原本摘要設定仍保留；請稍後再試。",
      execute: () => updatePreferences({
        summaryNotifications: {
          morningEnabled: values.get("morningEnabled") === "on",
          morningTime: String(values.get("morningTime") || "08:00"),
          eveningEnabled: values.get("eveningEnabled") === "on",
          eveningTime: String(values.get("eveningTime") || "20:00"),
          weeklyEnabled: values.get("weeklyEnabled") === "on",
          weeklyWeekday: Number(values.get("weeklyWeekday")),
          weeklyTime: String(values.get("weeklyTime") || "08:00"),
        },
      }),
    }));
    if (result.ok) showToast("摘要提醒已儲存");
    renderNotificationSettings(root);
  });
  qs("[data-notification-quiet]", root).addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = qs("[data-save-notification-quiet]", form);
    const values = new FormData(form);
    const quiet = {
      enabled: true,
      start: String(values.get("quietStart") || "22:00"),
      end: String(values.get("quietEnd") || "08:00"),
    };
    const result = await withPendingButton(button, "儲存中…", () => runOperation({
      key: "notifications:quiet-hours",
      label: "儲存勿擾時間",
      location: "設定 → 通知與提醒",
      blockedAction: "儲存所有 App 內提醒的勿擾時間",
      reason: "提醒設定目前無法寫入本機資料",
      recommendation: "原本的提醒設定仍保留；請稍後再試。",
      execute: () => Promise.all(
        ["assignments", "before-class", "packing", "school"].map((type) =>
          saveNotificationRules(type, { ...notificationRules(type), quietHours: quiet })),
      ),
    }));
    if (result.ok) showToast("勿擾時間已儲存");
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
  const health = healthSummary();
  const syncState = runtime?.sync?.state?.() ?? {};
  page(root, "系統與診斷", raw(html`
    <section class="page-section">
      <div class="settings-group">
        <div class="settings-row"><span>系統狀態</span><strong>${health.checkedAt ? health.status : "尚未檢查"}</strong></div>
        <div class="settings-row"><span>最近檢查</span><span>${health.mode === "quick" ? "快速健康檢查" : health.mode === "deep" ? "深度系統檢查" : "尚未檢查"}</span></div>
        <div class="settings-row"><span>本機資料</span><strong>${runtime?.repository ? "已連線" : "需要注意"}</strong></div>
        <div class="settings-row"><span>一般同步</span><strong>${runtime?.sync ? syncStatusLabel(syncState.status) : "離線／未啟用"}</strong></div>
        <div class="settings-row settings-row-with-note">
          <span><strong>即時更新</strong><small>暫時中斷不會讓本機資料遺失，也不代表一般同步失敗。</small></span>
          <strong>${realtimeStatusLabel(syncState.realtimeStatus)}</strong>
        </div>
        <a class="settings-action" href="#/diagnostics"><span>問題紀錄</span><span>›</span></a>
        <a class="settings-action" href="#/diagnostics/info"><span>技術資訊</span><span>›</span></a>
        <a class="settings-action" href="#/safe-mode"><span>安全模式與恢復工具</span><span>›</span></a>
        <button class="settings-action" type="button" data-run-quick-health>
          <span>快速健康檢查</span><span>›</span>
        </button>
        <button class="settings-action" type="button" data-run-system-health>
          <span>執行深度系統檢查</span><span>›</span>
        </button>
      </div>
    </section>
  `));
  qs("[data-run-quick-health]", root)?.addEventListener("click", async (event) => {
    const result = await withPendingButton(event.currentTarget, "檢查中…", () => runOperation({
      key: "diagnostics:quick-health",
      label: "快速健康檢查",
      location: "設定 → 系統與診斷",
      blockedAction: "檢查本機資料、帳號與同步狀態",
      reason: "快速健康檢查本身未能完整執行",
      recommendation: "目前資料不會被清除；可改用深度系統檢查取得更多資訊。",
      routeSensitive: false,
      execute: () => runQuickHealthCheck({
        state: getState(),
        runtime,
      }),
    }));
    showToast(result.ok ? "快速健康檢查已完成" : "快速健康檢查未完成，資料仍保留");
    renderSystemSettings(root);
  });
  qs("[data-run-system-health]", root)?.addEventListener("click", async (event) => {
    const result = await withPendingButton(event.currentTarget, "檢查中…", () => runOperation({
      key: "diagnostics:system-health",
        label: "執行深度系統檢查",
      location: "設定 → 系統與診斷",
      blockedAction: "檢查 Flowday 本機資料、同步與 App Shell",
      reason: "系統檢查本身未能完整執行",
      recommendation: "目前資料不會被清除；請進入安全模式後再試。",
      routeSensitive: false,
      execute: () => runSystemHealthCheck({
        state: getState(),
        runtime,
      }),
    }));
    showToast(result.ok ? "深度系統檢查已完成" : "深度系統檢查未完成，資料仍保留");
    renderSystemSettings(root);
  });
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
