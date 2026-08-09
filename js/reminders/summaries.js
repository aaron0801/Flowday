import { localDateKey } from "../utils/date.js";

function dateKey(value) {
  const candidate = String(value ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : "";
}

function addDays(value, amount) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  date.setDate(date.getDate() + amount);
  return localDateKey(date);
}

function mondayOf(value) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  const offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return localDateKey(date);
}

function normalized(item, index) {
  const metadata = item?.metadata && typeof item.metadata === "object" ? item.metadata : {};
  const startDate = dateKey(item?.startDate ?? item?.date ?? item?.dueDate);
  const completedAt = dateKey(item?.completedAt ?? metadata.completedAt);
  return Object.freeze({
    ...item,
    id: String(item?.id ?? `summary-item-${index}`),
    title: String(item?.title ?? "未命名事項").trim() || "未命名事項",
    startDate,
    startTime: String(item?.startTime ?? item?.time ?? "").slice(0, 5),
    category: String(item?.category ?? metadata.thingType ?? item?.type ?? "thing"),
    priority: String(item?.priority ?? "normal"),
    completed: Boolean(item?.completed || item?.status === "completed" || item?.status === "已完成"),
    completedAt,
    dateRole: String(item?.dateRole ?? "event"),
  });
}

function sort(items) {
  return [...items].sort((left, right) => (
    left.startDate.localeCompare(right.startDate)
    || String(left.startTime || "24:00").localeCompare(String(right.startTime || "24:00"))
    || left.title.localeCompare(right.title, "zh-Hant")
  ));
}

function normalizeItems(items) {
  return (Array.isArray(items) ? items : []).map(normalized);
}

function isDeadline(item) {
  return item.dateRole === "due" || ["assignment", "exam", "project-stage"].includes(item.category);
}

function isClass(item) {
  return ["course-session", "timetable"].includes(item.category);
}

function summaryBase(kind, reference) {
  return {
    kind,
    generatedAt: reference.toISOString(),
    date: localDateKey(reference),
  };
}

export function buildMorningSummary(items = [], {
  reference = new Date(),
  maximum = 8,
} = {}) {
  const today = localDateKey(reference);
  const rows = normalizeItems(items);
  const overdue = sort(rows.filter((item) => (
    !item.completed && isDeadline(item) && item.startDate && item.startDate < today
  )));
  const todayItems = sort(rows.filter((item) => !item.completed && item.startDate === today));
  const classes = todayItems.filter(isClass);
  const deadlines = todayItems.filter(isDeadline);
  const priority = [...overdue, ...todayItems.filter((item) => item.priority === "critical")];
  return Object.freeze({
    ...summaryBase("morning", reference),
    headline: todayItems.length
      ? `今天有 ${todayItems.length} 項安排${overdue.length ? `，另有 ${overdue.length} 項已逾期` : ""}`
      : (overdue.length ? `今天沒有新安排，但有 ${overdue.length} 項已逾期` : "今天目前沒有待處理安排"),
    counts: Object.freeze({
      today: todayItems.length,
      overdue: overdue.length,
      classes: classes.length,
      deadlines: deadlines.length,
    }),
    sections: Object.freeze({
      priority: Object.freeze(priority.slice(0, maximum)),
      overdue: Object.freeze(overdue.slice(0, maximum)),
      timeline: Object.freeze(todayItems.slice(0, maximum)),
      classes: Object.freeze(classes.slice(0, maximum)),
      deadlines: Object.freeze(deadlines.slice(0, maximum)),
    }),
  });
}

export function buildEveningSummary(items = [], {
  reference = new Date(),
  maximum = 8,
} = {}) {
  const today = localDateKey(reference);
  const tomorrow = addDays(today, 1);
  const rows = normalizeItems(items);
  const completedToday = sort(rows.filter((item) => item.completed && item.completedAt === today));
  const unfinished = sort(rows.filter((item) => !item.completed && item.startDate === today));
  const tomorrowItems = sort(rows.filter((item) => !item.completed && item.startDate === tomorrow));
  return Object.freeze({
    ...summaryBase("evening", reference),
    headline: unfinished.length
      ? `今天還有 ${unfinished.length} 項未完成，明天有 ${tomorrowItems.length} 項安排`
      : `今天的安排已整理完成，明天有 ${tomorrowItems.length} 項安排`,
    counts: Object.freeze({
      completedToday: completedToday.length,
      unfinished: unfinished.length,
      tomorrow: tomorrowItems.length,
    }),
    sections: Object.freeze({
      completedToday: Object.freeze(completedToday.slice(0, maximum)),
      unfinished: Object.freeze(unfinished.slice(0, maximum)),
      tomorrow: Object.freeze(tomorrowItems.slice(0, maximum)),
    }),
  });
}

export function buildWeeklySummary(items = [], {
  reference = new Date(),
  maximumPerSection = 12,
} = {}) {
  const today = localDateKey(reference);
  const startDate = mondayOf(today);
  const endDate = addDays(startDate, 6);
  const rows = normalizeItems(items).filter((item) => (
    item.startDate && item.startDate >= startDate && item.startDate <= endDate
  ));
  const pending = sort(rows.filter((item) => !item.completed));
  const completed = sort(rows.filter((item) => item.completed));
  const deadlines = pending.filter(isDeadline);
  const exams = pending.filter((item) => item.category === "exam");
  const classes = pending.filter(isClass);
  const schoolEvents = pending.filter((item) => item.category === "school-event");
  const perDay = Object.freeze(Array.from({ length: 7 }, (_, index) => {
    const date = addDays(startDate, index);
    const dayItems = rows.filter((item) => item.startDate === date);
    return Object.freeze({
      date,
      total: dayItems.length,
      pending: dayItems.filter((item) => !item.completed).length,
      completed: dayItems.filter((item) => item.completed).length,
    });
  }));
  const busiestDay = [...perDay].sort((left, right) => right.pending - left.pending)[0] ?? null;
  return Object.freeze({
    ...summaryBase("weekly", reference),
    startDate,
    endDate,
    headline: pending.length
      ? `本週有 ${pending.length} 項待處理，包含 ${deadlines.length} 項期限`
      : "本週目前沒有待處理事項",
    counts: Object.freeze({
      total: rows.length,
      pending: pending.length,
      completed: completed.length,
      deadlines: deadlines.length,
      exams: exams.length,
      classes: classes.length,
      schoolEvents: schoolEvents.length,
    }),
    busiestDay,
    perDay,
    sections: Object.freeze({
      deadlines: Object.freeze(deadlines.slice(0, maximumPerSection)),
      exams: Object.freeze(exams.slice(0, maximumPerSection)),
      classes: Object.freeze(classes.slice(0, maximumPerSection)),
      schoolEvents: Object.freeze(schoolEvents.slice(0, maximumPerSection)),
    }),
  });
}
