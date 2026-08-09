import {
  addLocalDays,
  agendaItemsForDate,
  agendaRangeFor,
  selectAgendaNextThreeDays,
  selectAgendaThisWeek,
  sortAgendaItems,
} from "../agenda/selectors.js";
import { localDateKey } from "../utils/date.js";

const PRIORITY_RANK = Object.freeze({
  critical: 0,
  high: 1,
  高: 1,
  normal: 2,
  中: 2,
  low: 3,
  低: 3,
});

function isAssignment(item) {
  return item.sourceType === "assignment"
    || item.metadata?.thingType === "assignment";
}

function isCourse(item) {
  return item.sourceType === "timetable"
    || item.metadata?.thingType === "course-session";
}

function isSchoolEvent(item) {
  return item.sourceType === "school-event"
    || item.metadata?.thingType === "school-event";
}

function isDueItem(item) {
  return item.dateRole === "due" || isAssignment(item);
}

function isOverdue(item, today) {
  return Boolean(
    !item.completed
    && item.hasDate
    && isDueItem(item)
    && (item.endDate || item.startDate) < today,
  );
}

function distanceInDays(dateKey, todayKey) {
  if (!dateKey || !todayKey) return Number.POSITIVE_INFINITY;
  const [year, month, day] = dateKey.split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = todayKey.split("-").map(Number);
  return Math.round(
    (
      Date.UTC(year, month - 1, day)
      - Date.UTC(todayYear, todayMonth - 1, todayDay)
    ) / 86_400_000,
  );
}

function urgencyRank(item, today) {
  const distance = distanceInDays(item.startDate, today);
  if (isOverdue(item, today)) return 0;
  if (isDueItem(item) && distance === 0) return 1;
  if (
    distance === 0
    && item.startTime
    && (item.sourceType === "timetable" || item.metadata?.thingType === "exam")
  ) return 2;
  if (isDueItem(item) && distance === 1) return 3;
  if (
    isDueItem(item)
    && distance <= 3
    && (PRIORITY_RANK[item.priority] ?? 2) <= 1
  ) return 4;
  if (isSchoolEvent(item) && (PRIORITY_RANK[item.priority] ?? 2) <= 1) return 5;
  if (distance === 0) return 6;
  return 7;
}

function focusItems(items, today) {
  return [...items]
    .filter((item) => !item.completed && item.actionable !== false)
    .sort((left, right) => (
      urgencyRank(left, today) - urgencyRank(right, today)
      || (PRIORITY_RANK[left.priority] ?? 2) - (PRIORITY_RANK[right.priority] ?? 2)
      || String(left.startDate).localeCompare(String(right.startDate))
      || String(left.startTime || "24:00").localeCompare(String(right.startTime || "24:00"))
      || left.title.localeCompare(right.title, "zh-Hant")
      || left.id.localeCompare(right.id)
    ));
}

function busiestDate(items, reference) {
  const range = agendaRangeFor("this-week", reference);
  const counts = new Map();
  items
    .filter((item) => (
      !item.completed
      && item.hasDate
      && item.startDate <= range.endDate
      && (item.endDate || item.startDate) >= range.startDate
    ))
    .forEach((item) => {
      const first = item.startDate < range.startDate ? range.startDate : item.startDate;
      const last = (item.endDate || item.startDate) > range.endDate
        ? range.endDate
        : (item.endDate || item.startDate);
      for (
        let cursor = first;
        cursor <= last;
        cursor = localDateKey(addLocalDays(cursor, 1))
      ) {
        counts.set(cursor, (counts.get(cursor) ?? 0) + 1);
      }
    });
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]
    ?? null;
}

function assistantSummary({
  courseCount,
  pendingTodayCount,
  overdueCount,
  focus,
}) {
  const parts = [];
  if (courseCount) parts.push(`今天有 ${courseCount} 堂課`);
  if (pendingTodayCount) parts.push(`${pendingTodayCount} 件待處理`);
  if (overdueCount) parts.push(`${overdueCount} 件已逾期`);
  if (!parts.length) return "今天目前沒有必須處理的事項。";
  const suggestion = focus
    ? `建議先處理「${focus.title}」。`
    : "可先整理收件匣或安排本週事項。";
  return `${parts.join("、")}。${suggestion}`;
}

export function buildHomeDashboard(items = [], {
  reference = new Date(),
  schoolReminderLimit = 3,
  upcomingLimit = 3,
} = {}) {
  const today = localDateKey(reference);
  const active = items.filter((item) => !item.completed);
  const todayItems = agendaItemsForDate(active, today, { includeCompleted: false });
  const courses = todayItems.filter(isCourse);
  const dueToday = todayItems.filter(isDueItem);
  const overdue = sortAgendaItems(active.filter((item) => isOverdue(item, today)));
  const focus = focusItems(active, today)[0] ?? null;
  const nextThreeDays = selectAgendaNextThreeDays(active, {
    reference,
    includeCompleted: false,
  });
  const upcoming = nextThreeDays
    .filter((item) => item.startDate > today && !isSchoolEvent(item))
    .slice(0, upcomingLimit);
  const schoolReminders = focusItems(
    active.filter((item) => isSchoolEvent(item)),
    today,
  ).slice(0, schoolReminderLimit);
  const weekImportant = selectAgendaThisWeek(active, {
    reference,
    includeCompleted: false,
  }).filter((item) => (
    item.metadata?.thingType === "exam"
    || isSchoolEvent(item)
    || (PRIORITY_RANK[item.priority] ?? 2) <= 1
  ));
  const busy = busiestDate(active, reference);
  const pendingToday = todayItems.filter((item) => item.actionable !== false);

  return Object.freeze({
    today,
    focus,
    summary: Object.freeze({
      courseCount: courses.length,
      pendingTodayCount: pendingToday.length,
      dueTodayCount: dueToday.length,
      overdueCount: overdue.length,
      busiestDate: busy?.[0] ?? "",
      busiestCount: busy?.[1] ?? 0,
    }),
    assistant: assistantSummary({
      courseCount: courses.length,
      pendingTodayCount: pendingToday.length,
      overdueCount: overdue.length,
      focus,
    }),
    sections: Object.freeze({
      today: Object.freeze(todayItems),
      upcoming: Object.freeze(upcoming),
      schoolReminders: Object.freeze(schoolReminders),
      weekImportant: Object.freeze(weekImportant),
      overdue: Object.freeze(overdue),
    }),
    visibleSections: Object.freeze([
      focus ? "focus" : "",
      todayItems.length ? "today" : "",
      schoolReminders.length ? "school-reminders" : "",
      upcoming.length ? "upcoming" : "",
      weekImportant.length ? "week-important" : "",
      overdue.length ? "overdue" : "",
    ].filter(Boolean)),
  });
}
