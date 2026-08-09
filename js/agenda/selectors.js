import { createAgendaItemViewModel, isAgendaItemViewModel } from "./model.js";
import { localDateKey, parseLocalDate } from "../utils/date.js";

export const AGENDA_RANGE_KEYS = Object.freeze([
  "today",
  "tomorrow",
  "three-days",
  "this-week",
  "next-week",
  "this-month",
  "undated",
]);

const RANGE_LABELS = Object.freeze({
  today: "今天",
  tomorrow: "明天",
  "three-days": "三天內",
  "this-week": "本週",
  "next-week": "下週",
  "this-month": "本月",
  undated: "無日期",
});

const PRIORITY_RANK = Object.freeze({
  critical: 0,
  high: 1,
  高: 1,
  normal: 2,
  中: 2,
  low: 3,
  低: 3,
});

function explicitLocalDate(value) {
  const candidate = String(value ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return "";
  const date = parseLocalDate(candidate);
  const [year, month, day] = candidate.split("-").map(Number);
  return !Number.isNaN(date.getTime())
    && date.getFullYear() === year
    && date.getMonth() + 1 === month
    && date.getDate() === day
    ? candidate
    : "";
}

function localNoon(value = new Date()) {
  const date = value instanceof Date
    ? new Date(value.getTime())
    : parseLocalDate(String(value));
  if (Number.isNaN(date.getTime())) return new Date(Number.NaN);
  date.setHours(12, 0, 0, 0);
  return date;
}

export function addLocalDays(value, amount) {
  const date = localNoon(value);
  date.setDate(date.getDate() + Number(amount));
  return date;
}

export function startOfAgendaWeek(reference = new Date(), weekStart = "monday") {
  const date = localNoon(reference);
  const weekday = date.getDay();
  const offset = weekStart === "sunday" ? weekday : (weekday + 6) % 7;
  date.setDate(date.getDate() - offset);
  return date;
}

export function agendaWeekDays(reference = new Date(), weekStart = "monday") {
  const start = startOfAgendaWeek(reference, weekStart);
  return Array.from({ length: 7 }, (_, index) => {
    const date = addLocalDays(start, index);
    return {
      date: localDateKey(date),
      day: date.getDate(),
      weekday: date.getDay(),
      label: new Intl.DateTimeFormat("zh-TW", {
        weekday: "short",
        month: "numeric",
        day: "numeric",
      }).format(date),
      shortWeekday: new Intl.DateTimeFormat("zh-TW", {
        weekday: "narrow",
      }).format(date),
    };
  });
}

function agendaDayDescriptor(date) {
  return {
    date: localDateKey(date),
    day: date.getDate(),
    weekday: date.getDay(),
    label: new Intl.DateTimeFormat("zh-TW", {
      weekday: "short",
      month: "numeric",
      day: "numeric",
    }).format(date),
    shortWeekday: new Intl.DateTimeFormat("zh-TW", {
      weekday: "narrow",
    }).format(date),
  };
}

export function agendaRangeFor(
  rangeKey,
  reference = new Date(),
  { weekStart = "monday" } = {},
) {
  const key = AGENDA_RANGE_KEYS.includes(rangeKey) ? rangeKey : "today";
  if (key === "undated") {
    return Object.freeze({
      key,
      label: RANGE_LABELS[key],
      startDate: "",
      endDate: "",
      undated: true,
    });
  }

  const today = localNoon(reference);
  let start = today;
  let end = today;
  if (key === "tomorrow") {
    start = addLocalDays(today, 1);
    end = start;
  } else if (key === "three-days") {
    end = addLocalDays(today, 2);
  } else if (key === "this-week") {
    start = startOfAgendaWeek(today, weekStart);
    end = addLocalDays(start, 6);
  } else if (key === "next-week") {
    start = addLocalDays(startOfAgendaWeek(today, weekStart), 7);
    end = addLocalDays(start, 6);
  } else if (key === "this-month") {
    start = new Date(today.getFullYear(), today.getMonth(), 1, 12);
    end = new Date(today.getFullYear(), today.getMonth() + 1, 0, 12);
  }
  return Object.freeze({
    key,
    label: RANGE_LABELS[key],
    startDate: localDateKey(start),
    endDate: localDateKey(end),
    undated: false,
  });
}

export function agendaDaysForRange(
  rangeKey,
  reference = new Date(),
  { weekStart = "monday" } = {},
) {
  const range = agendaRangeFor(rangeKey, reference, { weekStart });
  if (range.undated || !range.startDate || !range.endDate) return Object.freeze([]);
  const start = localNoon(range.startDate);
  const end = localNoon(range.endDate);
  const days = [];
  for (let cursor = start; cursor <= end; cursor = addLocalDays(cursor, 1)) {
    days.push(Object.freeze(agendaDayDescriptor(cursor)));
  }
  return Object.freeze(days);
}

function normalizeAgendaItem(item) {
  return isAgendaItemViewModel(item) ? item : createAgendaItemViewModel(item);
}

function overlapsRange(item, range) {
  if (range.undated) return !item.hasDate;
  if (!item.hasDate) return false;
  const itemEnd = item.endDate || item.startDate;
  return item.startDate <= range.endDate && itemEnd >= range.startDate;
}

export function sortAgendaItems(items = []) {
  return [...items].sort((left, right) => {
    if (left.hasDate !== right.hasDate) return left.hasDate ? -1 : 1;
    return (
      String(left.startDate).localeCompare(String(right.startDate))
      || String(left.startTime || "24:00").localeCompare(String(right.startTime || "24:00"))
      || (PRIORITY_RANK[left.priority] ?? 2) - (PRIORITY_RANK[right.priority] ?? 2)
      || left.title.localeCompare(right.title, "zh-Hant")
      || left.id.localeCompare(right.id)
    );
  });
}

export function selectAgendaByRange(
  items = [],
  rangeKey,
  {
    reference = new Date(),
    weekStart = "monday",
    includeCompleted = true,
  } = {},
) {
  const range = agendaRangeFor(rangeKey, reference, { weekStart });
  const normalized = items.map(normalizeAgendaItem);
  return sortAgendaItems(normalized.filter((item) => (
    overlapsRange(item, range)
    && (includeCompleted || !item.completed)
  )));
}

export const selectAgendaToday = (items, options) =>
  selectAgendaByRange(items, "today", options);

export const selectAgendaTomorrow = (items, options) =>
  selectAgendaByRange(items, "tomorrow", options);

export const selectAgendaNextThreeDays = (items, options) =>
  selectAgendaByRange(items, "three-days", options);

export const selectAgendaThisWeek = (items, options) =>
  selectAgendaByRange(items, "this-week", options);

export const selectAgendaNextWeek = (items, options) =>
  selectAgendaByRange(items, "next-week", options);

export const selectAgendaThisMonth = (items, options) =>
  selectAgendaByRange(items, "this-month", options);

export const selectAgendaUndated = (items, options) =>
  selectAgendaByRange(items, "undated", options);

export function agendaItemsForDate(items = [], dateKey, {
  includeCompleted = true,
} = {}) {
  const date = String(dateKey ?? "");
  return sortAgendaItems(items.map(normalizeAgendaItem).filter((item) => (
    item.hasDate
    && item.startDate <= date
    && (item.endDate || item.startDate) >= date
    && (includeCompleted || !item.completed)
  )));
}

export function groupAgendaByDate(items = [], dates = []) {
  return dates.map((date) => ({
    ...date,
    items: agendaItemsForDate(items, date.date),
  }));
}

export function agendaMonthMatrix(
  monthKey,
  items = [],
  {
    weekStart = "monday",
    includeCompleted = true,
  } = {},
) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey))) return [];
  const [year, month] = String(monthKey).split("-").map(Number);
  const first = new Date(year, month - 1, 1, 12);
  if (first.getFullYear() !== year || first.getMonth() !== month - 1) return [];
  const last = new Date(year, month, 0, 12);
  const leading = weekStart === "sunday"
    ? first.getDay()
    : (first.getDay() + 6) % 7;
  const cells = Array.from({ length: leading }, () => null);
  for (let day = 1; day <= last.getDate(); day += 1) {
    const date = localDateKey(new Date(year, month - 1, day, 12));
    cells.push({
      date,
      day,
      items: agendaItemsForDate(items, date, { includeCompleted }),
    });
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function moveAgendaMonth(monthKey, amount) {
  const [year, month] = String(monthKey).split("-").map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month)) return "";
  const date = new Date(year, month - 1 + Number(amount), 1, 12);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function materializeTimetableEntries(entries = [], {
  reference = new Date(),
  weekStart = "monday",
} = {}) {
  const days = agendaWeekDays(reference, weekStart);
  const weekdayDates = new Map(days.map((day) => [day.weekday, day.date]));
  const weekdayAliases = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
    日: 0,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
  };
  return entries.flatMap((entry) => {
    if (isAgendaItemViewModel(entry) && entry.hasDate) return [entry];
    const explicitDate = explicitLocalDate(entry.startDate ?? entry.date);
    if (explicitDate) {
      return [createAgendaItemViewModel({
        ...entry,
        id: entry.id,
        sourceId: entry.sourceId ?? entry.id,
        sourceType: "timetable",
        startDate: explicitDate,
        endDate: explicitLocalDate(entry.endDate) || explicitDate,
        startTime: entry.startTime,
        endTime: entry.endTime,
        allDay: false,
        dateRole: "scheduled",
        category: "class",
        categoryLabel: entry.categoryLabel ?? "課程",
        statusLabel: entry.statusLabel ?? "正常上課",
        route: entry.route,
        metadata: {
          ...(entry.metadata ?? {}),
          room: entry.room ?? entry.metadata?.room ?? "",
          recurringSourceId: entry.sourceId ?? entry.id,
        },
      })];
    }
    const numericWeekday = Number.isInteger(entry.weekday)
      ? entry.weekday
      : weekdayAliases[String(entry.weekday ?? "").toLowerCase()];
    const date = weekdayDates.get(numericWeekday);
    if (!date) return [];
    return [createAgendaItemViewModel({
      ...entry,
      id: `${entry.id}-${date}`,
      sourceId: entry.id,
      sourceType: "timetable",
      startDate: date,
      endDate: date,
      startTime: entry.startTime,
      endTime: entry.endTime,
      allDay: false,
      dateRole: "scheduled",
      category: "class",
      categoryLabel: entry.categoryLabel ?? "課程",
      route: entry.route,
      metadata: {
        ...(entry.metadata ?? {}),
        room: entry.room ?? entry.metadata?.room ?? "",
        recurringSourceId: entry.id,
      },
    })];
  });
}
