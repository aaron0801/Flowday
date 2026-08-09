import { formatLocalDate, parseLocalDate } from "../utils/date.js";

export const AGENDA_ITEM_TYPES = Object.freeze([
  "assignment",
  "assignment-task",
  "school-event",
  "timetable",
  "thing",
]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const PRIORITY_LABELS = Object.freeze({
  critical: "最重要",
  high: "高優先",
  normal: "一般",
  low: "低優先",
  高: "高優先",
  中: "一般",
  低: "低優先",
});

const THING_TYPE_LABELS = Object.freeze({
  assignment: "作業",
  exam: "考試",
  "course-session": "課程",
  "school-event": "校務",
  reminder: "提醒",
  "personal-event": "個人行程",
  "project-stage": "專案",
  draft: "草稿",
  "inbox-item": "收件匣",
});

const THING_STATUS_LABELS = Object.freeze({
  inbox: "待整理",
  "not-started": "未開始",
  planned: "已安排",
  "in-progress": "進行中",
  waiting: "等待中",
  completed: "已完成",
  cancelled: "已取消",
  archived: "已封存",
});

function validDateKey(value) {
  const candidate = String(value ?? "").slice(0, 10);
  if (!ISO_DATE.test(candidate)) return "";
  const date = parseLocalDate(candidate);
  if (Number.isNaN(date.getTime())) return "";
  const [year, month, day] = candidate.split("-").map(Number);
  return date.getFullYear() === year
    && date.getMonth() + 1 === month
    && date.getDate() === day
    ? candidate
    : "";
}

function validTime(value) {
  const candidate = String(value ?? "").slice(0, 5);
  return TIME.test(candidate) ? candidate : "";
}

function dateAndTime(value, fallbackDate = "", fallbackTime = "") {
  const [date = fallbackDate, time = fallbackTime] = String(value ?? "").split("T");
  return {
    date: validDateKey(date || fallbackDate),
    time: validTime(time || fallbackTime),
  };
}

function normalizeRoute(route) {
  const value = String(route ?? "").trim();
  return value.startsWith("/") && !value.startsWith("//") ? value : "";
}

function normalizeText(value, fallback = "") {
  return String(value ?? fallback).trim();
}

function freezeMetadata(metadata) {
  const copy = metadata && typeof metadata === "object"
    ? structuredClone(metadata)
    : {};
  return Object.freeze(copy);
}

function endTimeFromEstimate(startTime, estimatedMinutes) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(startTime ?? ""))) return "";
  const duration = Number(estimatedMinutes);
  if (!Number.isFinite(duration) || duration <= 0) return "";
  const [hours, minutes] = startTime.split(":").map(Number);
  const end = Math.min((24 * 60) - 1, (hours * 60) + minutes + Math.round(duration));
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

function formatSpokenDate(item) {
  if (!item.startDate) return "未設定日期";
  const start = formatLocalDate(item.startDate, {
    year: "numeric",
    weekday: "long",
  });
  const end = item.endDate && item.endDate !== item.startDate
    ? `至${formatLocalDate(item.endDate, { year: "numeric", weekday: "long" })}`
    : "";
  const time = item.startTime ? `${item.startTime}${item.endTime ? `至${item.endTime}` : ""}` : "";
  return `${start}${end}${time ? `，${time}` : ""}`;
}

export function createAgendaItemViewModel(input = {}) {
  const id = normalizeText(input.id ?? input.sourceId);
  const title = normalizeText(input.title);
  if (!id) throw new TypeError("Agenda item id is required");
  if (!title) throw new TypeError("Agenda item title is required");

  const sourceType = AGENDA_ITEM_TYPES.includes(input.sourceType)
    ? input.sourceType
    : "thing";
  const start = dateAndTime(
    input.startAt ?? input.dueAt,
    input.startDate ?? input.date,
    input.startTime,
  );
  const requestedEnd = dateAndTime(input.endAt, input.endDate, input.endTime);
  const endDate = requestedEnd.date || start.date;
  if (start.date && endDate && endDate < start.date) {
    throw new RangeError("Agenda item endDate must not be earlier than startDate");
  }

  const status = normalizeText(input.status, "pending");
  const statusLabel = normalizeText(input.statusLabel, status);
  const priority = normalizeText(input.priority, "normal");
  const model = {
    agendaItem: true,
    id: `${sourceType}:${id}`,
    sourceType,
    sourceId: normalizeText(input.sourceId, id),
    title,
    subtitle: normalizeText(input.subtitle),
    startDate: start.date,
    endDate,
    startTime: start.time,
    endTime: requestedEnd.time,
    allDay: input.allDay === true || Boolean(start.date && !start.time),
    hasDate: Boolean(start.date),
    dateRole: normalizeText(input.dateRole, sourceType === "assignment" ? "due" : "event"),
    courseId: normalizeText(input.courseId),
    courseName: normalizeText(input.courseName),
    courseColor: normalizeText(input.courseColor, "gray"),
    category: normalizeText(input.category, sourceType),
    categoryLabel: normalizeText(input.categoryLabel),
    status,
    statusLabel,
    priority,
    priorityLabel: normalizeText(input.priorityLabel, PRIORITY_LABELS[priority] ?? "一般"),
    completed: Boolean(input.completed),
    actionable: input.actionable !== false,
    route: normalizeRoute(input.route),
    metadata: freezeMetadata(input.metadata),
  };
  model.accessibilityLabel = [
    model.courseName,
    model.title,
    model.categoryLabel,
    model.statusLabel,
    formatSpokenDate(model),
  ].filter(Boolean).join("，");
  return Object.freeze(model);
}

export function isAgendaItemViewModel(value) {
  return Boolean(
    value
    && value.agendaItem === true
    && typeof value.id === "string"
    && AGENDA_ITEM_TYPES.includes(value.sourceType),
  );
}

export function agendaItemFromAssignment(assignment = {}, {
  course = null,
} = {}) {
  const due = dateAndTime(assignment.dueAt, assignment.dueDate, assignment.dueTime);
  return createAgendaItemViewModel({
    id: assignment.id,
    sourceId: assignment.id,
    sourceType: "assignment",
    title: assignment.title,
    subtitle: assignment.nextAction ?? assignment.nextStepTitle ?? "",
    startDate: due.date,
    startTime: due.time,
    allDay: Boolean(due.date && !due.time),
    dateRole: "due",
    courseId: assignment.courseId,
    courseName: course?.name ?? assignment.courseName,
    courseColor: course?.color ?? assignment.courseColor,
    category: "assignment",
    categoryLabel: "作業",
    status: assignment.status,
    statusLabel: assignment.displayStatus ?? assignment.status,
    priority: assignment.priority,
    completed: assignment.status === "已完成" || Boolean(assignment.completedAt),
    route: assignment.id ? `/assignments/${encodeURIComponent(assignment.id)}` : "",
    metadata: {
      progress: assignment.progress ?? null,
      dueAt: assignment.dueAt ?? "",
      isOverdue: Boolean(assignment.isOverdue),
      estimatedMinutes: Number.isFinite(Number(assignment.estimatedMinutes))
        ? Math.max(0, Number(assignment.estimatedMinutes))
        : null,
    },
  });
}

export function agendaItemsFromAssignmentTasks(assignment = {}, {
  course = null,
} = {}) {
  const tasks = assignment.subtasks ?? assignment.tasks ?? [];
  return tasks
    .filter((task) => validDateKey(task.scheduledDate))
    .map((task) => createAgendaItemViewModel({
      id: task.id,
      sourceId: task.id,
      sourceType: "assignment-task",
      title: task.title,
      subtitle: assignment.title,
      startDate: task.scheduledDate,
      startTime: task.plannedStartTime ?? "",
      endTime: endTimeFromEstimate(task.plannedStartTime, task.estimatedMinutes),
      allDay: !task.plannedStartTime,
      dateRole: "scheduled",
      courseId: assignment.courseId,
      courseName: course?.name ?? assignment.courseName,
      courseColor: course?.color ?? assignment.courseColor,
      category: "assignment-task",
      categoryLabel: "安排任務",
      status: task.done ? "completed" : "pending",
      statusLabel: task.done ? "已完成" : "待完成",
      priority: assignment.priority,
      completed: Boolean(task.done),
      route: assignment.id ? `/assignments/${encodeURIComponent(assignment.id)}` : "",
      metadata: {
        assignmentId: assignment.id,
        assignmentTitle: assignment.title,
        estimatedMinutes: Number.isFinite(Number(task.estimatedMinutes))
          ? Math.max(0, Number(task.estimatedMinutes))
          : null,
        planOrder: Number.isFinite(Number(task.planOrder))
          ? Math.max(0, Number(task.planOrder))
          : null,
      },
    }));
}

export function agendaItemFromSchoolEvent(event = {}) {
  return createAgendaItemViewModel({
    id: event.id,
    sourceId: event.id,
    sourceType: "school-event",
    title: event.title,
    subtitle: event.description,
    startDate: event.startDate,
    endDate: event.endDate,
    allDay: event.allDay !== false,
    dateRole: "event",
    category: event.category,
    categoryLabel: event.categoryLabel ?? "校務",
    status: event.userStatus,
    statusLabel: event.userStatus === "handled" ? "已處理" : "尚未處理",
    priority: event.importance,
    completed: event.userStatus === "handled",
    route: "/school-calendar",
    metadata: {
      academicYear: event.academicYear ?? "",
      semester: event.semester ?? "",
      sourceFingerprint: event.sourceFingerprint ?? "",
      isHidden: Boolean(event.isHidden),
    },
  });
}

export function agendaItemFromThing(thing = {}) {
  const thingType = thing.type ?? thing.thingType ?? "personal-event";
  const usesDueDate = thingType === "assignment" || thingType === "reminder";
  const startDate = usesDueDate
    ? thing.due_date ?? thing.dueDate ?? thing.start_date ?? thing.startDate
    : thing.start_date ?? thing.startDate ?? thing.due_date ?? thing.dueDate;
  const startTime = usesDueDate
    ? thing.due_time ?? thing.dueTime ?? thing.start_time ?? thing.startTime
    : thing.start_time ?? thing.startTime ?? thing.due_time ?? thing.dueTime;
  const route = thing.route ?? {
    assignment: thing.id ? `/assignments/${encodeURIComponent(thing.id)}` : "",
    exam: thing.id ? `/exams/${encodeURIComponent(thing.id)}` : "",
    reminder: thing.id ? `/calendar/items/${encodeURIComponent(thing.id)}/edit` : "",
    "personal-event": thing.id ? `/calendar/items/${encodeURIComponent(thing.id)}/edit` : "",
    "project-stage": thing.id ? `/calendar/items/${encodeURIComponent(thing.id)}/edit` : "",
    "school-event": "/school-calendar",
    "inbox-item": "/inbox",
  }[thingType] ?? "";
  return createAgendaItemViewModel({
    id: thing.id,
    sourceId: thing.id,
    sourceType: thing.sourceType === "timetable" ? "timetable" : "thing",
    title: thing.title,
    subtitle: thing.subtitle ?? thing.location ?? "",
    startAt: thing.startAt ?? thing.dueAt,
    endAt: thing.endAt,
    startDate,
    endDate: thing.end_date ?? thing.endDate,
    startTime,
    endTime: thing.end_time ?? thing.endTime,
    allDay: thing.all_day ?? thing.allDay,
    dateRole: usesDueDate ? "due" : "event",
    courseId: thing.course_id ?? thing.courseId,
    courseName: thing.course_name ?? thing.courseName,
    courseColor: thing.course_color ?? thing.courseColor,
    category: thingType,
    categoryLabel: thing.categoryLabel ?? thing.typeLabel ?? THING_TYPE_LABELS[thingType],
    status: thing.status,
    statusLabel: thing.statusLabel ?? THING_STATUS_LABELS[thing.status] ?? thing.status,
    priority: thing.priority,
    completed: thing.status === "completed" || Boolean(thing.completed_at ?? thing.completedAt),
    route,
    metadata: {
      thingType,
      semesterId: thing.semester_id ?? thing.semesterId ?? "",
      source: thing.source ?? "",
      syncStatus: thing.sync_status ?? thing.syncStatus ?? "",
      revision: thing.revision ?? 0,
      estimatedMinutes: Number.isFinite(Number(
        thing.estimated_minutes ?? thing.estimatedMinutes,
      ))
        ? Math.max(0, Number(thing.estimated_minutes ?? thing.estimatedMinutes))
        : null,
    },
  });
}

export function buildAgendaItems({
  assignments = [],
  courses = [],
  schoolEvents = [],
  things = [],
  includeScheduledTasks = true,
  includeHiddenSchoolEvents = false,
} = {}) {
  const coursesById = new Map(courses.map((course) => [course.id, course]));
  const assignmentItems = assignments.flatMap((assignment) => {
    const course = coursesById.get(assignment.courseId) ?? null;
    const items = [agendaItemFromAssignment(assignment, { course })];
    if (includeScheduledTasks) {
      items.push(...agendaItemsFromAssignmentTasks(assignment, { course }));
    }
    return items;
  });
  const schoolItems = schoolEvents
    .filter((event) => includeHiddenSchoolEvents || !event.isHidden)
    .map(agendaItemFromSchoolEvent);
  return [
    ...assignmentItems,
    ...schoolItems,
    ...things.map((thing) => (
      isAgendaItemViewModel(thing) ? thing : agendaItemFromThing(thing)
    )),
  ];
}
