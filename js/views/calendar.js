import { icon } from "../components/icons.js";
import { backHeader } from "../components/ui.js";
import {
  addLocalDays,
  agendaItemsForDate,
  agendaMonthMatrix,
  agendaWeekDays,
  groupAgendaByDate,
  moveAgendaMonth,
} from "../agenda/selectors.js";
import {
  agendaItemMarkup,
  agendaPeriodNavigation,
  inlineAgendaEmpty,
} from "../agenda/presentation.js";
import { formatLocalDate, localDateKey } from "../utils/date.js";
import { parseLocalDate } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function calendarMonthLabel(monthKey) {
  const [year, month] = String(monthKey).split("-").map(Number);
  return new Intl.DateTimeFormat("zh-TW", {
    year: "numeric",
    month: "long",
  }).format(new Date(year, month - 1, 1, 12));
}

function weekdayLabels(weekStart) {
  const labels = ["日", "一", "二", "三", "四", "五", "六"];
  return weekStart === "sunday" ? labels : [...labels.slice(1), labels[0]];
}

function selectedDateForMonth(monthKey, selectedDate, reference) {
  if (String(selectedDate).startsWith(`${monthKey}-`)) return selectedDate;
  const today = localDateKey(reference);
  return today.startsWith(`${monthKey}-`) ? today : `${monthKey}-01`;
}

export const CALENDAR_MODES = Object.freeze([
  { key: "month", label: "月" },
  { key: "week", label: "週" },
  { key: "day", label: "日" },
  { key: "timeline", label: "時間軸" },
]);

export const CALENDAR_TYPE_FILTERS = Object.freeze([
  Object.freeze({ key: "assignment", label: "作業" }),
  Object.freeze({ key: "course", label: "課程" }),
  Object.freeze({ key: "exam", label: "考試" }),
  Object.freeze({ key: "school", label: "校務" }),
  Object.freeze({ key: "holiday", label: "放假" }),
  Object.freeze({ key: "reminder", label: "提醒" }),
  Object.freeze({ key: "personal", label: "個人行程" }),
  Object.freeze({ key: "project", label: "專案" }),
  Object.freeze({ key: "other", label: "其他" }),
]);

const CALENDAR_TYPE_KEYS = Object.freeze(
  CALENDAR_TYPE_FILTERS.map((type) => type.key),
);

export function calendarItemTypeKey(item = {}) {
  const thingType = String(item.metadata?.thingType ?? "");
  if (["assignment", "assignment-task"].includes(item.sourceType)
    || thingType === "assignment"
    || item.category === "assignment-plan") return "assignment";
  if (item.sourceType === "timetable" || thingType === "course-session") return "course";
  if (thingType === "exam" || item.category === "exam") return "exam";
  if (item.category === "holiday" || item.categoryLabel === "放假") return "holiday";
  if (item.sourceType === "school-event" || thingType === "school-event") return "school";
  if (thingType === "reminder" || item.category === "reminder") return "reminder";
  if (thingType === "personal-event" || item.category === "personal-event") return "personal";
  if (thingType === "project-stage" || item.category === "project-stage") return "project";
  return "other";
}

function normalizedVisibleTypeKeys(value) {
  if (!value || value === "all") return [...CALENDAR_TYPE_KEYS];
  if (value === "none") return [];
  const candidates = Array.isArray(value) ? value : String(value).split(",");
  return CALENDAR_TYPE_KEYS.filter((key) => candidates.includes(key));
}

export function serializeCalendarTypeKeys(keys = []) {
  const selected = new Set(keys);
  const normalized = CALENDAR_TYPE_KEYS.filter((key) => selected.has(key));
  if (normalized.length === CALENDAR_TYPE_KEYS.length) return "all";
  return normalized.length ? normalized.join(",") : "none";
}

function calendarCourseOptions(courses, items) {
  const values = new Map();
  courses.forEach((course) => {
    if (!course?.id || !course?.name) return;
    values.set(String(course.id), {
      id: String(course.id),
      name: String(course.name),
    });
  });
  items.forEach((item) => {
    if (!item.courseId || !item.courseName || values.has(item.courseId)) return;
    values.set(item.courseId, { id: item.courseId, name: item.courseName });
  });
  return [...values.values()].sort((left, right) => (
    left.name.localeCompare(right.name, "zh-Hant") || left.id.localeCompare(right.id)
  ));
}

function normalizedCalendarMode(value) {
  return CALENDAR_MODES.some((mode) => mode.key === value) ? value : "month";
}

function calendarPeriodLabel(mode, monthLabel, selectedDate, weekDays) {
  if (mode === "month") return monthLabel;
  if (mode === "week") {
    const first = weekDays[0]?.date;
    const last = weekDays.at(-1)?.date;
    return first && last ? `${formatLocalDate(first)}－${formatLocalDate(last)}` : "本週";
  }
  return formatLocalDate(selectedDate, {
    year: "numeric",
    weekday: "long",
  });
}

export function calendarViewModel({
  items = [],
  courses = [],
  reference = new Date(),
  month = "",
  selectedDate = "",
  weekStart = "monday",
  includeCompleted = true,
  mode = "month",
  visibleTypes = "all",
  courseId = "",
} = {}) {
  const monthKey = /^\d{4}-\d{2}$/.test(String(month))
    ? month
    : localDateKey(reference).slice(0, 7);
  const activeDate = selectedDateForMonth(monthKey, selectedDate, reference);
  const candidateItems = includeCompleted
    ? items
    : items.filter((item) => !item.completed);
  const visibleTypeKeys = normalizedVisibleTypeKeys(visibleTypes);
  const visibleTypeSet = new Set(visibleTypeKeys);
  const courseOptions = calendarCourseOptions(courses, candidateItems);
  const activeCourseId = courseOptions.some((course) => course.id === courseId)
    ? courseId
    : "";
  const filteredItems = candidateItems.filter((item) => (
    visibleTypeSet.has(calendarItemTypeKey(item))
    && (!activeCourseId || item.courseId === activeCourseId)
  ));
  const cells = agendaMonthMatrix(monthKey, filteredItems, {
    weekStart,
    includeCompleted: true,
  });
  const selectedItems = agendaItemsForDate(filteredItems, activeDate, {
    includeCompleted: true,
  });
  const activeMode = normalizedCalendarMode(mode);
  const weekDays = agendaWeekDays(parseLocalDate(activeDate), weekStart);
  const weekGroups = groupAgendaByDate(filteredItems, weekDays);
  const allDayItems = selectedItems.filter((item) => item.allDay || !item.startTime);
  const timedItems = selectedItems.filter((item) => !item.allDay && item.startTime);
  const monthLabel = calendarMonthLabel(monthKey);
  const hiddenTypeCount = CALENDAR_TYPE_KEYS.length - visibleTypeKeys.length;
  const activeCourse = courseOptions.find((course) => course.id === activeCourseId) ?? null;
  const typeFilters = CALENDAR_TYPE_FILTERS.map((type) => Object.freeze({
    ...type,
    visible: visibleTypeSet.has(type.key),
    count: candidateItems.filter((item) => calendarItemTypeKey(item) === type.key).length,
  }));
  return Object.freeze({
    month: monthKey,
    monthLabel,
    mode: activeMode,
    modes: CALENDAR_MODES,
    periodLabel: calendarPeriodLabel(activeMode, monthLabel, activeDate, weekDays),
    selectedDate: activeDate,
    weekdayLabels: weekdayLabels(weekStart),
    cells,
    selectedItems,
    allDayItems,
    timedItems,
    weekGroups,
    visibleTypes: serializeCalendarTypeKeys(visibleTypeKeys),
    visibleTypeKeys: Object.freeze(visibleTypeKeys),
    typeFilters: Object.freeze(typeFilters),
    hiddenTypeCount,
    courseId: activeCourseId,
    activeCourse,
    courseOptions: Object.freeze(courseOptions.map(Object.freeze)),
    activeFilterCount: (hiddenTypeCount ? 1 : 0) + (activeCourseId ? 1 : 0),
    totalItemCount: candidateItems.length,
    filteredItemCount: filteredItems.length,
    filterSummary: [
      hiddenTypeCount ? `顯示 ${visibleTypeKeys.length}/${CALENDAR_TYPE_KEYS.length} 種類型` : "全部類型",
      activeCourse?.name ?? "所有課程",
    ].join("・"),
    monthItemCount: new Set(
      cells.flatMap((cell) => cell?.items.map((item) => item.id) ?? []),
    ).size,
  });
}

export function calendarOpenItemMap(model) {
  const visibleItems = model.mode === "week"
    ? model.weekGroups.flatMap((group) => group.items)
    : model.selectedItems;
  return new Map(visibleItems.map((item) => [item.id, item]));
}

function calendarModeControl(model) {
  return raw(html`
    <div class="calendar-mode-control" role="group" aria-label="行事曆顯示模式">
      ${model.modes.map((mode) => raw(html`
        <button
          type="button"
          data-calendar-mode="${mode.key}"
          aria-pressed="${model.mode === mode.key}"
          class="${model.mode === mode.key ? "is-selected" : ""}"
        >${mode.label}</button>
      `))}
    </div>
  `);
}

function calendarFilterControl(model) {
  return raw(html`
    <div class="calendar-filter-bar">
      <button
        class="button secondary calendar-filter-button"
        type="button"
        data-calendar-filter-open
        aria-label="篩選行事曆，目前${model.filterSummary}"
      >
        ${raw(icon("filter"))}
        <span>篩選${model.activeFilterCount ? ` ${model.activeFilterCount}` : ""}</span>
      </button>
      <span class="calendar-filter-summary" aria-live="polite">${model.filterSummary}</span>
      ${model.activeFilterCount ? raw(html`
        <button class="text-button" type="button" data-calendar-filter-clear>清除</button>
      `) : ""}
    </div>
  `);
}

export function calendarFilterSheetMarkup(model) {
  return html`
    <div class="calendar-filter-sheet-content">
      <fieldset class="calendar-filter-section">
        <legend>顯示類型</legend>
        <p>關閉類型只會暫時隱藏，不會修改或刪除行程。</p>
        <div class="settings-group">
          ${model.typeFilters.map((type) => raw(html`
            <label class="settings-row">
              <span>${type.label}<small>${type.count} 項</small></span>
              <input
                type="checkbox"
                name="calendarType"
                value="${type.key}"
                ${type.visible ? raw("checked") : ""}
              />
            </label>
          `))}
        </div>
      </fieldset>
      <fieldset class="calendar-filter-section">
        <legend>課程</legend>
        <div class="settings-group">
          <label class="settings-row">
            <span>所有課程</span>
            <input type="radio" name="calendarCourse" value="" ${model.courseId ? "" : raw("checked")} />
          </label>
          ${model.courseOptions.map((course) => raw(html`
            <label class="settings-row">
              <span>${course.name}</span>
              <input
                type="radio"
                name="calendarCourse"
                value="${course.id}"
                ${course.id === model.courseId ? raw("checked") : ""}
              />
            </label>
          `))}
        </div>
      </fieldset>
      <button class="button ghost full" type="button" data-calendar-filter-reset>恢復全部顯示</button>
    </div>
  `;
}

function monthGridMarkup(model, today) {
  return raw(html`
    <div class="agenda-calendar-legend" aria-label="月曆圖例">
      <span><i class="is-today"></i>今天</span>
      <span><i class="has-items"></i>有行程及數量</span>
      <span><i class="is-selected"></i>已選取</span>
    </div>
    <div class="agenda-month-grid" role="grid" aria-label="${model.monthLabel}">
      ${model.weekdayLabels.map((label) => raw(html`
        <span class="agenda-weekday" role="columnheader">週${label}</span>
      `))}
      ${model.cells.map((cell) => cell
        ? raw(html`
            <span role="gridcell">
              <button
                class="agenda-month-day ${cell.date === model.selectedDate ? "is-selected" : ""} ${cell.date === today ? "is-today" : ""}"
                type="button"
                data-agenda-date="${cell.date}"
                aria-pressed="${cell.date === model.selectedDate}"
                ${cell.date === today ? raw('aria-current="date"') : ""}
                aria-label="${formatLocalDate(cell.date, {
                  year: "numeric",
                  weekday: "long",
                })}，${cell.items.length} 項行程"
              >
                <span>${cell.day}</span>
                ${cell.items.length
                  ? raw(html`<small aria-hidden="true">${cell.items.length}</small>`)
                  : ""}
              </button>
            </span>
          `)
        : raw('<span class="agenda-month-empty" role="gridcell" aria-hidden="true"></span>'))}
    </div>
  `);
}

function calendarDayItemsMarkup(items, onOpenItem) {
  const allDayItems = items.filter((item) => item.allDay || !item.startTime);
  const timedItems = items.filter((item) => !item.allDay && item.startTime);
  return raw(html`
    <div class="calendar-day-sections">
      ${allDayItems.length ? raw(html`
        <section class="calendar-day-kind" aria-label="全天行程">
          <div class="calendar-day-kind-heading"><h3>全天</h3><span>${allDayItems.length} 項</span></div>
          <div class="agenda-item-list">
            ${allDayItems.map((item) => agendaItemMarkup(item, { onOpenItem }))}
          </div>
        </section>
      `) : ""}
      ${timedItems.length ? raw(html`
        <section class="calendar-day-kind" aria-label="有時間行程">
          <div class="calendar-day-kind-heading"><h3>依時間</h3><span>${timedItems.length} 項</span></div>
          <div class="agenda-timeline-list">
            ${timedItems.map((item) => raw(html`
              <div class="agenda-timeline-row">
                <time datetime="${item.startDate}T${item.startTime}">${item.startTime}</time>
                ${agendaItemMarkup(item, { onOpenItem })}
              </div>
            `))}
          </div>
        </section>
      `) : ""}
    </div>
  `);
}

function calendarEmptyMarkup(model, onCreate, { scope = "day" } = {}) {
  const filtering = model.activeFilterCount > 0;
  return inlineAgendaEmpty({
    title: filtering
      ? `${scope === "week" ? "本週" : "這天"}沒有符合篩選的行程`
      : `${scope === "week" ? "本週" : "這天"}沒有行程`,
    description: filtering
      ? `目前套用：${model.filterSummary}`
      : "選擇其他日期，或新增一項安排。",
    actionLabel: filtering
      ? "清除篩選"
      : typeof onCreate === "function" ? "新增安排" : "",
    action: filtering
      ? "reset-calendar-filters"
      : typeof onCreate === "function" ? "create" : "",
  });
}

function weekGridMarkup(model, today, onOpenItem, onCreate) {
  const visibleGroups = model.weekGroups.filter((group) => group.items.length);
  return raw(html`
    <div class="agenda-day-strip calendar-week-strip" aria-label="選擇本週日期">
      ${model.weekGroups.map((group) => raw(html`
        <button
          class="agenda-day-chip ${group.date === model.selectedDate ? "is-selected" : ""}"
          type="button"
          data-agenda-date="${group.date}"
          aria-pressed="${group.date === model.selectedDate}"
          ${group.date === today ? raw('aria-current="date"') : ""}
          aria-label="${group.label}，${group.items.length} 項行程"
        >
          <span>${group.shortWeekday}</span>
          <strong>${group.day}</strong>
          ${group.items.length ? raw(html`<small>${group.items.length}</small>`) : ""}
        </button>
      `))}
    </div>
    <div class="calendar-week-groups">
      ${visibleGroups.map((group) => raw(html`
        <section aria-labelledby="calendar-week-${group.date}">
          <div class="section-heading">
            <h2 id="calendar-week-${group.date}">${group.label}</h2>
            <span class="section-count">${group.items.length} 項</span>
          </div>
          ${calendarDayItemsMarkup(group.items, onOpenItem)}
        </section>
      `))}
      ${visibleGroups.length ? "" : calendarEmptyMarkup(model, onCreate, { scope: "week" })}
    </div>
  `);
}

function timelineMarkup(model, onOpenItem, onCreate) {
  return raw(html`
    <div class="agenda-timeline" aria-label="${model.periodLabel}時間軸">
      ${model.selectedItems.length
        ? calendarDayItemsMarkup(model.selectedItems, onOpenItem)
        : calendarEmptyMarkup(model, onCreate)}
    </div>
  `);
}

export function calendarViewMarkup(model, {
  onCreate = null,
  onOpenItem = null,
  reference = new Date(),
} = {}) {
  const today = localDateKey(reference);
  return html`
    <div class="page agenda-page calendar-page">
      ${backHeader("行事曆", "/more", raw(html`
        <span class="header-actions">
          <button class="text-button" type="button" data-agenda-today>今天</button>
          ${typeof onCreate === "function" ? raw(html`
            <button class="icon-button" type="button" data-calendar-create aria-label="新增安排">
              ${raw(icon("plus"))}
            </button>
          `) : ""}
        </span>
      `))}
      <p class="page-context-count">${model.mode === "month" ? `${model.monthItemCount} 項行程` : model.periodLabel}</p>
      ${calendarModeControl(model)}
      ${calendarFilterControl(model)}
      ${agendaPeriodNavigation({
        label: model.periodLabel,
        previousLabel: model.mode === "month" ? "查看上個月" : model.mode === "week" ? "查看上一週" : "查看前一天",
        nextLabel: model.mode === "month" ? "查看下個月" : model.mode === "week" ? "查看下一週" : "查看後一天",
      })}
      ${model.mode === "month"
        ? monthGridMarkup(model, today)
        : model.mode === "week"
          ? weekGridMarkup(model, today, onOpenItem, onCreate)
          : model.mode === "timeline"
            ? timelineMarkup(model, onOpenItem, onCreate)
            : ""}
      ${["week", "timeline"].includes(model.mode) ? "" : raw(html`
        <section
          class="agenda-selected-date"
          aria-labelledby="agenda-selected-heading"
        >
          <div class="section-heading">
            <h2 id="agenda-selected-heading">${formatLocalDate(model.selectedDate, {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}</h2>
            <span class="section-count">${model.selectedItems.length} 項</span>
          </div>
          ${model.selectedItems.length
            ? calendarDayItemsMarkup(model.selectedItems, onOpenItem)
            : calendarEmptyMarkup(model, onCreate)}
        </section>
      `)}
    </div>
  `;
}

export function renderCalendar(root, options = {}) {
  const state = {
    items: options.items ?? [],
    courses: options.courses ?? [],
    reference: options.reference ?? new Date(),
    month: options.month ?? "",
    selectedDate: options.selectedDate ?? "",
    weekStart: options.weekStart ?? "monday",
    includeCompleted: options.includeCompleted !== false,
    mode: options.mode ?? "month",
    visibleTypes: options.visibleTypes ?? "all",
    courseId: options.courseId ?? "",
  };

  const paint = ({ focusDate = false } = {}) => {
    const model = calendarViewModel(state);
    state.month = model.month;
    state.selectedDate = model.selectedDate;
    state.mode = model.mode;
    state.visibleTypes = model.visibleTypes;
    state.courseId = model.courseId;
    setHTML(root, calendarViewMarkup(model, {
      ...options,
      reference: state.reference,
    }));
    root.querySelectorAll("[data-agenda-period]").forEach((button) => {
      button.addEventListener("click", () => {
        const direction = Number(button.dataset.agendaPeriod);
        if (state.mode === "month") {
          state.month = moveAgendaMonth(state.month, direction);
          state.selectedDate = `${state.month}-01`;
        } else {
          const amount = state.mode === "week" ? direction * 7 : direction;
          state.selectedDate = localDateKey(addLocalDays(
            parseLocalDate(state.selectedDate),
            amount,
          ));
          state.month = state.selectedDate.slice(0, 7);
        }
        options.onStateChange?.({
          month: state.month,
          selectedDate: state.selectedDate,
          mode: state.mode,
        });
        paint({ focusDate: true });
      });
    });
    root.querySelectorAll("[data-calendar-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        state.mode = button.dataset.calendarMode;
        options.onStateChange?.({ mode: state.mode });
        paint({ focusDate: true });
      });
    });
    root.querySelector("[data-calendar-filter-open]")?.addEventListener("click", async () => {
      const { closeSheet, openSheet } = await import("../modals/sheet.js");
      const sheet = openSheet({
        title: "篩選行事曆",
        initialFocus: "title",
        className: "calendar-filter-sheet",
        body: calendarFilterSheetMarkup(model),
        footer: html`
          <button class="button secondary" type="button" data-calendar-filter-cancel>取消</button>
          <button class="button primary" type="button" data-calendar-filter-apply>套用</button>
        `,
      });
      const layer = sheet.parentElement;
      qs("[data-calendar-filter-reset]", sheet)?.addEventListener("click", () => {
        sheet.querySelectorAll('input[name="calendarType"]').forEach((input) => {
          input.checked = true;
        });
        const allCourses = qs('input[name="calendarCourse"][value=""]', sheet);
        if (allCourses) allCourses.checked = true;
      });
      qs("[data-calendar-filter-cancel]", layer)?.addEventListener("click", () => closeSheet());
      qs("[data-calendar-filter-apply]", layer)?.addEventListener("click", () => {
        const selectedTypes = [...sheet.querySelectorAll('input[name="calendarType"]:checked')]
          .map((input) => input.value);
        state.visibleTypes = serializeCalendarTypeKeys(selectedTypes);
        state.courseId = qs('input[name="calendarCourse"]:checked', sheet)?.value ?? "";
        options.onStateChange?.({
          visibleTypes: state.visibleTypes,
          courseId: state.courseId,
        });
        closeSheet(() => paint());
      });
    });
    const clearFilters = () => {
      state.visibleTypes = "all";
      state.courseId = "";
      options.onStateChange?.({
        visibleTypes: state.visibleTypes,
        courseId: state.courseId,
      });
      paint();
    };
    root.querySelector("[data-calendar-filter-clear]")?.addEventListener("click", clearFilters);
    root.querySelector("[data-agenda-today]")?.addEventListener("click", () => {
      state.reference = new Date();
      state.month = localDateKey(state.reference).slice(0, 7);
      state.selectedDate = localDateKey(state.reference);
      options.onStateChange?.({
        month: state.month,
        selectedDate: state.selectedDate,
        mode: state.mode,
      });
      paint({ focusDate: true });
    });
    root.querySelector("[data-calendar-create]")?.addEventListener("click", () => {
      options.onCreate?.(state.selectedDate);
    });
    root.querySelectorAll("[data-agenda-date]").forEach((button) => {
      button.addEventListener("click", () => {
        state.selectedDate = button.dataset.agendaDate;
        options.onStateChange?.({
          month: state.month,
          selectedDate: state.selectedDate,
          mode: state.mode,
        });
        paint({ focusDate: true });
      });
    });
    if (typeof options.onOpenItem === "function") {
      const openItems = calendarOpenItemMap(model);
      root.querySelectorAll("[data-agenda-open]").forEach((control) => {
        control.addEventListener("click", (event) => {
          event.preventDefault();
          const item = openItems.get(control.dataset.agendaOpen);
          if (item) options.onOpenItem(item);
        });
      });
    }
    root.querySelector('[data-agenda-empty-action="create"]')?.addEventListener("click", () => {
      options.onCreate?.(state.selectedDate);
    });
    root.querySelector('[data-agenda-empty-action="reset-calendar-filters"]')
      ?.addEventListener("click", clearFilters);
    if (focusDate) {
      requestAnimationFrame(() => {
        root.querySelector(`[data-agenda-date="${state.selectedDate}"]`)?.focus({
          preventScroll: true,
        });
        root.querySelector(".agenda-selected-date")?.scrollIntoView({
          block: "nearest",
          behavior: "auto",
        });
      });
    }
  };

  paint();
}
