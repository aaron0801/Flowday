import { agendaItemsForDate, sortAgendaItems } from "../agenda/selectors.js";
import { localDateKey } from "../utils/date.js";

const MINUTES_PER_DAY_LIMIT = 24 * 60;

function clampMinutes(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.min(MINUTES_PER_DAY_LIMIT, Math.round(minutes));
}

function estimatedMinutes(item) {
  return clampMinutes(
    item.metadata?.estimatedMinutes
    ?? item.metadata?.estimated_minutes
    ?? item.metadata?.durationMinutes
    ?? 0,
  );
}

function planRank(item) {
  if (item.metadata?.isRequiredToday) return 0;
  if (item.startTime) return 1;
  if (item.dateRole === "due") return 2;
  if (item.sourceType === "assignment-task") return 3;
  return 4;
}

export function selectTodayPlan(items = [], {
  reference = new Date(),
  includeCompleted = false,
} = {}) {
  const date = localDateKey(reference);
  return sortAgendaItems(
    agendaItemsForDate(items, date, { includeCompleted }),
  ).sort((left, right) => (
    planRank(left) - planRank(right)
    || Number(left.metadata?.planOrder ?? Number.MAX_SAFE_INTEGER)
      - Number(right.metadata?.planOrder ?? Number.MAX_SAFE_INTEGER)
    || String(left.startTime || "24:00").localeCompare(String(right.startTime || "24:00"))
    || left.id.localeCompare(right.id)
  ));
}

export function createTodayPlanPatch(item, {
  reference = new Date(),
  plannedStartTime = null,
  estimatedDuration = null,
  order = 0,
} = {}) {
  if (!item?.sourceId) throw new TypeError("A stable source id is required");
  const date = localDateKey(reference);
  if (item.sourceType === "assignment-task") {
    return Object.freeze({
      entityType: "item_blocks",
      entityId: item.sourceId,
      changes: Object.freeze({
        scheduled_date: date,
        planned_start_time: plannedStartTime || null,
        estimated_minutes: clampMinutes(estimatedDuration) || null,
        plan_order: Number.isFinite(Number(order)) ? Math.max(0, Number(order)) : 0,
      }),
    });
  }
  return Object.freeze({
    entityType: "things",
    entityId: item.sourceId,
    changes: Object.freeze({
      start_date: date,
      start_time: plannedStartTime || null,
      status: item.completed ? "completed" : "planned",
      sort_order: Number.isFinite(Number(order)) ? Number(order) : 0,
      metadata: Object.freeze({
        estimated_minutes: clampMinutes(estimatedDuration) || null,
      }),
    }),
  });
}

export function createMoveToTomorrowPatch(item, {
  reference = new Date(),
} = {}) {
  const tomorrow = new Date(reference.getTime());
  tomorrow.setHours(12, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return createTodayPlanPatch(item, { reference: tomorrow });
}

export function summarizeWorkload(items = []) {
  const totalMinutes = items.reduce((total, item) => total + estimatedMinutes(item), 0);
  const unknownCount = items.filter((item) => !estimatedMinutes(item)).length;
  return Object.freeze({
    itemCount: items.length,
    estimatedMinutes: totalMinutes,
    estimatedHours: Math.round((totalMinutes / 60) * 10) / 10,
    unknownCount,
    load: totalMinutes > 480 ? "overloaded" : totalMinutes > 300 ? "heavy" : "manageable",
  });
}

function toMinutes(time) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time ?? ""));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function toTime(minutes) {
  const value = Math.max(0, Math.min(MINUTES_PER_DAY_LIMIT - 1, Math.round(minutes)));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function findFreeWindows(items = [], {
  dayStart = "08:00",
  dayEnd = "21:00",
  minimumMinutes = 30,
} = {}) {
  const start = toMinutes(dayStart);
  const end = toMinutes(dayEnd);
  if (start == null || end == null || end <= start) return [];
  const busy = items
    .map((item) => ({
      start: toMinutes(item.startTime),
      end: toMinutes(item.endTime),
    }))
    .filter((slot) => slot.start != null && slot.end != null && slot.end > slot.start)
    .map((slot) => ({
      start: Math.max(start, slot.start),
      end: Math.min(end, slot.end),
    }))
    .filter((slot) => slot.end > slot.start)
    .sort((left, right) => left.start - right.start || left.end - right.end);
  const merged = [];
  busy.forEach((slot) => {
    const previous = merged.at(-1);
    if (previous && slot.start <= previous.end) {
      previous.end = Math.max(previous.end, slot.end);
    } else {
      merged.push({ ...slot });
    }
  });
  const windows = [];
  let cursor = start;
  merged.forEach((slot) => {
    if (slot.start - cursor >= minimumMinutes) {
      windows.push({
        startTime: toTime(cursor),
        endTime: toTime(slot.start),
        durationMinutes: slot.start - cursor,
      });
    }
    cursor = Math.max(cursor, slot.end);
  });
  if (end - cursor >= minimumMinutes) {
    windows.push({
      startTime: toTime(cursor),
      endTime: toTime(end),
      durationMinutes: end - cursor,
    });
  }
  return windows.map(Object.freeze);
}

export function recommendForFreeWindow(candidates = [], window = null) {
  const available = Number(window?.durationMinutes) || 0;
  return [...candidates]
    .filter((item) => !item.completed)
    .map((item) => ({ item, minutes: estimatedMinutes(item) }))
    .filter(({ minutes }) => minutes > 0 && minutes <= available)
    .sort((left, right) => (
      (left.item.priority === "critical" ? 0 : left.item.priority === "high" ? 1 : 2)
      - (right.item.priority === "critical" ? 0 : right.item.priority === "high" ? 1 : 2)
      || right.minutes - left.minutes
      || left.item.id.localeCompare(right.item.id)
    ))
    .map(({ item }) => item);
}
