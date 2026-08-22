import { pageHeader } from "../components/ui.js";
import {
  addLocalDays,
  agendaDaysForRange,
  agendaRangeFor,
  groupAgendaByDate,
  selectAgendaByRange,
} from "../agenda/selectors.js";
import {
  agendaItemMarkup,
  agendaPeriodNavigation,
  inlineAgendaEmpty,
} from "../agenda/presentation.js";
import { formatLocalDate, localDateKey, parseLocalDate } from "../utils/date.js";
import { html, raw, setHTML } from "../utils/dom.js";

export const WEEK_FILTERS = Object.freeze([
  { key: "all", label: "全部" },
  { key: "assignment", label: "作業" },
  { key: "course", label: "課程" },
  { key: "exam", label: "考試" },
  { key: "school", label: "校務" },
  { key: "reminder", label: "提醒" },
  { key: "personal", label: "個人行程" },
]);

export const WEEK_RANGES = Object.freeze([
  { key: "today", label: "今天" },
  { key: "tomorrow", label: "明天" },
  { key: "three-days", label: "三日" },
  { key: "this-week", label: "本週" },
  { key: "next-week", label: "下週" },
  { key: "this-month", label: "本月" },
]);

const PRIMARY_FILTER_KEYS = new Set(["all", "assignment", "course", "exam", "school"]);

function agendaFilterType(item) {
  const thingType = item.metadata?.thingType;
  if (item.sourceType === "assignment" || item.sourceType === "assignment-task") {
    return "assignment";
  }
  if (item.sourceType === "timetable" || thingType === "course-session") return "course";
  if (item.sourceType === "school-event" || thingType === "school-event") return "school";
  if (thingType === "exam") return "exam";
  if (thingType === "reminder") return "reminder";
  if (["personal-event", "project-stage"].includes(thingType)) return "personal";
  return "other";
}

function isHighPriority(item) {
  return ["critical", "high", "高"].includes(item.priority);
}

function filterWeekItems(items, {
  filterType = "all",
  highPriorityOnly = false,
  plannedTodayOnly = false,
  reference = new Date(),
} = {}) {
  const selectedType = WEEK_FILTERS.some((filter) => filter.key === filterType)
    ? filterType
    : "all";
  const today = localDateKey(reference);
  return items.filter((item) => (
    (selectedType === "all" || agendaFilterType(item) === selectedType)
    && (!highPriorityOnly || isHighPriority(item))
    && (!plannedTodayOnly || (
      item.startDate === today
      && (
        item.sourceType === "assignment-task"
        || item.metadata?.plannedDate === today
      )
    ))
  ));
}

function workloadSummary(items) {
  const knownMinutes = items.reduce((total, item) => {
    const minutes = Number(item.metadata?.estimatedMinutes);
    return total + (Number.isFinite(minutes) && minutes > 0 ? minutes : 0);
  }, 0);
  const knownCount = items.filter((item) => Number(item.metadata?.estimatedMinutes) > 0).length;
  const classCount = items.filter((item) => agendaFilterType(item) === "course").length;
  const importantCount = items.filter(isHighPriority).length;
  const busyLevel = knownMinutes >= 240 || items.length >= 6
    ? "繁忙"
    : knownMinutes >= 120 || items.length >= 3
      ? "適中"
      : items.length
        ? "輕量"
        : "空閒";
  return {
    knownMinutes,
    knownCount,
    classCount,
    importantCount,
    busyLevel,
  };
}

function workloadLabel(minutes) {
  if (!minutes) return "尚無時長";
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder} 分鐘`;
  return remainder ? `${hours} 小時 ${remainder} 分` : `${hours} 小時`;
}

function rangePeriodLabel(days, fallback = "日期範圍") {
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  if (!first || !last) return fallback;
  const crossesYear = first.slice(0, 4) !== last.slice(0, 4);
  const options = crossesYear ? { year: "numeric" } : {};
  if (first === last) return formatLocalDate(first, options);
  return `${formatLocalDate(first, options)}－${formatLocalDate(last, options)}`;
}

function selectedDateForRange(days, requestedDate, reference) {
  if (days.some((day) => day.date === requestedDate)) return requestedDate;
  const today = localDateKey(reference);
  return days.some((day) => day.date === today) ? today : days[0]?.date ?? "";
}

function normalizedCollapsedDates(value, days) {
  const available = new Set(days.map((day) => day.date));
  const source = value instanceof Set
    ? [...value]
    : Array.isArray(value)
      ? value
      : String(value ?? "").split(",");
  return new Set(source.filter((date) => (
    /^\d{4}-\d{2}-\d{2}$/.test(date)
    && (!available.size || available.has(date))
  )));
}

function periodStep(rangeKey) {
  if (rangeKey === "three-days") return 3;
  if (["this-week", "next-week"].includes(rangeKey)) return 7;
  return 1;
}

function moveRangeReference(reference, rangeKey, direction) {
  const source = reference instanceof Date ? reference : parseLocalDate(reference);
  if (rangeKey === "this-month") {
    return new Date(source.getFullYear(), source.getMonth() + direction, 1, 12);
  }
  return addLocalDays(source, direction * periodStep(rangeKey));
}

export function weekViewModel({
  items = [],
  reference = new Date(),
  selectedDate = "",
  weekStart = "monday",
  includeCompleted = true,
  rangeKey = "this-week",
  unfinishedOnly = true,
  collapsedDates = [],
  filterType = "all",
  highPriorityOnly = false,
  plannedTodayOnly = false,
} = {}) {
  const selectedRange = WEEK_RANGES.some((range) => range.key === rangeKey)
    ? rangeKey
    : "this-week";
  const range = agendaRangeFor(selectedRange, reference, { weekStart });
  const days = agendaDaysForRange(selectedRange, reference, { weekStart });
  const activeDate = selectedDateForRange(days, selectedDate, reference);
  const allRangeItems = selectAgendaByRange(items, selectedRange, {
    reference,
    weekStart,
    includeCompleted: includeCompleted && !unfinishedOnly,
  });
  const selectedFilter = WEEK_FILTERS.some((filter) => filter.key === filterType)
    ? filterType
    : "all";
  const rangeItems = filterWeekItems(allRangeItems, {
    filterType: selectedFilter,
    highPriorityOnly,
    plannedTodayOnly,
    reference,
  });
  const groups = groupAgendaByDate(rangeItems, days);
  const collapsed = normalizedCollapsedDates(collapsedDates, days);
  const enrichedGroups = groups.map((group) => ({
    ...group,
    workload: workloadSummary(group.items),
    collapsed: collapsed.has(group.date),
  }));
  const visibleGroups = enrichedGroups.filter((group) => (
    group.items.length || group.date === activeDate
  ));
  return Object.freeze({
    days,
    groups: enrichedGroups,
    visibleGroups,
    selectedDate: activeDate,
    range,
    rangeKey: selectedRange,
    ranges: WEEK_RANGES.map((candidate) => ({
      ...candidate,
      count: selectAgendaByRange(items, candidate.key, {
        reference,
        weekStart,
        includeCompleted: includeCompleted && !unfinishedOnly,
      }).length,
    })),
    periodLabel: rangePeriodLabel(days, range.label),
    itemCount: rangeItems.length,
    totalItemCount: allRangeItems.length,
    unfinishedOnly: Boolean(unfinishedOnly),
    collapsedDates: Object.freeze([...collapsed]),
    filterType: selectedFilter,
    highPriorityOnly: Boolean(highPriorityOnly),
    plannedTodayOnly: Boolean(plannedTodayOnly),
    filters: WEEK_FILTERS.map((filter) => ({
      ...filter,
      count: allRangeItems.filter((item) => (
        filter.key === "all" || agendaFilterType(item) === filter.key
      )).length,
    })),
    workload: workloadSummary(rangeItems),
  });
}

export function weekViewMarkup(model, {
  onCreate = null,
  onOpenItem = null,
  onItemAction = null,
  reference = new Date(),
} = {}) {
  const today = localDateKey(reference);
  return html`
    <div class="page agenda-page week-page">
      ${pageHeader({
        eyebrow: model.periodLabel,
        title: "本週",
        action: raw(html`
          <button class="text-button" type="button" data-agenda-today>回到目前</button>
        `),
      })}
      <div class="week-range-strip" aria-label="選擇日期範圍">
        ${model.ranges.map((range) => raw(html`
          <button
            class="filter-chip ${range.key === model.rangeKey ? "is-selected" : ""}"
            type="button"
            data-week-range="${range.key}"
            aria-pressed="${range.key === model.rangeKey}"
          >${range.label}<span>${range.count}</span></button>
        `))}
      </div>
      ${agendaPeriodNavigation({
        label: model.periodLabel,
        previousLabel: "查看前一個日期範圍",
        nextLabel: "查看下一個日期範圍",
      })}
      <div class="week-filter-toolbar">
        <div class="week-filter-strip" aria-label="日期範圍內容分類">
          ${model.filters.filter((filter) => PRIMARY_FILTER_KEYS.has(filter.key)).map((filter) => raw(html`
            <button
              class="filter-chip ${filter.key === model.filterType ? "is-selected" : ""}"
              type="button"
              data-week-filter="${filter.key}"
              aria-pressed="${filter.key === model.filterType}"
            >${filter.label}<span>${filter.count}</span></button>
          `))}
        </div>
        <details class="week-more-filters">
          <summary>篩選${[model.highPriorityOnly, model.plannedTodayOnly, model.unfinishedOnly].filter(Boolean).length ? ` ${[model.highPriorityOnly, model.plannedTodayOnly, model.unfinishedOnly].filter(Boolean).length}` : ""}</summary>
          <div class="week-filter-popover" aria-label="更多篩選條件">
            <span class="week-filter-popover-label">其他類型</span>
            ${model.filters.filter((filter) => !PRIMARY_FILTER_KEYS.has(filter.key)).map((filter) => raw(html`
              <button class="compact-toggle ${filter.key === model.filterType ? "is-selected" : ""}" type="button" data-week-filter="${filter.key}" aria-pressed="${filter.key === model.filterType}">${filter.label} ${filter.count}</button>
            `))}
            <span class="week-filter-popover-label">顯示條件</span>
            <button class="compact-toggle ${model.highPriorityOnly ? "is-selected" : ""}" type="button" data-week-option="high" aria-pressed="${model.highPriorityOnly}">高優先</button>
            <button class="compact-toggle ${model.plannedTodayOnly ? "is-selected" : ""}" type="button" data-week-option="today" aria-pressed="${model.plannedTodayOnly}">排入今天</button>
            <button class="compact-toggle ${model.unfinishedOnly ? "is-selected" : ""}" type="button" data-week-option="unfinished" aria-pressed="${model.unfinishedOnly}">未完成</button>
          </div>
        </details>
      </div>
      <div class="agenda-day-strip" aria-label="選擇日期">
        ${model.groups.map((group) => raw(html`
          <button
            class="agenda-day-chip ${group.date === model.selectedDate ? "is-selected" : ""}"
            type="button"
            data-agenda-date="${group.date}"
            aria-pressed="${group.date === model.selectedDate}"
            ${group.date === today ? raw('aria-current="date"') : ""}
            aria-label="${group.label}，${group.items.length} 項安排"
          >
            <span>${group.shortWeekday}</span>
            <strong>${group.day}</strong>
            ${group.items.length ? raw(html`<small>${group.items.length}</small>`) : ""}
          </button>
        `))}
      </div>
      <div class="agenda-summary-row">
        <span>${model.itemCount === model.totalItemCount
          ? `${model.itemCount} 項安排`
          : `目前 ${model.itemCount}／${model.range.label} ${model.totalItemCount} 項`}</span>
        <small>${workloadLabel(model.workload.knownMinutes)}・${model.workload.busyLevel}</small>
      </div>
      <div class="agenda-groups">
        ${model.visibleGroups.map((group) => raw(html`
          <section
            class="agenda-day-section"
            data-agenda-section="${group.date}"
            aria-labelledby="week-heading-${group.date}"
          >
            <div class="section-heading">
              <h2 id="week-heading-${group.date}">
                <button
                  class="agenda-day-collapse"
                  type="button"
                  data-agenda-collapse="${group.date}"
                  aria-expanded="${!group.collapsed}"
                  aria-controls="week-items-${group.date}"
                  aria-label="${group.collapsed ? "展開" : "收合"}${group.label}的安排"
                >
                  <span>${group.label}</span>
                  <span aria-hidden="true">${group.collapsed ? "＋" : "－"}</span>
                </button>
              </h2>
              <span class="section-count">${group.items.length
                ? `${group.items.length} 項・${workloadLabel(group.workload.knownMinutes)}`
                : "沒有安排"}</span>
            </div>
            ${group.collapsed
              ? raw(html`<div id="week-items-${group.date}" hidden></div>`)
              : group.items.length
              ? raw(html`
                  <div class="agenda-item-list" id="week-items-${group.date}">
                    ${group.items.map((item) => raw(html`
                      <div class="week-agenda-entry">
                        ${agendaItemMarkup(item, { onOpenItem })}
                        ${typeof onItemAction === "function"
                          && item.sourceType === "assignment"
                          && !item.completed
                          ? raw(html`
                              <div class="week-item-actions" aria-label="${item.title}的快速操作">
                                <button
                                  type="button"
                                  data-week-item-action="add-today"
                                  data-week-item-id="${item.id}"
                                  aria-label="將${item.title}加入今天"
                                >今天</button>
                                <button
                                  type="button"
                                  data-week-item-action="postpone"
                                  data-week-item-id="${item.id}"
                                  aria-label="延後${item.title}的截止日期"
                                >延期</button>
                                <button
                                  type="button"
                                  data-week-item-action="complete"
                                  data-week-item-id="${item.id}"
                                  aria-label="將${item.title}標記完成"
                                >完成</button>
                                <button
                                  type="button"
                                  data-week-item-action="edit"
                                  data-week-item-id="${item.id}"
                                  aria-label="編輯${item.title}"
                                >編輯</button>
                              </div>
                            `)
                          : ""}
                      </div>
                    `))}
                  </div>
                `)
              : raw(html`
                  <div id="week-items-${group.date}">
                    ${inlineAgendaEmpty({
                      title: "這天沒有安排",
                      description: "空白日期不會佔用日期範圍列表。",
                      actionLabel: typeof onCreate === "function" ? "新增安排" : "",
                      action: typeof onCreate === "function" ? "create" : "",
                    })}
                  </div>
                `)}
          </section>
        `))}
      </div>
    </div>
  `;
}

function focusSelectedDay(root, date) {
  requestAnimationFrame(() => {
    root.querySelector(`[data-agenda-date="${date}"]`)?.focus({ preventScroll: true });
    root.querySelector(`[data-agenda-section="${date}"]`)?.scrollIntoView({
      block: "nearest",
      behavior: "auto",
    });
  });
}

export function renderWeek(root, options = {}) {
  const state = {
    items: options.items ?? [],
    reference: options.reference ?? new Date(),
    selectedDate: options.selectedDate ?? "",
    weekStart: options.weekStart ?? "monday",
    includeCompleted: options.includeCompleted !== false,
    rangeKey: options.rangeKey ?? "this-week",
    unfinishedOnly: options.unfinishedOnly !== false && options.unfinishedOnly !== "false",
    collapsedDates: normalizedCollapsedDates(options.collapsedDates, []),
    filterType: options.filterType ?? "all",
    highPriorityOnly: options.highPriorityOnly === true || options.highPriorityOnly === "true",
    plannedTodayOnly: options.plannedTodayOnly === true || options.plannedTodayOnly === "true",
  };

  const paint = ({ focusDate = false } = {}) => {
    const model = weekViewModel(state);
    state.selectedDate = model.selectedDate;
    setHTML(root, weekViewMarkup(model, {
      ...options,
      reference: state.reference,
    }));

    root.querySelectorAll("[data-agenda-period]").forEach((button) => {
      button.addEventListener("click", () => {
        const direction = Number(button.dataset.agendaPeriod);
        state.reference = moveRangeReference(state.reference, state.rangeKey, direction);
        state.selectedDate = localDateKey(moveRangeReference(
          parseLocalDate(state.selectedDate),
          state.rangeKey,
          direction,
        ));
        options.onStateChange?.({
          reference: localDateKey(state.reference),
          selectedDate: state.selectedDate,
        });
        paint({ focusDate: true });
      });
    });
    root.querySelectorAll("[data-week-range]").forEach((button) => {
      button.addEventListener("click", () => {
        state.rangeKey = button.dataset.weekRange;
        state.reference = new Date();
        state.selectedDate = localDateKey(state.reference);
        state.collapsedDates.clear();
        options.onStateChange?.({
          rangeKey: state.rangeKey,
          reference: state.selectedDate,
          selectedDate: state.selectedDate,
          collapsedDates: "",
        });
        paint({ focusDate: true });
      });
    });
    root.querySelectorAll("[data-week-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        state.filterType = button.dataset.weekFilter;
        options.onStateChange?.({ filterType: state.filterType });
        paint();
      });
    });
    root.querySelector('[data-week-option="high"]')?.addEventListener("click", () => {
      state.highPriorityOnly = !state.highPriorityOnly;
      options.onStateChange?.({ highPriorityOnly: String(state.highPriorityOnly) });
      paint();
    });
    root.querySelector('[data-week-option="today"]')?.addEventListener("click", () => {
      state.plannedTodayOnly = !state.plannedTodayOnly;
      options.onStateChange?.({ plannedTodayOnly: String(state.plannedTodayOnly) });
      paint();
    });
    root.querySelector('[data-week-option="unfinished"]')?.addEventListener("click", () => {
      state.unfinishedOnly = !state.unfinishedOnly;
      options.onStateChange?.({ unfinishedOnly: String(state.unfinishedOnly) });
      paint();
    });
    root.querySelector("[data-agenda-today]")?.addEventListener("click", () => {
      state.reference = new Date();
      state.selectedDate = localDateKey(state.reference);
      options.onStateChange?.({
        reference: state.selectedDate,
        selectedDate: state.selectedDate,
      });
      paint({ focusDate: true });
    });
    root.querySelectorAll("[data-agenda-date]").forEach((button) => {
      button.addEventListener("click", () => {
        state.selectedDate = button.dataset.agendaDate;
        options.onStateChange?.({
          reference: localDateKey(state.reference),
          selectedDate: state.selectedDate,
        });
        paint({ focusDate: true });
      });
    });
    root.querySelectorAll("[data-agenda-collapse]").forEach((button) => {
      button.addEventListener("click", () => {
        const date = button.dataset.agendaCollapse;
        if (state.collapsedDates.has(date)) state.collapsedDates.delete(date);
        else state.collapsedDates.add(date);
        options.onStateChange?.({ collapsedDates: [...state.collapsedDates].join(",") });
        paint();
      });
    });
    if (typeof options.onOpenItem === "function") {
      root.querySelectorAll("[data-agenda-open]").forEach((control) => {
        control.addEventListener("click", (event) => {
          event.preventDefault();
          const item = model.groups
            .flatMap((group) => group.items)
            .find((candidate) => candidate.id === control.dataset.agendaOpen);
          if (item) options.onOpenItem(item);
        });
      });
    }
    if (typeof options.onItemAction === "function") {
      root.querySelectorAll("[data-week-item-action]").forEach((control) => {
        control.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const item = model.groups
            .flatMap((group) => group.items)
            .find((candidate) => candidate.id === control.dataset.weekItemId);
          if (item) options.onItemAction(item, control.dataset.weekItemAction);
        });
      });
    }
    root.querySelector('[data-agenda-empty-action="create"]')?.addEventListener("click", () => {
      options.onCreate?.(state.selectedDate);
    });
    if (focusDate) focusSelectedDay(root, state.selectedDate);
  };

  paint();
}
