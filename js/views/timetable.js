import { icon } from "../components/icons.js";
import { courseStyle, pageHeader } from "../components/ui.js";
import {
  CLASS_PERIODS,
  classPeriodLabel,
  classPeriodsForRange,
} from "../courses/class-periods.js";
import {
  addLocalDays,
  agendaItemsForDate,
  agendaWeekDays,
  materializeTimetableEntries,
} from "../agenda/selectors.js";
import { agendaPeriodNavigation } from "../agenda/presentation.js";
import { formatLocalDate, localDateKey, parseLocalDate } from "../utils/date.js";
import { html, raw, setHTML } from "../utils/dom.js";

export const TIMETABLE_MODES = Object.freeze([
  { key: "today", label: "今日" },
  { key: "workweek", label: "週一至週五" },
]);

export const TIMETABLE_WEEK_SEGMENTS = Object.freeze([
  { key: "weekdays", label: "週一至週五" },
  { key: "weekend", label: "週末" },
]);

const LEGACY_MODE_MAP = Object.freeze({
  week: "workweek",
  list: "today",
  semester: "workweek",
});

function normalizedTimetableMode(value) {
  const candidate = LEGACY_MODE_MAP[value] ?? value;
  return TIMETABLE_MODES.some((mode) => mode.key === candidate)
    ? candidate
    : "today";
}

function validDateKey(value, fallback) {
  const candidate = String(value ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : fallback;
}

function daysForWeekSegment(reference = new Date(), segment = "weekdays") {
  return agendaWeekDays(reference, "monday").filter((day) => (
    segment === "weekend"
      ? day.weekday === 0 || day.weekday === 6
      : day.weekday >= 1 && day.weekday <= 5
  ));
}

function hasWeekendSchedule(entries = [], items = []) {
  return [...entries, ...items].some((entry) => {
    if (Number.isInteger(entry?.weekday)) return entry.weekday === 0 || entry.weekday === 6;
    const date = String(entry?.startDate ?? entry?.date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const weekday = parseLocalDate(date).getDay();
    return weekday === 0 || weekday === 6;
  });
}

function timetablePeriodLabel(days) {
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  if (!first || !last) return "本週";
  return `${formatLocalDate(first)}－${formatLocalDate(last)}`;
}

function timetableDateLabel(dateKey) {
  const date = parseLocalDate(dateKey);
  return new Intl.DateTimeFormat("zh-TW", {
    month: "numeric",
    day: "numeric",
    weekday: "long",
  }).format(date);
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

function rowTimeLabel(item) {
  if (!item.startTime) return "全天";
  return `${item.startTime}${item.endTime ? `－${item.endTime}` : ""}`;
}

function timetableSegment(item, periods, periodIndex) {
  const segmentCount = Math.max(1, periods.length);
  return Object.freeze({
    ...item,
    timetableSegment: Object.freeze({
      position: periodIndex === 0
        ? (segmentCount === 1 ? "single" : "start")
        : periodIndex === segmentCount - 1
          ? "end"
          : "middle",
      periodCount: segmentCount,
    }),
  });
}

function emptyCells(count) {
  return Array.from({ length: count }, () => []);
}

export function timetableWorkweekRows(groups = [], periods = CLASS_PERIODS) {
  const rows = periods.map((period) => ({
    key: `period-${period.number}`,
    periodNumber: period.number,
    startTime: period.startTime,
    endTime: period.endTime,
    label: `${classPeriodLabel(period)} ${period.startTime}－${period.endTime}`,
    cells: emptyCells(groups.length),
  }));
  const rowByNumber = new Map(rows.map((row) => [row.periodNumber, row]));
  const customRows = new Map();

  groups.forEach((group, groupIndex) => {
    group.items.forEach((item) => {
      const matching = classPeriodsForRange(item.startTime, item.endTime);
      if (matching.length) {
        matching.forEach((period, periodIndex) => {
          rowByNumber.get(period.number)?.cells[groupIndex]
            .push(timetableSegment(item, matching, periodIndex));
        });
        return;
      }
      const key = `custom-${item.startTime || "all-day"}-${item.endTime || ""}`;
      if (!customRows.has(key)) {
        customRows.set(key, {
          key,
          periodNumber: null,
          startTime: item.startTime || "",
          endTime: item.endTime || "",
          label: rowTimeLabel(item),
          cells: emptyCells(groups.length),
        });
      }
      customRows.get(key).cells[groupIndex].push(timetableSegment(item, [], 0));
    });
  });

  const orderedCustomRows = [...customRows.values()].sort((left, right) => (
    String(left.startTime || "24:00").localeCompare(String(right.startTime || "24:00"))
    || String(left.endTime).localeCompare(String(right.endTime))
  ));
  return [...rows, ...orderedCustomRows].map((row) => Object.freeze({
    ...row,
    cells: Object.freeze(row.cells.map((items) => Object.freeze(items))),
  }));
}

export function timetableViewModel({
  items = [],
  entries = [],
  reference = new Date(),
  selectedDate = "",
  mode = "today",
  weekSegment = "weekdays",
  now = reference,
} = {}) {
  const activeMode = normalizedTimetableMode(mode);
  const fallbackDate = localDateKey(reference);
  const activeDate = validDateKey(selectedDate, fallbackDate);
  const materializeReference = activeMode === "today"
    ? parseLocalDate(activeDate)
    : reference;
  const timetableItems = [
    ...items,
    ...materializeTimetableEntries(entries, {
      reference: materializeReference,
      weekStart: "monday",
    }),
  ];
  const weekendAvailable = hasWeekendSchedule(entries, items);
  const activeWeekSegment = weekendAvailable && weekSegment === "weekend"
    ? "weekend"
    : "weekdays";
  const days = daysForWeekSegment(reference, activeWeekSegment);
  const groups = days.map((day) => ({
    ...day,
    items: agendaItemsForDate(timetableItems, day.date),
  }));
  const selectedItems = agendaItemsForDate(timetableItems, activeDate);
  const allItems = [...new Map(
    [...groups.flatMap((group) => group.items), ...selectedItems]
      .map((item) => [item.id, item]),
  ).values()];
  const temporalState = timetableTemporalState(allItems, now);
  return Object.freeze({
    days: Object.freeze(days),
    groups: Object.freeze(groups),
    selectedDate: activeDate,
    selectedDateLabel: timetableDateLabel(activeDate),
    periodLabel: activeMode === "today"
      ? timetableDateLabel(activeDate)
      : timetablePeriodLabel(days),
    selectedItems: Object.freeze(selectedItems),
    todayRows: Object.freeze(timetableWorkweekRows([{
      date: activeDate,
      items: selectedItems,
    }]).map((row) => Object.freeze({
      ...row,
      items: row.cells[0],
    }))),
    allItems: Object.freeze(allItems),
    workweekRows: Object.freeze(timetableWorkweekRows(groups)),
    currentItemIds: temporalState.currentItemIds,
    nextItemId: temporalState.nextItemId,
    mode: activeMode,
    modes: TIMETABLE_MODES,
    hasWeekend: weekendAvailable,
    weekSegment: activeWeekSegment,
    weekSegments: TIMETABLE_WEEK_SEGMENTS,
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

function timetableWeekSegmentControl(model) {
  if (model.mode !== "workweek" || !model.hasWeekend) return "";
  return raw(html`
    <div class="calendar-mode-control timetable-week-segment-control" role="group" aria-label="課表星期範圍">
      ${model.weekSegments.map((segment) => raw(html`
        <button
          type="button"
          data-timetable-week-segment="${segment.key}"
          aria-pressed="${model.weekSegment === segment.key}"
          class="${model.weekSegment === segment.key ? "is-selected" : ""}"
        >${segment.label}</button>
      `))}
    </div>
  `);
}

function temporalLabel(signals) {
  if (signals.isCurrent) return "正在上課";
  if (signals.isNext) return "下一堂";
  return "";
}

function timetableTodayItem(model, item, onOpenItem, { showTime = true } = {}) {
  const signals = timetableItemSignals(model, item);
  const temporal = temporalLabel(signals);
  const room = item.metadata?.room ?? "";
  const ariaLabel = [
    temporal,
    item.courseName || "課程",
    item.title,
    rowTimeLabel(item),
    room,
    signals.changeLabel,
  ].filter(Boolean).join("，");
  const content = raw(html`
    ${showTime ? raw(html`
      <span class="timetable-today-time" aria-hidden="true">
        <strong>${item.startTime || "全天"}</strong>
        ${item.endTime ? raw(html`<small>${item.endTime}</small>`) : ""}
      </span>
    `) : ""}
    <span class="timetable-course-accent" style="${courseStyle({ color: item.courseColor })}" aria-hidden="true"></span>
    <span class="timetable-today-copy">
      <strong>${item.title || item.courseName || "課程"}</strong>
      ${room ? raw(html`<span>${room}</span>`) : ""}
    </span>
    ${(temporal || signals.changeLabel) ? raw(html`
      <span class="timetable-item-signals">
        ${temporal ? raw(html`<small class="timetable-temporal-label">${temporal}</small>`) : ""}
        ${signals.changeLabel ? raw(html`<small class="timetable-change-label">${signals.changeLabel}</small>`) : ""}
      </span>
    `) : ""}
  `);
  const segment = item.timetableSegment?.position ?? "single";
  const className = `timetable-today-item ${showTime ? "" : "without-time"} is-${segment} ${signals.isCurrent ? "is-current" : ""} ${signals.isNext ? "is-next" : ""}`;
  if (typeof onOpenItem === "function") {
    return raw(html`<button class="${className}" type="button" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</button>`);
  }
  if (item.route) {
    return raw(html`<a class="${className}" href="#${item.route}" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</a>`);
  }
  return raw(html`<article class="${className}" aria-label="${ariaLabel}">${content}</article>`);
}

function timetableTodayMarkup(model, onOpenItem) {
  return raw(html`
    <section class="timetable-today-section" aria-labelledby="timetable-today-heading">
      <div class="section-heading">
        <h2 id="timetable-today-heading">完整節次</h2>
        <span class="section-count">${model.selectedItems.length} 堂</span>
      </div>
      ${model.selectedItems.length ? "" : raw(html`
        <p class="timetable-empty-note">今天沒有排課；完整節次仍保留，方便確認空堂。</p>
      `)}
      <div class="timetable-today-list" aria-label="${model.selectedDateLabel}完整節次">
        ${model.todayRows.map((row) => raw(html`
          <div class="timetable-today-period-row">
            <span class="timetable-period-time">
              <strong>${row.periodNumber ? `第 ${row.periodNumber} 節` : "其他"}</strong>
              <small>${row.startTime || "全天"} ${row.endTime ? `–${row.endTime}` : ""}</small>
            </span>
            <span class="timetable-today-period-content" aria-label="${row.items.length ? `${row.items.length} 堂課` : "空堂"}">
              ${row.items.length
                ? row.items.map((item) => timetableTodayItem(model, item, onOpenItem, { showTime: false }))
                : raw(html`<span class="timetable-period-empty">—<span class="sr-only">空堂</span></span>`)}
            </span>
          </div>
        `))}
      </div>
    </section>
  `);
}

function timetableWorkweekItem(model, item, onOpenItem) {
  const signals = timetableItemSignals(model, item);
  const temporal = temporalLabel(signals);
  const room = item.metadata?.room ?? "";
  const ariaLabel = [temporal, item.courseName || "課程", item.title, rowTimeLabel(item), room, signals.changeLabel]
    .filter(Boolean)
    .join("，");
  const content = raw(html`
    <span class="timetable-workweek-accent" style="${courseStyle({ color: item.courseColor })}" aria-hidden="true"></span>
    <strong>${item.title}</strong>
    ${room ? raw(html`<small>${room}</small>`) : ""}
    ${(temporal || signals.changeLabel) ? raw(html`<span>${temporal || signals.changeLabel}</span>`) : ""}
  `);
  const segment = item.timetableSegment?.position ?? "single";
  const className = `timetable-workweek-item is-${segment} ${signals.isCurrent ? "is-current" : ""} ${signals.isNext ? "is-next" : ""}`;
  if (typeof onOpenItem === "function") {
    return raw(html`<button class="${className}" type="button" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</button>`);
  }
  if (item.route) {
    return raw(html`<a class="${className}" href="#${item.route}" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</a>`);
  }
  return raw(html`<article class="${className}" aria-label="${ariaLabel}">${content}</article>`);
}

function timetableWorkweekMarkup(model, onOpenItem) {
  const itemCount = model.groups.reduce((total, group) => total + group.items.length, 0);
  const rangeLabel = model.weekSegment === "weekend" ? "週末" : "週一至週五";
  return raw(html`
    ${itemCount ? "" : raw(html`
      <p class="timetable-empty-note">這週尚未排課；空白課表不會自行加入範例課程。</p>
    `)}
    <div class="timetable-workweek-scroll" role="region" aria-label="${rangeLabel}完整課表" tabindex="0">
      <table class="timetable-workweek-grid" data-day-count="${model.groups.length}">
        <caption class="sr-only">${model.periodLabel}，${rangeLabel}課表</caption>
        <colgroup><col class="timetable-time-column" /><col span="${model.groups.length}" /></colgroup>
        <thead>
          <tr>
            <th scope="col">節次</th>
            ${model.groups.map((group) => raw(html`
              <th scope="col"><strong>${group.shortWeekday}</strong><small>${formatLocalDate(group.date)}</small></th>
            `))}
          </tr>
        </thead>
        <tbody>
          ${model.workweekRows.map((row) => raw(html`
            <tr>
              <th scope="row">
                <span>${row.periodNumber ? `第 ${row.periodNumber} 節` : "其他"}</span>
                <small>${row.startTime || "全天"}${row.endTime ? `–${row.endTime}` : ""}</small>
              </th>
              ${row.cells.map((items, index) => raw(html`
                <td aria-label="${model.groups[index].label}，${items.length ? `${items.length} 堂課` : "空堂"}">
                  ${items.length
                    ? items.map((item) => timetableWorkweekItem(model, item, onOpenItem))
                    : raw(html`<span class="timetable-empty-cell" aria-hidden="true">—</span>`)}
                </td>
              `))}
            </tr>
          `))}
        </tbody>
      </table>
    </div>
  `);
}

export function timetableViewMarkup(model, {
  onOpenItem = null,
} = {}) {
  return html`
    <div class="page agenda-page timetable-page">
      ${pageHeader({
        title: "課表",
        action: raw(html`<a class="text-button" href="#/courses">所有課程</a>`),
        secondaryAction: raw(html`
          <a class="icon-button" href="#/timetable/edit" aria-label="編輯課表">${raw(icon("edit"))}</a>
        `),
      })}
      ${timetableModeControl(model)}
      ${timetableWeekSegmentControl(model)}
      <div class="timetable-context-row">
        <span>${model.mode === "today" ? "完整第 1 至 9 節" : model.weekSegment === "weekend" ? "週末" : "週一至週五"}</span>
        <button class="text-button" type="button" data-agenda-today>回到今天</button>
      </div>
      ${agendaPeriodNavigation({
        label: model.periodLabel,
        previousLabel: model.mode === "today" ? "查看前一天課表" : "查看上一週課表",
        nextLabel: model.mode === "today" ? "查看後一天課表" : "查看下一週課表",
      })}
      <span class="timetable-period-focus" data-timetable-period-label tabindex="-1">${model.mode === "today" ? model.selectedDateLabel : model.weekSegment === "weekend" ? "週末" : "週一至週五"}</span>
      ${model.mode === "today"
        ? timetableTodayMarkup(model, onOpenItem)
        : timetableWorkweekMarkup(model, onOpenItem)}
    </div>
  `;
}

export function renderTimetable(root, options = {}) {
  const state = {
    items: options.items ?? [],
    entries: options.entries ?? [],
    reference: options.reference ?? new Date(),
    selectedDate: options.selectedDate ?? "",
    mode: options.mode ?? "today",
    weekSegment: options.weekSegment ?? "weekdays",
    now: options.now ?? new Date(),
  };

  const paint = ({ focusPeriod = false } = {}) => {
    if (!options.now) state.now = new Date();
    const model = timetableViewModel(state);
    state.selectedDate = model.selectedDate;
    state.mode = model.mode;
    setHTML(root, timetableViewMarkup(model, options));
    root.querySelectorAll("[data-agenda-period]").forEach((button) => {
      button.addEventListener("click", () => {
        const direction = Number(button.dataset.agendaPeriod);
        const step = state.mode === "today" ? 1 : 7;
        state.reference = addLocalDays(state.reference, direction * step);
        state.selectedDate = localDateKey(addLocalDays(
          parseLocalDate(state.selectedDate),
          direction * step,
        ));
        options.onStateChange?.({
          reference: localDateKey(state.reference),
          selectedDate: state.selectedDate,
          mode: state.mode,
        });
        paint({ focusPeriod: true });
      });
    });
    root.querySelectorAll("[data-timetable-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        state.mode = button.dataset.timetableMode;
        options.onStateChange?.({ mode: state.mode });
        paint({ focusPeriod: true });
      });
    });
    root.querySelectorAll("[data-timetable-week-segment]").forEach((button) => {
      button.addEventListener("click", () => {
        state.weekSegment = button.dataset.timetableWeekSegment;
        options.onStateChange?.({ weekSegment: state.weekSegment });
        paint({ focusPeriod: true });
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
      paint({ focusPeriod: true });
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
    if (focusPeriod) {
      requestAnimationFrame(() => {
        root.querySelector("[data-timetable-period-label]")?.focus({ preventScroll: true });
      });
    }
  };

  paint();
}
