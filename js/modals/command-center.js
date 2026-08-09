import { icon } from "../components/icons.js";
import {
  agendaRuntimeSnapshot,
  updateAgendaRouteState,
} from "../agenda/runtime.js";
import {
  parseCommandQuery,
  thingDateForCommandCenter,
} from "../command-center/query.js";
import { selectGlobalSearchResults } from "../command-center/search-index.js";
import {
  DEFAULT_SMART_VIEWS,
  createSavedSmartView,
  normalizeSavedSmartViews,
  removeSavedSmartView,
  selectSmartViewResults,
  smartViewConditionsFromCommandQuery,
} from "../command-center/smart-views.js";
import { showToast } from "../components/feedback.js";
import { updatePreferences } from "../data/durable-actions.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { navigate } from "../router.js";
import { selectSchoolCalendarEvents } from "../school-calendar/store.js";
import { formatLocalDate, todayKey } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { loadPreferences } from "../utils/preferences.js";
import { openQuickAdd } from "./quick-add.js";
import { closeSheet, openSheet } from "./sheet.js";

const TYPE_LABELS = Object.freeze({
  assignment: "作業",
  exam: "考試",
  "course-session": "課程",
  "school-event": "校務",
  reminder: "提醒",
  "personal-event": "個人行程",
  "project-stage": "專案",
  draft: "草稿",
  "inbox-item": "收件匣",
});

const STATUS_LABELS = Object.freeze({
  inbox: "待整理",
  "not-started": "未開始",
  planned: "已規劃",
  "in-progress": "進行中",
  waiting: "等待中",
  completed: "已完成",
  cancelled: "已取消",
  archived: "已封存",
});

export const COMMAND_CENTER_SHORTCUTS = Object.freeze([
  { id: "inbox", group: "common", label: "收件匣", detail: "整理尚未分類的內容", kind: "route", value: "/inbox" },
  { id: "assignments", group: "common", label: "作業", detail: "查看未完成與已完成作業", kind: "route", value: "/assignments" },
  { id: "timetable", group: "common", label: "課表", detail: "查看課程時間與異動", kind: "route", value: "/timetable" },
  { id: "today", group: "time", label: "今天", detail: "今天開始或截止", kind: "smart-view", value: "today" },
  { id: "tomorrow", group: "time", label: "明天", detail: "明天開始或截止", kind: "smart-view", value: "tomorrow" },
  { id: "three-days", group: "time", label: "三天內", detail: "接下來三天", kind: "smart-view", value: "three-days" },
  { id: "this-week", group: "time", label: "本週", detail: "本週一至週日", kind: "route", value: "/week" },
  { id: "next-week", group: "time", label: "下週", detail: "下一個完整週", kind: "smart-view", value: "next-week" },
  { id: "this-month", group: "time", label: "本月", detail: "本月所有安排", kind: "query", value: "本月" },
  { id: "calendar", group: "pages", label: "行事曆", detail: "月、週、日與時間軸", kind: "route", value: "/calendar" },
  { id: "exams", group: "pages", label: "考試", detail: "考試與複習計畫", kind: "route", value: "/exams" },
  { id: "school", group: "pages", label: "校務", detail: "校務行事曆與期限", kind: "route", value: "/school-calendar" },
  { id: "courses", group: "pages", label: "課程", detail: "課程資料與資源", kind: "route", value: "/courses" },
  { id: "completed", group: "pages", label: "已完成", detail: "搜尋與恢復完成作業", kind: "route", value: "/assignments/completed" },
  { id: "settings", group: "pages", label: "設定", detail: "偏好、資料與系統", kind: "route", value: "/settings" },
  { id: "quick-add", group: "actions", label: "快速新增", detail: "用一句話新增內容", kind: "action", value: "quick-add" },
  { id: "quick-paste", group: "actions", label: "快速貼上", detail: "整理老師公告", kind: "route", value: "/quick-paste" },
  { id: "search", group: "actions", label: "搜尋", detail: "輸入名稱、日期或內容", kind: "action", value: "search" },
].map((shortcut) => Object.freeze(shortcut)));

const commandShortcutById = new Map(COMMAND_CENTER_SHORTCUTS.map((shortcut) => [shortcut.id, shortcut]));
let recentShortcutIds = [];

export function recordCommandShortcut(shortcutId) {
  if (!commandShortcutById.has(shortcutId)) return Object.freeze([...recentShortcutIds]);
  recentShortcutIds = [
    shortcutId,
    ...recentShortcutIds.filter((id) => id !== shortcutId),
  ].slice(0, 4);
  return Object.freeze([...recentShortcutIds]);
}

export function resetRecentCommandShortcuts() {
  recentShortcutIds = [];
}

function commandShortcutMarkup(shortcut) {
  const attributes = shortcut.kind === "route"
    ? `data-command-route="${shortcut.value}"`
    : shortcut.kind === "smart-view"
      ? `data-command-shortcut-view="${shortcut.value}"`
      : shortcut.kind === "query"
        ? `data-command-shortcut-query="${shortcut.value}"`
        : `data-command-action="${shortcut.value}"`;
  return raw(html`
    <button
      class="command-shortcut"
      type="button"
      data-command-shortcut="${shortcut.id}"
      ${raw(attributes)}
    >
      <strong>${shortcut.label}</strong>
      <small>${shortcut.detail}</small>
    </button>
  `);
}

function commandShortcutSection({ id, title, shortcuts }) {
  if (!shortcuts.length) return "";
  return raw(html`
    <section class="command-shortcut-section" aria-labelledby="command-${id}-heading">
      <h3 id="command-${id}-heading">${title}</h3>
      <div class="command-shortcut-grid">
        ${shortcuts.map(commandShortcutMarkup)}
      </div>
    </section>
  `);
}

export function commandResultRoute(thing) {
  if (!thing?.id) return "/";
  if (thing.searchResult && String(thing.route ?? "").startsWith("/")) return thing.route;
  if (thing.type === "assignment") return `/assignments/${encodeURIComponent(thing.id)}`;
  if (thing.type === "exam") return `/exams/${encodeURIComponent(thing.id)}`;
  if (["draft", "inbox-item"].includes(thing.type)) return "/inbox";
  if (thing.type === "school-event") return "/school-calendar";
  return "/calendar";
}

function commandDateLabel(thing) {
  if (thing.searchResult) {
    if (!thing.date) return thing.type === "course" ? "課程資料" : "未設定日期";
    return `${formatLocalDate(thing.date)}${thing.time ? ` ${thing.time}` : ""}`;
  }
  const date = thingDateForCommandCenter(thing);
  if (!date) return "未設定日期";
  const time = thing.type === "assignment" || thing.type === "project-stage"
    ? thing.due_time
    : thing.start_time;
  return `${formatLocalDate(date)}${time ? ` ${String(time).slice(0, 5)}` : ""}`;
}

export function commandSuggestionsMarkup({
  savedSmartViews = [],
  recentIds = recentShortcutIds,
} = {}) {
  const recent = recentIds
    .map((id) => commandShortcutById.get(id))
    .filter(Boolean);
  return html`
    <div class="command-suggestions" aria-label="智慧視圖與查詢範例">
      ${commandShortcutSection({ id: "recent", title: "最近使用", shortcuts: recent })}
      ${commandShortcutSection({
        id: "common",
        title: "常用功能",
        shortcuts: COMMAND_CENTER_SHORTCUTS.filter((shortcut) => shortcut.group === "common"),
      })}
      ${commandShortcutSection({
        id: "time",
        title: "時間範圍",
        shortcuts: COMMAND_CENTER_SHORTCUTS.filter((shortcut) => shortcut.group === "time"),
      })}
      <section class="command-shortcut-section" aria-labelledby="command-smart-heading">
        <h3 id="command-smart-heading">智慧視圖</h3>
        <div class="command-shortcut-grid">
          ${DEFAULT_SMART_VIEWS.map((view) => raw(html`
            <button
              class="command-shortcut"
              type="button"
              data-smart-view="${view.id}"
              aria-label="開啟智慧視圖：${view.label}。${view.description}"
            >
              <strong>${view.label}</strong>
              <small>${view.description}</small>
            </button>
          `))}
        </div>
      </section>
      ${savedSmartViews.length ? raw(html`
        <section class="command-shortcut-section" aria-labelledby="command-saved-heading">
          <h3 id="command-saved-heading">已儲存</h3>
          ${savedSmartViews.map((view) => raw(html`
            <div class="toolbar-row">
              <button class="command-suggestion" type="button" data-saved-smart-view="${view.id}">
                ${view.label}
              </button>
              <button
                class="icon-button"
                type="button"
                data-delete-smart-view="${view.id}"
                aria-label="刪除智慧視圖：${view.label}"
              >
                ${raw(icon("close"))}
              </button>
            </div>
          `))}
        </section>
      `) : ""}
      ${commandShortcutSection({
        id: "pages",
        title: "主要頁面",
        shortcuts: COMMAND_CENTER_SHORTCUTS.filter((shortcut) => shortcut.group === "pages"),
      })}
      ${commandShortcutSection({
        id: "actions",
        title: "快速操作",
        shortcuts: COMMAND_CENTER_SHORTCUTS.filter((shortcut) => shortcut.group === "actions"),
      })}
      <section class="command-shortcut-section" aria-labelledby="command-examples-heading">
        <h3 id="command-examples-heading">也可以直接問 Flowday</h3>
        <div class="command-query-examples">
          ${["今天有什麼", "三天內的作業", "本週考試", "無日期作業"].map((query) => raw(html`
            <button class="command-suggestion" type="button" data-command-suggestion="${query}">
              ${query}
            </button>
          `))}
        </div>
      </section>
    </div>
  `;
}

export function commandResultsMarkup(result, {
  courses = [],
  savedSmartViews = [],
  recentIds = recentShortcutIds,
} = {}) {
  const courseMap = new Map(courses.map((course) => [course.id, course]));
  if (!result.query.query) {
    return commandSuggestionsMarkup({ savedSmartViews, recentIds });
  }
  if (!result.items.length) {
    return html`
      <div class="command-empty" role="status">
        <strong>${result.emptyReason}</strong>
        <span>可改用課程名稱、日期範圍或「無日期」搜尋。</span>
      </div>
      ${result.smartView ? "" : raw(html`
        <button class="command-suggestion" type="button" data-save-current-view>
          儲存這個搜尋為智慧視圖
        </button>
      `)}
    `;
  }
  return html`
    <div class="command-result-summary" aria-live="polite">
      <span>找到 ${result.total} 項</span>
      ${result.query.appliedLabels.length
        ? raw(html`<small>${result.query.appliedLabels.join("・")}</small>`)
        : ""}
      ${result.total > result.items.length
        ? raw(html`<small>目前先顯示前 ${result.items.length} 項；可加入日期、課程或類型縮小範圍。</small>`)
        : ""}
    </div>
    <div class="command-result-list">
      ${result.items.map((thing) => {
        const course = courseMap.get(thing.course_id);
        const type = thing.typeLabel ?? TYPE_LABELS[thing.type] ?? "事項";
        const courseName = thing.courseName ?? course?.name ?? "";
        const context = thing.type === "course"
          ? type
          : [courseName, type].filter(Boolean).join("・");
        const status = STATUS_LABELS[thing.status] ?? thing.status ?? "";
        return raw(html`
          <button
            class="command-result-row"
            type="button"
            data-command-result="${thing.id}"
            aria-label="${[context, thing.title, commandDateLabel(thing), status].filter(Boolean).join("，")}"
          >
            <span class="command-result-main">
              <small>${context}</small>
              <strong>${thing.title}</strong>
            </span>
            <span class="command-result-meta">
              <span>${commandDateLabel(thing)}</span>
              ${status ? raw(html`<small>${status}</small>`) : ""}
            </span>
          </button>
        `);
      })}
    </div>
    ${result.smartView ? "" : raw(html`
      <button class="command-suggestion" type="button" data-save-current-view>
        儲存這個搜尋為智慧視圖
      </button>
    `)}
  `;
}

function savedViewsFromSnapshot(snapshot) {
  const durable = (snapshot.user_preferences ?? [])
    .find((row) => !row.deleted_at)?.values?.savedSmartViews;
  return normalizeSavedSmartViews(durable ?? loadPreferences().savedSmartViews);
}

function repositorySearch(query, {
  smartView = null,
  agendaItems = [],
} = {}) {
  const snapshot = flowdayRuntime()?.repository?.snapshot?.() ?? {};
  const schoolEvents = selectSchoolCalendarEvents({
    includeOtherAudiences: true,
    includeHidden: false,
    semester: "all",
    filter: "all",
    searchQuery: "",
  });
  const savedSmartViews = savedViewsFromSnapshot(snapshot);
  const selectedView = smartView
    ? DEFAULT_SMART_VIEWS.find((view) => view.id === smartView)
      ?? savedSmartViews.find((view) => view.id === smartView)
    : null;
  return {
    snapshot,
    savedSmartViews,
    result: selectedView
        ? selectSmartViewResults(snapshot, selectedView, {
            schoolEvents,
            agendaItems,
            includeTerminal: true,
            limit: 100,
          })
        : selectGlobalSearchResults(snapshot, parseCommandQuery(query), {
            schoolEvents,
            agendaItems,
            includeTerminal: true,
            limit: 100,
          }),
  };
}

function openSaveSmartView({ query, existingViews, onSaved }) {
  const parsed = parseCommandQuery(query);
  const sheet = openSheet({
    title: "儲存智慧視圖",
    body: html`
      <div class="form-grid">
        <label class="field">
          <span class="field-label">名稱</span>
          <input type="text" maxlength="30" value="${query}" data-smart-view-name autofocus />
          <small class="field-hint">會保存這次的日期、類型與搜尋文字，不會修改任何作業。</small>
        </label>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-smart-view-cancel>取消</button>
      <button class="button primary" type="button" data-smart-view-save>儲存</button>
    `,
  });
  qs("[data-smart-view-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  const save = qs("[data-smart-view-save]", sheet.parentElement);
  save.addEventListener("click", () => withPendingButton(save, "儲存中…", async () => {
    let view;
    try {
      view = createSavedSmartView({
        label: qs("[data-smart-view-name]", sheet).value,
        conditions: smartViewConditionsFromCommandQuery(parsed),
      }, existingViews);
    } catch (error) {
      showToast(error.message || "請輸入有效的智慧視圖名稱");
      return;
    }
    const operation = await runOperation({
      key: `smart-view:save:${view.id}`,
      label: "儲存智慧視圖",
      location: "搜尋 Flowday",
      blockedAction: "儲存自訂智慧視圖",
      recommendation: "目前搜尋仍保留；稍後可再次儲存。",
      execute: () => updatePreferences({ savedSmartViews: [...existingViews, view] }),
    });
    if (!operation.ok) return;
    closeSheet(() => {
      showToast("智慧視圖已儲存");
      onSaved?.(view);
    });
  }));
}

export function openCommandCenter({ initialQuery = "" } = {}) {
  const agendaItems = agendaRuntimeSnapshot().items;
  const search = (query, options = {}) => repositorySearch(query, {
    ...options,
    agendaItems,
  });
  const initial = search(initialQuery);
  const sheet = openSheet({
    title: "搜尋 Flowday",
    className: "command-center-sheet",
    body: html`
      <div class="command-search-control">
        <span aria-hidden="true">${raw(icon("search"))}</span>
        <input
          type="search"
          inputmode="search"
          enterkeyhint="search"
          autocomplete="off"
          maxlength="120"
          value="${initialQuery}"
          data-command-input
          aria-label="搜尋作業、課程、老師、教室、考試、校務與內容"
          placeholder="例如：三天內的作業"
          autofocus
        />
        <button class="text-button" type="button" data-command-clear ${initialQuery ? "" : raw("hidden")}>
          清除
        </button>
      </div>
      <div class="command-results" data-command-results>
        ${raw(commandResultsMarkup(initial.result, {
          courses: initial.snapshot.courses ?? [],
          savedSmartViews: initial.savedSmartViews,
          recentIds: recentShortcutIds,
        }))}
      </div>
    `,
  });
  const input = qs("[data-command-input]", sheet);
  const clearButton = qs("[data-command-clear]", sheet);
  const resultsRoot = qs("[data-command-results]", sheet);
  let currentItems = new Map();
  let isComposing = false;
  let activeSmartView = "";

  const bindResults = () => {
    resultsRoot.querySelectorAll("[data-command-suggestion]").forEach((button) => {
      button.addEventListener("click", () => {
        activeSmartView = "";
        input.value = button.dataset.commandSuggestion;
        updateResults();
        input.focus({ preventScroll: true });
      });
    });
    resultsRoot.querySelectorAll("[data-command-shortcut]").forEach((button) => {
      button.addEventListener("click", () => {
        recordCommandShortcut(button.dataset.commandShortcut);
        if (button.dataset.commandRoute) {
          if (button.dataset.commandShortcut === "this-week") {
            const today = todayKey();
            updateAgendaRouteState("week", {
              rangeKey: "this-week",
              reference: today,
              selectedDate: today,
            });
          }
          closeSheet(() => navigate(button.dataset.commandRoute));
          return;
        }
        if (button.dataset.commandShortcutView) {
          activeSmartView = button.dataset.commandShortcutView;
          input.value = "";
          input.blur();
          updateResults();
          return;
        }
        if (button.dataset.commandShortcutQuery) {
          activeSmartView = "";
          input.value = button.dataset.commandShortcutQuery;
          updateResults();
          input.focus({ preventScroll: true });
          return;
        }
        if (button.dataset.commandAction === "quick-add") {
          closeSheet(() => openQuickAdd());
          return;
        }
        if (button.dataset.commandAction === "search") {
          input.focus({ preventScroll: true });
        }
      });
    });
    resultsRoot.querySelectorAll("[data-smart-view], [data-saved-smart-view]").forEach((button) => {
      button.addEventListener("click", () => {
        activeSmartView = button.dataset.smartView ?? button.dataset.savedSmartView;
        input.value = "";
        input.blur();
        updateResults();
      });
    });
    resultsRoot.querySelectorAll("[data-delete-smart-view]").forEach((button) => {
      button.addEventListener("click", async () => {
        const latest = search("");
        const next = removeSavedSmartView(latest.savedSmartViews, button.dataset.deleteSmartView);
        const operation = await runOperation({
          key: `smart-view:delete:${button.dataset.deleteSmartView}`,
          label: "刪除智慧視圖",
          location: "搜尋 Flowday",
          blockedAction: "刪除自訂智慧視圖",
          recommendation: "原本視圖仍保留；稍後再試一次。",
          execute: () => updatePreferences({ savedSmartViews: next }),
        });
        if (!operation.ok) return;
        if (activeSmartView === button.dataset.deleteSmartView) activeSmartView = "";
        updateResults();
        showToast("智慧視圖已刪除");
      });
    });
    qs("[data-save-current-view]", resultsRoot)?.addEventListener("click", () => {
      const latest = search(input.value);
      openSaveSmartView({
        query: input.value,
        existingViews: latest.savedSmartViews,
        onSaved: (view) => {
          activeSmartView = view.id;
          input.value = "";
          updateResults();
        },
      });
    });
    resultsRoot.querySelectorAll("[data-command-result]").forEach((button) => {
      button.addEventListener("click", () => {
        const thing = currentItems.get(button.dataset.commandResult);
        if (!thing) return;
        closeSheet(() => navigate(commandResultRoute(thing)));
      });
    });
  };

  const updateResults = () => {
    const { snapshot, result, savedSmartViews } = search(input.value, {
      smartView: activeSmartView,
    });
    currentItems = new Map(result.items.map((thing) => [thing.id, thing]));
    clearButton.hidden = !input.value && !activeSmartView;
    setHTML(resultsRoot, commandResultsMarkup(result, {
      courses: snapshot.courses ?? [],
      savedSmartViews,
      recentIds: recentShortcutIds,
    }));
    bindResults();
  };

  input.addEventListener("compositionstart", () => { isComposing = true; });
  input.addEventListener("compositionend", () => {
    isComposing = false;
    activeSmartView = "";
    updateResults();
  });
  input.addEventListener("input", () => {
    if (!isComposing) {
      activeSmartView = "";
      updateResults();
    }
  });
  clearButton.addEventListener("click", () => {
    activeSmartView = "";
    input.value = "";
    updateResults();
    input.focus({ preventScroll: true });
  });
  updateResults();
  return sheet;
}
