import { icon } from "../components/icons.js";
import { courseStyle, pageHeader } from "../components/ui.js";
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

function workweekDays(reference = new Date()) {
  return agendaWeekDays(reference, "monday").filter((day) => (
    day.weekday >= 1 && day.weekday <= 5
  ));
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

function rowTimeKey(item) {
  return `${item.startTime || "全天"}|${item.endTime || ""}`;
}

function rowTimeLabel(item) {
  if (!item.startTime) return "全天";
  return `${item.startTime}${item.endTime ? `－${item.endTime}` : ""}`;
}

export function timetableWorkweekRows(groups = []) {
  const rowMap = new Map();
  groups.forEach((group) => {
    group.items.forEach((item) => {
      const key = rowTimeKey(item);
      if (!rowMap.has(key)) {
        rowMap.set(key, {
          key,
          startTime: item.startTime || "",
          endTime: item.endTime || "",
          label: rowTimeLabel(item),
          cells: Array.from({ length: groups.length }, () => []),
        });
      }
      rowMap.get(key).cells[groups.indexOf(group)].push(item);
    });
  });
  return [...rowMap.values()]
    .sort((left, right) => (
      String(left.startTime || "24:00").localeCompare(String(right.startTime || "24:00"))
      || String(left.endTime).localeCompare(String(right.endTime))
    ))
    .map((row) => Object.freeze({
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
  const days = workweekDays(reference);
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
    allItems: Object.freeze(allItems),
    workweekRows: Object.freeze(timetableWorkweekRows(groups)),
    currentItemIds: temporalState.currentItemIds,
    nextItemId: temporalState.nextItemId,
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

function temporalLabel(signals) {
  if (signals.isCurrent) return "正在上課";
  if (signals.isNext) return "下一堂";
  return "";
}

function timetableEmpty(title, description) {
  return raw(html`
    <div class="agenda-inline-empty">
      <span class="agenda-inline-empty-icon" aria-hidden="true">${raw(icon("calendar"))}</span>
      <span><strong>${title}</strong><small>${description}</small></span>
      <a class="text-button" href="#/courses">管理課程</a>
    </div>
  `);
}

function timetableTodayItem(model, item, onOpenItem) {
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
    <span class="timetable-today-time" aria-hidden="true">
      <strong>${item.startTime || "全天"}</strong>
      ${item.endTime ? raw(html`<small>${item.endTime}</small>`) : ""}
    </span>
    <span class="timetable-course-accent" style="${courseStyle({ color: item.courseColor })}" aria-hidden="true"></span>
    <span class="timetable-today-copy">
      <small>${item.courseName || "課程"}</small>
      <strong>${item.title}</strong>
      ${room ? raw(html`<span>${room}</span>`) : ""}
    </span>
    ${(temporal || signals.changeLabel) ? raw(html`
      <span class="timetable-item-signals">
        ${temporal ? raw(html`<small class="timetable-temporal-label">${temporal}</small>`) : ""}
        ${signals.changeLabel ? raw(html`<small class="timetable-change-label">${signals.changeLabel}</small>`) : ""}
      </span>
    `) : ""}
  `);
  const className = `timetable-today-item ${signals.isCurrent ? "is-current" : ""} ${signals.isNext ? "is-next" : ""}`;
  if (typeof onOpenItem === "function") {
    return raw(html`<button class="${className}" type="button" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</button>`);
  }
  if (item.route) {
    return raw(html`<a class="${className}" href="#${item.route}" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</a>`);
  }
  return raw(html`<article class="${className}" aria-label="${ariaLabel}">${content}</article>`);
}

function timetableTodayMarkup(model, onOpenItem) {
  if (!model.selectedItems.length) {
    return timetableEmpty(
      "今天沒有排課",
      "課表會依帳號中的課程上課時間自動整理。",
    );
  }
  return raw(html`
    <section class="timetable-today-section" aria-labelledby="timetable-today-heading">
      <div class="section-heading">
        <h2 id="timetable-today-heading">${model.selectedDateLabel}</h2>
        <span class="section-count">${model.selectedItems.length} 堂</span>
      </div>
      <div class="timetable-today-list">
        ${model.selectedItems.map((item) => timetableTodayItem(model, item, onOpenItem))}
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
  const className = `timetable-workweek-item ${signals.isCurrent ? "is-current" : ""} ${signals.isNext ? "is-next" : ""}`;
  if (typeof onOpenItem === "function") {
    return raw(html`<button class="${className}" type="button" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</button>`);
  }
  if (item.route) {
    return raw(html`<a class="${className}" href="#${item.route}" data-agenda-open="${item.id}" aria-label="${ariaLabel}">${content}</a>`);
  }
  return raw(html`<article class="${className}" aria-label="${ariaLabel}">${content}</article>`);
}

function timetableWorkweekMarkup(model, onOpenItem) {
  if (!model.workweekRows.length) {
    return timetableEmpty(
      "這週沒有排課",
      "尚未設定的課程不會被 Flowday 自行補上。",
    );
  }
  return raw(html`
    <div class="timetable-workweek-scroll" role="region" aria-label="週一至週五完整課表" tabindex="0">
      <table class="timetable-workweek-grid">
        <caption class="sr-only">${model.periodLabel}，週一至週五課表</caption>
        <colgroup><col class="timetable-time-column" /><col span="5" /></colgroup>
        <thead>
          <tr>
            <th scope="col">時間</th>
            ${model.groups.map((group) => raw(html`
              <th scope="col"><strong>${group.shortWeekday}</strong><small>${formatLocalDate(group.date)}</small></th>
            `))}
          </tr>
        </thead>
        <tbody>
          ${model.workweekRows.map((row) => raw(html`
            <tr>
              <th scope="row"><span>${row.startTime || "全天"}</span>${row.endTime ? raw(html`<small>${row.endTime}</small>`) : ""}</th>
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
        eyebrow: model.periodLabel,
        title: "課表",
        action: raw(html`<button class="text-button" type="button" data-agenda-today>今天</button>`),
      })}
      ${timetableModeControl(model)}
      ${agendaPeriodNavigation({
        label: model.periodLabel,
        previousLabel: model.mode === "today" ? "查看前一天課表" : "查看上一週課表",
        nextLabel: model.mode === "today" ? "查看後一天課表" : "查看下一週課表",
      })}
      <span class="timetable-period-focus" data-timetable-period-label tabindex="-1">${model.mode === "today" ? model.selectedDateLabel : "週一至週五"}</span>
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
