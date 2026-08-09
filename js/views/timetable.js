import { pageHeader } from "../components/ui.js";
import {
  addLocalDays,
  agendaItemsForDate,
  agendaWeekDays,
  materializeTimetableEntries,
} from "../agenda/selectors.js";
import {
  agendaItemMarkup,
  agendaPeriodNavigation,
  inlineAgendaEmpty,
} from "../agenda/presentation.js";
import { formatLocalDate, localDateKey, parseLocalDate } from "../utils/date.js";
import { html, raw, setHTML } from "../utils/dom.js";

function timetablePeriodLabel(days) {
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  if (!first || !last) return "本週";
  return `${formatLocalDate(first)}－${formatLocalDate(last)}`;
}

function selectedDateForTimetable(days, selectedDate, reference) {
  if (days.some((day) => day.date === selectedDate)) return selectedDate;
  const today = localDateKey(reference);
  return days.some((day) => day.date === today) ? today : days[0]?.date ?? "";
}

function localClockValue(date, time = "00:00") {
  return `${String(date ?? "")}T${String(time ?? "00:00").padStart(5, "0")}`;
}

function timetableTemporalState(items = [], reference = new Date()) {
  const referenceDate = localDateKey(reference);
  const referenceTime = `${String(reference.getHours()).padStart(2, "0")}:${String(reference.getMinutes()).padStart(2, "0")}`;
  const referenceClock = localClockValue(referenceDate, referenceTime);
  const availableItems = items
    .filter((item) => item?.status !== "cancelled")
    .filter((item) => item?.metadata?.exceptionType !== "cancelled")
    .filter((item) => item?.startDate && item?.startTime)
    .sort((left, right) => (
      localClockValue(left.startDate, left.startTime)
        .localeCompare(localClockValue(right.startDate, right.startTime))
      || left.id.localeCompare(right.id)
    ));
  const currentItemIds = availableItems
    .filter((item) => (
      item.startDate === referenceDate
      && item.endTime
      && item.startTime <= referenceTime
      && referenceTime < item.endTime
    ))
    .map((item) => item.id);
  const nextItem = availableItems.find(
    (item) => localClockValue(item.startDate, item.startTime) > referenceClock,
  );
  return Object.freeze({
    currentItemIds: Object.freeze(currentItemIds),
    nextItemId: nextItem?.id ?? "",
  });
}

export const TIMETABLE_MODES = Object.freeze([
  { key: "week", label: "整週" },
  { key: "today", label: "今日" },
  { key: "list", label: "列表" },
  { key: "semester", label: "學期" },
]);

function normalizedTimetableMode(value) {
  return TIMETABLE_MODES.some((mode) => mode.key === value) ? value : "week";
}

function weekdayLabel(value) {
  const labels = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const aliases = { 日: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const numeric = Number.isInteger(value) ? value : aliases[String(value ?? "")];
  return labels[numeric] ?? "未設定星期";
}

function semesterRuleEntries(entries = []) {
  const uniqueEntries = new Map();
  entries
    .filter((entry) => entry && typeof entry === "object")
    .forEach((entry, index) => {
      const key = String(entry.metadata?.recurringSourceId ?? entry.sourceId ?? entry.id ?? index);
      if (!uniqueEntries.has(key)) uniqueEntries.set(key, entry);
    });
  return [...uniqueEntries.values()]
    .map((entry, index) => ({
      id: String(entry.id ?? `semester-rule-${index}`),
      title: String(entry.title ?? entry.courseName ?? "未命名課程"),
      weekdayLabel: weekdayLabel(entry.weekday),
      startTime: String(entry.startTime ?? ""),
      endTime: String(entry.endTime ?? ""),
      room: String(entry.room ?? entry.metadata?.room ?? ""),
      weekRule: entry.weekPattern === "odd" || entry.oddWeek
        ? "單週"
        : entry.weekPattern === "even" || entry.evenWeek
          ? "雙週"
          : entry.weekPattern === "specific" && Array.isArray(entry.weeks) && entry.weeks.length
            ? `第 ${entry.weeks.join("、")} 週`
            : "每週",
      route: String(entry.route ?? ""),
    }))
    .sort((left, right) => (
      left.weekdayLabel.localeCompare(right.weekdayLabel, "zh-Hant")
      || left.startTime.localeCompare(right.startTime)
      || left.title.localeCompare(right.title, "zh-Hant")
    ));
}

export function timetableViewModel({
  items = [],
  entries = [],
  reference = new Date(),
  selectedDate = "",
  weekStart = "monday",
  mode = "week",
  now = reference,
} = {}) {
  const days = agendaWeekDays(reference, weekStart);
  const activeDate = selectedDateForTimetable(days, selectedDate, reference);
  const timetableItems = [
    ...items,
    ...materializeTimetableEntries(entries, { reference, weekStart }),
  ];
  const groups = days.map((day) => ({
    ...day,
    items: agendaItemsForDate(timetableItems, day.date),
  }));
  const activeMode = normalizedTimetableMode(mode);
  const allItems = groups.flatMap((group) => group.items);
  const temporalState = timetableTemporalState(allItems, now);
  return Object.freeze({
    days,
    groups,
    selectedDate: activeDate,
    periodLabel: timetablePeriodLabel(days),
    selectedItems: agendaItemsForDate(timetableItems, activeDate),
    allItems,
    currentItemIds: temporalState.currentItemIds,
    nextItemId: temporalState.nextItemId,
    semesterEntries: semesterRuleEntries(entries),
    mode: activeMode,
    modes: TIMETABLE_MODES,
  });
}

function timetableItemSignals(model, item) {
  const isCurrent = model.currentItemIds.includes(item.id);
  const isNext = !isCurrent && model.nextItemId === item.id;
  const changeLabel = item.statusLabel && item.statusLabel !== "正常上課"
    ? item.statusLabel
    : "";
  return Object.freeze({ isCurrent, isNext, changeLabel });
}

function timetableModeControl(model) {
  return raw(html`
    <div class="calendar-mode-control timetable-mode-control" role="group" aria-label="課表顯示模式">
      ${model.modes.map((mode) => raw(html`
        <button
          type="button"
          data-timetable-mode="${mode.key}"
          aria-pressed="${model.mode === mode.key}"
          class="${model.mode === mode.key ? "is-selected" : ""}"
        >${mode.label}</button>
      `))}
    </div>
  `);
}

function timetableWeekMarkup(model, onOpenItem) {
  return raw(html`
    <div class="timetable-week-overview" aria-label="整週課表">
      ${model.groups.map((group) => raw(html`
        <section aria-labelledby="timetable-week-${group.date}">
          <header>
            <strong id="timetable-week-${group.date}">${group.shortWeekday}</strong>
            <span>${group.day}</span>
          </header>
          ${group.items.length
            ? raw(html`
                <div class="timetable-week-items">
                  ${group.items.map((item) => {
                    const signals = timetableItemSignals(model, item);
                    const temporalLabel = signals.isCurrent
                      ? "正在上課"
                      : signals.isNext
                        ? "下一堂"
                        : "";
                    return raw(html`
                    <button
                      type="button"
                      data-agenda-open="${item.id}"
                      aria-label="${[temporalLabel, item.accessibilityLabel].filter(Boolean).join("，")}"
                      class="timetable-week-item ${signals.isCurrent ? "is-current" : ""} ${signals.isNext ? "is-next" : ""} ${signals.changeLabel ? "has-change" : ""}"
                    >
                      ${(temporalLabel || signals.changeLabel) ? raw(html`
                        <span class="timetable-week-item-signals">
                          ${temporalLabel ? raw(html`<small class="timetable-temporal-label">${temporalLabel}</small>`) : ""}
                          ${signals.changeLabel ? raw(html`<small class="timetable-change-label">${signals.changeLabel}</small>`) : ""}
                        </span>
                      `) : ""}
                      <time>${item.startTime || "全天"}</time>
                      <strong>${item.title}</strong>
                      ${item.metadata?.room ? raw(html`<small>${item.metadata.room}</small>`) : ""}
                    </button>
                  `);
                  })}
                </div>
              `)
            : raw(html`<span class="timetable-free-slot">空堂</span>`)}
        </section>
      `))}
    </div>
  `);
}

function timetableListMarkup(model, onOpenItem) {
  const groups = model.groups.filter((group) => group.items.length);
  return groups.length
    ? raw(html`
        <div class="calendar-week-groups timetable-list-groups">
          ${groups.map((group) => raw(html`
            <section aria-labelledby="timetable-list-${group.date}">
              <div class="section-heading">
                <h2 id="timetable-list-${group.date}">${group.label}</h2>
                <span class="section-count">${group.items.length} 堂</span>
              </div>
              <div class="agenda-item-list">
                ${group.items.map((item) => agendaItemMarkup(item, { onOpenItem }))}
              </div>
            </section>
          `))}
        </div>
      `)
    : inlineAgendaEmpty({
        title: "這週沒有課",
        description: "可從課程頁加入上課時間。",
      });
}

function timetableSemesterMarkup(model) {
  return model.semesterEntries.length
    ? raw(html`
        <div class="timetable-semester-list" aria-label="學期課表規則">
          ${model.semesterEntries.map((entry) => raw(html`
            <article class="timetable-semester-row">
              <div>
                <span>${entry.weekdayLabel}・${entry.weekRule}</span>
                <strong>${entry.title}</strong>
                <small>${entry.startTime || "未設定時間"}${entry.endTime ? `－${entry.endTime}` : ""}${entry.room ? `・${entry.room}` : ""}</small>
              </div>
            </article>
          `))}
        </div>
      `)
    : inlineAgendaEmpty({
        title: "尚未建立學期課表",
        description: "課程資料不會被自動推測；請從課程頁加入上課規則。",
      });
}

export function timetableViewMarkup(model, {
  onCreate = null,
  onOpenItem = null,
  reference = new Date(),
} = {}) {
  const today = localDateKey(reference);
  const selectedDay = model.groups.find((group) => group.date === model.selectedDate);
  return html`
    <div class="page agenda-page timetable-page">
      ${pageHeader({
        eyebrow: model.mode === "semester" ? `${model.semesterEntries.length} 條上課規則` : model.periodLabel,
        title: "課表",
        action: raw(html`
          <button class="text-button" type="button" data-agenda-today>今天</button>
        `),
      })}
      ${timetableModeControl(model)}
      ${model.mode === "semester" ? "" : agendaPeriodNavigation({
        label: model.periodLabel,
        previousLabel: model.mode === "today" ? "查看前一天課表" : "查看上一週課表",
        nextLabel: model.mode === "today" ? "查看後一天課表" : "查看下一週課表",
      })}
      ${["week", "today"].includes(model.mode) ? raw(html`<div class="agenda-day-strip timetable-day-strip" aria-label="選擇課表日期">
        ${model.groups.map((group) => raw(html`
          <button
            class="agenda-day-chip ${group.date === model.selectedDate ? "is-selected" : ""}"
            type="button"
            data-agenda-date="${group.date}"
            aria-pressed="${group.date === model.selectedDate}"
            ${group.date === today ? raw('aria-current="date"') : ""}
            aria-label="${group.label}，${group.items.length} 堂課"
          >
            <span>${group.shortWeekday}</span>
            <strong>${group.day}</strong>
            ${group.items.length ? raw(html`<small>${group.items.length}</small>`) : ""}
          </button>
        `))}
      </div>`) : ""}
      ${model.mode === "week"
        ? timetableWeekMarkup(model, onOpenItem)
        : model.mode === "list"
          ? timetableListMarkup(model, onOpenItem)
          : model.mode === "semester"
            ? timetableSemesterMarkup(model)
            : raw(html`<section class="timetable-day" aria-labelledby="timetable-selected-heading">
        <div class="section-heading">
          <h2 id="timetable-selected-heading">${selectedDay?.label ?? "選擇日期"}</h2>
          <span class="section-count">${model.selectedItems.length} 堂課</span>
        </div>
        ${model.selectedItems.length
          ? raw(html`
              <div class="agenda-item-list timetable-item-list">
                ${model.selectedItems.map((item) => agendaItemMarkup(item, { onOpenItem }))}
              </div>
            `)
          : inlineAgendaEmpty({
              title: "這天沒有課",
              description: "空堂不會顯示大型空白區塊。",
              actionLabel: typeof onCreate === "function" ? "新增臨時安排" : "",
              action: typeof onCreate === "function" ? "create" : "",
            })}
      </section>`)}
    </div>
  `;
}

export function renderTimetable(root, options = {}) {
  const state = {
    items: options.items ?? [],
    entries: options.entries ?? [],
    reference: options.reference ?? new Date(),
    selectedDate: options.selectedDate ?? "",
    weekStart: options.weekStart ?? "monday",
    mode: options.mode ?? "week",
    now: options.now ?? new Date(),
  };

  const paint = ({ focusDate = false } = {}) => {
    if (!options.now) state.now = new Date();
    const model = timetableViewModel(state);
    state.selectedDate = model.selectedDate;
    state.mode = model.mode;
    setHTML(root, timetableViewMarkup(model, {
      ...options,
      reference: state.reference,
    }));
    root.querySelectorAll("[data-agenda-period]").forEach((button) => {
      button.addEventListener("click", () => {
        const direction = Number(button.dataset.agendaPeriod);
        state.reference = addLocalDays(
          state.reference,
          direction * (state.mode === "today" ? 1 : 7),
        );
        state.selectedDate = localDateKey(addLocalDays(
          parseLocalDate(state.selectedDate),
          direction * (state.mode === "today" ? 1 : 7),
        ));
        options.onStateChange?.({
          reference: localDateKey(state.reference),
          selectedDate: state.selectedDate,
          mode: state.mode,
        });
        paint({ focusDate: true });
      });
    });
    root.querySelectorAll("[data-timetable-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        state.mode = button.dataset.timetableMode;
        options.onStateChange?.({ mode: state.mode });
        paint({ focusDate: state.mode === "today" });
      });
    });
    root.querySelector("[data-agenda-today]")?.addEventListener("click", () => {
      state.reference = new Date();
      state.selectedDate = localDateKey(state.reference);
      options.onStateChange?.({
        reference: state.selectedDate,
        selectedDate: state.selectedDate,
        mode: state.mode,
      });
      paint({ focusDate: true });
    });
    root.querySelectorAll("[data-agenda-date]").forEach((button) => {
      button.addEventListener("click", () => {
        state.selectedDate = button.dataset.agendaDate;
        options.onStateChange?.({
          reference: localDateKey(state.reference),
          selectedDate: state.selectedDate,
          mode: state.mode,
        });
        paint({ focusDate: true });
      });
    });
    if (typeof options.onOpenItem === "function") {
      root.querySelectorAll("[data-agenda-open]").forEach((control) => {
        control.addEventListener("click", (event) => {
          event.preventDefault();
          const item = model.allItems.find(
            (candidate) => candidate.id === control.dataset.agendaOpen,
          );
          if (item) options.onOpenItem(item);
        });
      });
    }
    root.querySelector('[data-agenda-empty-action="create"]')?.addEventListener("click", () => {
      options.onCreate?.(state.selectedDate);
    });
    if (focusDate) {
      requestAnimationFrame(() => {
        root.querySelector(`[data-agenda-date="${state.selectedDate}"]`)?.focus({
          preventScroll: true,
        });
      });
    }
  };

  paint();
}
