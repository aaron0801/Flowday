import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import { backHeader, emptyState } from "../components/ui.js";
import { reportIssue } from "../diagnostics/diagnostics.js";
import { closeSheet, openSheet } from "../modals/sheet.js";
import {
  acknowledgeSchoolCalendarReminder,
  dismissSchoolCalendarReminder,
  snoozeSchoolCalendarReminder,
} from "../school-calendar/reminders.js";
import {
  AUDIENCE_LABELS,
  CATEGORY_LABELS,
  IMPORTANCE_LABELS,
} from "../school-calendar/constants.js";
import { downloadSchoolCalendarIcs } from "../school-calendar/ics.js";
import {
  groupSchoolCalendarEvents,
  monthCalendarMatrix,
  monthLabel,
  moveMonth,
  schoolEventDateLabel,
  schoolEventDistanceLabel,
} from "../school-calendar/selectors.js";
import {
  getSchoolCalendarEvent,
  getSchoolCalendarState,
  hideSchoolCalendarEvent,
  markSchoolCalendarEventHandled,
  reloadSchoolCalendarData,
  selectSchoolCalendarEvents,
  setSchoolCalendarUi,
  updateSchoolCalendarEventState,
} from "../school-calendar/store.js";
import { tomorrowKey } from "../utils/date.js";
import { html, qs, raw, safeExternalUrl, setHTML } from "../utils/dom.js";

const FILTER_OPTIONS = Object.freeze([
  ["all", "全部"],
  ["important", "重要期限"],
  ["course-selection", "選課"],
  ["examination", "考試"],
  ["holiday", "放假"],
  ["school-event", "校務活動"],
  ["handled", "已處理"],
  ["hidden", "已隱藏"],
]);

function eventCard(event) {
  const handled = event.userStatus === "handled";
  const reminderLabel = event.remindersEnabled === false
    ? "提醒已關閉"
    : event.reminderState === "snoozed"
      ? `稍後提醒：${event.snoozedUntil}`
      : `${event.reminderPreset.length} 個提醒`;
  return raw(html`
    <button
      class="school-event-card card is-${event.importance} ${handled ? "is-handled" : ""}"
      type="button"
      data-school-event-id="${event.id}"
      aria-label="${event.title}，${schoolEventDateLabel(event, { includeYear: true })}，${IMPORTANCE_LABELS[event.importance]}，${handled ? "已處理" : "尚未處理"}"
    >
      <div class="school-event-card-top">
        <span class="school-event-category">${CATEGORY_LABELS[event.category]}</span>
        <span class="school-event-importance">${IMPORTANCE_LABELS[event.importance]}</span>
      </div>
      <strong>${event.title}</strong>
      <div class="school-event-date-row">
        <span>${schoolEventDateLabel(event)}</span>
        <span>${schoolEventDistanceLabel(event)}</span>
      </div>
      <div class="school-event-state-row">
        <span>${handled ? "已處理" : "尚未處理"}</span>
        <span>${reminderLabel}</span>
      </div>
      ${event.sourceChanged
        ? raw(`<span class="school-event-source-change">${
            event.sourceChange?.changedFields?.includes("date")
              ? "官方日期已更新"
              : "官方資料已更新"
          }</span>`)
        : ""}
    </button>
  `);
}

function listMarkup(events) {
  const groups = groupSchoolCalendarEvents(events);
  if (!groups.length) {
    return emptyState({
      title: "沒有符合目前條件的校務事件",
      description: "可以調整學期、分類或搜尋文字。",
      actionLabel: "清除條件",
      action: "reset-school-calendar-filters",
    });
  }
  return raw(html`
    <div class="school-calendar-groups">
      ${groups.map((group) => raw(html`
        <section class="school-calendar-group">
          <div class="section-heading">
            <h2>${group.label}</h2>
            <span class="section-count">${group.events.length} 項</span>
          </div>
          <div class="school-event-list">
            ${group.events.map(eventCard)}
          </div>
        </section>
      `))}
    </div>
  `);
}

function removedEventsMarkup(events) {
  if (!events.length) return "";
  return raw(html`
    <section class="school-calendar-group school-removed-events">
      <div class="section-heading">
        <h2>官方來源已移除</h2>
        <span class="section-count">${events.length} 項</span>
      </div>
      <div class="school-event-list">
        ${events.map((event) => raw(html`
          <article class="school-event-card card is-handled">
            <div class="school-event-card-top">
              <span class="school-event-category">${CATEGORY_LABELS[event.category] ?? "其他"}</span>
              <span class="school-event-source-change">來源已移除</span>
            </div>
            <strong>${event.title}</strong>
            <div class="school-event-date-row">
              <span>${event.startDate}${event.startDate === event.endDate ? "" : `－${event.endDate}`}</span>
              <span>保留使用者狀態</span>
            </div>
          </article>
        `))}
      </div>
    </section>
  `);
}

function monthMarkup(events, ui) {
  const days = monthCalendarMatrix(ui.month, events);
  const selected = ui.selectedDate || "";
  const selectedEvents = selected
    ? events.filter((event) => event.startDate <= selected && event.endDate >= selected)
    : [];
  return raw(html`
    <section class="school-month-card card">
      <header class="school-month-header">
        <button class="icon-button" type="button" data-month-move="-1" aria-label="上一個月">
          ${raw(icon("back"))}
        </button>
        <h2>${monthLabel(ui.month)}</h2>
        <button class="icon-button month-next" type="button" data-month-move="1" aria-label="下一個月">
          ${raw(icon("back"))}
        </button>
      </header>
      <div class="school-month-weekdays" aria-hidden="true">
        ${["日", "一", "二", "三", "四", "五", "六"].map((day) => raw(html`<span>${day}</span>`))}
      </div>
      <div class="school-month-grid">
        ${days.map((day) => day
          ? raw(html`
              <button
                class="school-month-day ${day.date === selected ? "is-selected" : ""} ${day.events.length ? "has-events" : ""}"
                type="button"
                data-school-date="${day.date}"
                aria-label="${day.date}，${day.events.length} 項校務事件"
                aria-pressed="${day.date === selected ? "true" : "false"}"
              >
                <span>${day.day}</span>
                ${day.events.length
                  ? raw(html`<small aria-hidden="true">${Math.min(day.events.length, 9)}</small>`)
                  : ""}
              </button>
            `)
          : raw('<span class="school-month-day is-empty" aria-hidden="true"></span>'))}
      </div>
    </section>
    <section class="school-month-events">
      <div class="section-heading">
        <h2>${selected || "選擇日期"}</h2>
        <span class="section-count">${selectedEvents.length} 項</span>
      </div>
      ${selected
        ? selectedEvents.length
          ? raw(html`<div class="school-event-list">${selectedEvents.map(eventCard)}</div>`)
          : raw('<div class="card note-card"><p>這一天沒有校務事件。</p></div>')
        : raw('<div class="card note-card"><p>點選日期查看當天事件。</p></div>')}
    </section>
  `);
}

function resultsMarkup() {
  const calendar = getSchoolCalendarState();
  const events = selectSchoolCalendarEvents();
  if (!calendar.ready) {
    return emptyState({
      title: "校務行事曆尚未載入",
      description: "作業功能仍可正常使用；可重新載入 App 內已驗證的官方資料。",
      actionLabel: "重新載入",
      action: "reload-school-calendar",
    });
  }
  return calendar.ui.viewMode === "month"
    ? monthMarkup(events, calendar.ui)
    : raw(html`
        ${listMarkup(events)}
        ${calendar.ui.filter === "all" && !calendar.ui.searchQuery
          ? removedEventsMarkup(calendar.removedEvents)
          : ""}
      `);
}

function renderResults(root) {
  const content = qs("[data-school-calendar-content]", root);
  if (!content) return;
  setHTML(content, html`${resultsMarkup()}`);
  bindResultActions(root);
  const count = qs("[data-school-event-count]", root);
  if (count) count.textContent = `${selectSchoolCalendarEvents().length} 項`;
}

export function renderSchoolCalendar(root) {
  const calendar = getSchoolCalendarState();
  const ui = calendar.ui;
  setHTML(
    root,
    html`
      <div class="page school-calendar-page">
        ${backHeader(
          "校務行事曆",
          "/",
          raw(html`
            <button class="icon-button" type="button" data-school-calendar-export aria-label="匯出 Apple 行事曆">
              ${raw(icon("download"))}
            </button>
          `),
        )}

        <div class="school-calendar-source-line">
          <span>南臺科技大學・115 學年度</span>
          <span data-school-event-count>${selectSchoolCalendarEvents().length} 項</span>
        </div>

        <div class="school-calendar-toolbar">
          <label class="school-calendar-search">
            ${raw(icon("search"))}
            <input
              type="search"
              value="${ui.searchQuery}"
              placeholder="搜尋標題、日期或分類"
              data-school-calendar-search
              aria-label="搜尋校務事件"
              enterkeyhint="search"
              autocomplete="off"
            />
          </label>

          <div class="segmented" role="radiogroup" aria-label="校務行事曆顯示模式">
            <label>
              <input type="radio" name="schoolCalendarView" value="list" ${ui.viewMode === "list" ? raw("checked") : ""} />
              行程列表
            </label>
            <label>
              <input type="radio" name="schoolCalendarView" value="month" ${ui.viewMode === "month" ? raw("checked") : ""} />
              月曆模式
            </label>
          </div>

          <div class="segmented school-semester-switch" role="radiogroup" aria-label="選擇學期">
            ${[
              ["115-1", "115-1"],
              ["115-2", "115-2"],
              ["all", "全學年"],
            ].map(([value, label]) => raw(html`
              <label>
                <input type="radio" name="schoolCalendarSemester" value="${value}" ${ui.semester === value ? raw("checked") : ""} />
                ${label}
              </label>
            `))}
          </div>

          <div class="school-calendar-filter-scroll" aria-label="校務行事曆篩選">
            ${FILTER_OPTIONS.map(([value, label]) => raw(html`
              <button
                class="filter-chip ${ui.filter === value ? "is-active" : ""}"
                type="button"
                data-school-filter="${value}"
                aria-pressed="${ui.filter === value ? "true" : "false"}"
              >
                ${label}
              </button>
            `))}
          </div>
        </div>

        <div data-school-calendar-content>
          ${resultsMarkup()}
        </div>
      </div>
    `,
  );
  bindSchoolCalendar(root);
}

function bindSchoolCalendar(root) {
  qs("[data-school-calendar-search]", root)?.addEventListener("input", (event) => {
    setSchoolCalendarUi({ searchQuery: event.currentTarget.value });
    renderResults(root);
  });
  root.querySelectorAll('input[name="schoolCalendarView"]').forEach((input) => {
    input.addEventListener("change", () => {
      if (!input.checked) return;
      setSchoolCalendarUi({ viewMode: input.value });
      renderSchoolCalendar(root);
    });
  });
  root.querySelectorAll('input[name="schoolCalendarSemester"]').forEach((input) => {
    input.addEventListener("change", () => {
      if (!input.checked) return;
      setSchoolCalendarUi({ semester: input.value, selectedDate: "" });
      renderSchoolCalendar(root);
    });
  });
  root.querySelectorAll("[data-school-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      setSchoolCalendarUi({ filter: button.dataset.schoolFilter, selectedDate: "" });
      renderSchoolCalendar(root);
    });
  });
  qs("[data-school-calendar-export]", root)?.addEventListener("click", () => openCalendarExportSheet(root));
  bindResultActions(root);
}

function bindResultActions(root) {
  root.querySelectorAll("[data-school-event-id]").forEach((button) => {
    button.addEventListener("click", () => openSchoolEventSheet(button.dataset.schoolEventId, root));
  });
  root.querySelectorAll("[data-month-move]").forEach((button) => {
    button.addEventListener("click", () => {
      const { ui } = getSchoolCalendarState();
      setSchoolCalendarUi({
        month: moveMonth(ui.month, Number(button.dataset.monthMove)),
        selectedDate: "",
      });
      renderResults(root);
    });
  });
  root.querySelectorAll("[data-school-date]").forEach((button) => {
    button.addEventListener("click", () => {
      setSchoolCalendarUi({ selectedDate: button.dataset.schoolDate });
      renderResults(root);
    });
  });
  qs("[data-action='reset-school-calendar-filters']", root)?.addEventListener("click", () => {
    setSchoolCalendarUi({ filter: "all", semester: "all", searchQuery: "", selectedDate: "" });
    renderSchoolCalendar(root);
  });
  qs("[data-action='reload-school-calendar']", root)?.addEventListener("click", async () => {
    const ok = await reloadSchoolCalendarData();
    showToast(ok ? "已重新載入校務行事曆" : "校務行事曆仍無法載入");
    renderSchoolCalendar(root);
  });
}

function openSchoolEventSheet(eventId, root) {
  const event = getSchoolCalendarEvent(eventId);
  if (!event) return;
  const officialUrl = safeExternalUrl(event.sourceUrl);
  const sheet = openSheet({
    title: "校務事件",
    className: "school-event-sheet",
    body: html`
      <article class="school-event-detail">
        <div class="school-event-card-top">
          <span class="school-event-category">${CATEGORY_LABELS[event.category]}</span>
          <span class="school-event-importance">${IMPORTANCE_LABELS[event.importance]}</span>
        </div>
        <h3>${event.title}</h3>
        <p class="school-event-detail-date">
          ${schoolEventDateLabel(event, { includeYear: true })}・${schoolEventDistanceLabel(event)}
        </p>
        <p>${event.description}</p>
        <dl class="school-event-detail-list">
          <div><dt>適用身分</dt><dd>${event.audience.map((item) => AUDIENCE_LABELS[item]).join("、")}</dd></div>
          <div><dt>目前狀態</dt><dd>${event.userStatus === "handled" ? "已處理" : "尚未處理"}</dd></div>
          <div><dt>提醒</dt><dd>${event.remindersEnabled === false ? "已關閉" : event.reminderPreset.map((day) => day ? `${day} 天前` : "當天").join("、") || "未設定"}</dd></div>
          <div><dt>官方更新</dt><dd>${event.sourceUpdatedAt}</dd></div>
          <div><dt>來源位置</dt><dd>PDF 第 ${event.sourcePage} 頁・${event.sourcePosition}</dd></div>
        </dl>
        ${event.sourceChanged
          ? raw(html`
              <div class="school-event-change-note">
                <strong>${event.sourceChange?.changedFields?.includes("date") ? "官方日期已更新" : "官方資料已更新"}</strong>
                ${event.sourceChange?.changedFields?.includes("date")
                  ? raw(html`<span>${event.sourceChange.oldStartDate}－${event.sourceChange.oldEndDate} → ${event.sourceChange.newStartDate}－${event.sourceChange.newEndDate}</span>`)
                  : raw("<span>官方事件內容已有新版，請重新確認。</span>")}
              </div>
            `)
          : ""}
        <details class="school-event-source">
          <summary>查看官方原文</summary>
          <p>${event.sourceText}</p>
        </details>
        <div class="school-event-detail-actions">
          <button class="button primary full" type="button" data-event-handle>
            ${event.userStatus === "handled" ? "恢復為尚未處理" : "標記已處理"}
          </button>
          <button class="button secondary full" type="button" data-event-reminders>管理提醒</button>
          <button class="button secondary full" type="button" data-event-snooze>明天再提醒</button>
          <button class="button ghost full" type="button" data-event-export>加入 Apple 行事曆</button>
          <button class="button ghost full" type="button" data-event-hide>
            ${event.isHidden ? "恢復顯示事件" : "隱藏事件"}
          </button>
          ${officialUrl
            ? raw(html`<a class="button ghost full" href="${officialUrl}" target="_blank" rel="noopener noreferrer">查看官方來源</a>`)
            : ""}
        </div>
      </article>
    `,
  });

  qs("[data-event-handle]", sheet)?.addEventListener("click", () => {
    markSchoolCalendarEventHandled(event.id, event.userStatus !== "handled");
    closeSheet(() => {
      renderSchoolCalendar(root);
      showToast(event.userStatus === "handled" ? "已恢復為尚未處理" : "已標記處理完成");
    });
  });
  qs("[data-event-hide]", sheet)?.addEventListener("click", () => {
    hideSchoolCalendarEvent(event.id, !event.isHidden);
    closeSheet(() => {
      renderSchoolCalendar(root);
      showToast(event.isHidden ? "已恢復顯示事件" : "已隱藏事件");
    });
  });
  qs("[data-event-snooze]", sheet)?.addEventListener("click", () => {
    snoozeSchoolCalendarReminder(event.id, tomorrowKey());
    closeSheet(() => {
      renderSchoolCalendar(root);
      showToast("會在明天再次提醒");
    });
  });
  qs("[data-event-reminders]", sheet)?.addEventListener("click", () => openReminderEditor(event.id, root));
  qs("[data-event-export]", sheet)?.addEventListener("click", () => {
    exportEvents([getSchoolCalendarEvent(event.id)], `${event.id}.ics`);
  });
}

function openReminderEditor(eventId, root) {
  const event = getSchoolCalendarEvent(eventId);
  if (!event) return;
  const options = [14, 7, 3, 1, 0];
  const sheet = openSheet({
    title: "管理提醒",
    body: html`
      <div class="school-reminder-editor">
        <p>${event.title}</p>
        ${options.map((offset) => raw(html`
          <label class="settings-row">
            <span>${offset ? `${offset} 天前` : "當天"}</span>
            <input type="checkbox" value="${offset}" ${event.reminderPreset.includes(offset) ? raw("checked") : ""} />
          </label>
        `))}
        <label class="settings-row">
          <span>啟用此事件提醒</span>
          <input type="checkbox" data-reminders-enabled ${event.remindersEnabled !== false ? raw("checked") : ""} />
        </label>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-reminder-dismiss>關閉提醒</button>
      <button class="button primary" type="button" data-reminder-save>儲存</button>
    `,
  });
  qs("[data-reminder-save]", sheet)?.addEventListener("click", () => {
    const offsets = [...sheet.querySelectorAll('input[type="checkbox"][value]:checked')]
      .map((input) => Number(input.value));
    updateSchoolCalendarEventState(eventId, {
      reminderPreset: offsets,
      remindersEnabled: qs("[data-reminders-enabled]", sheet)?.checked,
      reminderState: "scheduled",
      snoozedUntil: null,
    });
    closeSheet(() => closeSheet(() => {
      showToast("已更新校務提醒");
      renderSchoolCalendar(root);
    }));
  });
  qs("[data-reminder-dismiss]", sheet)?.addEventListener("click", () => {
    dismissSchoolCalendarReminder(eventId);
    closeSheet(() => closeSheet(() => {
      showToast("已關閉這個事件的提醒");
      renderSchoolCalendar(root);
    }));
  });
}

function openCalendarExportSheet(root) {
  const calendar = getSchoolCalendarState();
  const currentSemesterEvents = selectSchoolCalendarEvents({
    includeHidden: false,
    semester: calendar.ui.semester,
    filter: "all",
    searchQuery: "",
  });
  const sheet = openSheet({
    title: "匯出 Apple 行事曆",
    body: html`
      <div class="school-export-options">
        <p>下載標準 .ics 檔後，可在 iPhone 的分享選單中選擇「行事曆」。</p>
        <button class="settings-action" type="button" data-export-scope="all">匯出全部校務事件</button>
        <button class="settings-action" type="button" data-export-scope="current">匯出目前學期</button>
      </div>
    `,
  });
  sheet.querySelectorAll("[data-export-scope]").forEach((button) => {
    button.addEventListener("click", () => {
      const events = button.dataset.exportScope === "all"
        ? calendar.events.filter((event) => !event.isHidden)
        : currentSemesterEvents;
      const filename = button.dataset.exportScope === "all"
        ? "flowday-stust-115-full-year.ics"
        : `flowday-stust-${calendar.ui.semester}.ics`;
      exportEvents(events, filename);
    });
  });
}

function exportEvents(events, filename) {
  try {
    const result = downloadSchoolCalendarIcs(events.filter(Boolean), { filename });
    if (!result.ok) {
      openSheet({
        title: "無法直接下載",
        body: html`
          <p>目前瀏覽器不支援直接開啟 .ics。請手動選取下列內容，儲存成副檔名為 .ics 的檔案後再用 Apple 行事曆開啟。</p>
          <textarea class="school-ics-fallback" readonly>${result.content}</textarea>
        `,
      });
      reportIssue({
        type: "school-calendar-export",
        location: "校務行事曆 → Apple Calendar",
        blockedAction: "直接下載 ICS",
        reason: "目前瀏覽器不支援 Blob 檔案下載",
        recommendation: "使用畫面提供的 ICS 文字手動儲存，或改用 Safari 開啟。",
      });
      return;
    }
    showToast("已建立 Apple 行事曆檔案");
  } catch (error) {
    reportIssue({
      type: "school-calendar-export",
      location: "校務行事曆 → Apple Calendar",
      blockedAction: "匯出校務事件",
      reason: "ICS 檔案建立期間發生中斷",
      recommendation: "事件資料仍會保留；請重新匯出一次。",
      error,
    });
    showToast("目前無法匯出 Apple 行事曆");
  }
}

export function acknowledgeReminderAndRefresh(eventId, root) {
  acknowledgeSchoolCalendarReminder(eventId);
  renderSchoolCalendar(root);
}
