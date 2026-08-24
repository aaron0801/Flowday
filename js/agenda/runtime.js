import { buildAgendaItems, createAgendaItemViewModel } from "./model.js";
import { selectSchoolCalendarEvents } from "../school-calendar/store.js";
import { flowdayRuntime } from "../platform/runtime.js";
import {
  courseOccurrenceToTimetableEntry,
  materializeCourseOccurrences,
} from "../courses/schedule-domain.js";
import { getState } from "../state.js";
import { localDateKey, parseLocalDate } from "../utils/date.js";

const agendaViewState = {
  week: {
    reference: "",
    selectedDate: "",
    rangeKey: "this-week",
    filterType: "all",
    highPriorityOnly: "false",
    plannedTodayOnly: "false",
    unfinishedOnly: "true",
    collapsedDates: "",
  },
  calendar: {
    month: "",
    selectedDate: "",
    mode: "month",
    visibleTypes: "all",
    courseId: "",
  },
  timetable: {
    reference: "",
    selectedDate: "",
    mode: "today",
    weekSegment: "weekdays",
  },
};

function normalizeTimetableMode(value) {
  if (value === "workweek" || value === "today") return value;
  if (value === "week" || value === "semester") return "workweek";
  return "today";
}

function normalizeScheduleEntries(courses = [], excludedCourseIds = new Set()) {
  return courses.flatMap((course) => {
    if (excludedCourseIds.has(course.id)) return [];
    if (!Array.isArray(course.schedule)) return [];
    return course.schedule
      .filter((entry) => entry && typeof entry === "object")
      .map((entry, index) => ({
        ...entry,
        id: String(entry.id ?? `${course.id}-schedule-${index}`),
        title: String(entry.title ?? course.name ?? "未命名課程"),
        courseId: course.id,
        courseName: course.name,
        courseColor: course.color,
        room: String(entry.room ?? course.room ?? ""),
        route: course.id ? `/courses/${encodeURIComponent(course.id)}` : "",
      }));
  });
}

export function calendarAgendaItems(items = []) {
  return Object.freeze(items.filter((item) => !(
    item.sourceType === "timetable"
    || item.metadata?.thingType === "course-session"
  )));
}

function addLocalYears(dateKey, amount) {
  const date = parseLocalDate(dateKey);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(date.getFullYear() + amount);
  return localDateKey(date);
}

function courseOccurrenceSnapshot(snapshot, courses, reference = new Date()) {
  const rules = (snapshot.course_schedule_rules ?? []).filter((row) => !row.deleted_at);
  if (!rules.length) return Object.freeze({ entries: Object.freeze([]), issues: Object.freeze([]) });
  const semesters = (snapshot.semesters ?? []).filter((row) => !row.deleted_at);
  const semesterStarts = semesters.map((row) => row.start_date).filter(Boolean).sort();
  const semesterEnds = semesters.map((row) => row.end_date).filter(Boolean).sort();
  const today = localDateKey(reference);
  const startDate = semesterStarts[0] ?? addLocalYears(today, -1);
  const endDate = semesterEnds.at(-1) ?? addLocalYears(today, 1);
  const materialized = materializeCourseOccurrences({
    rules,
    exceptions: snapshot.course_occurrence_exceptions ?? [],
    semesters,
    courses,
    startDate,
    endDate,
    includeCancelled: true,
  });
  const entries = materialized.occurrences.map((occurrence) => ({
    ...courseOccurrenceToTimetableEntry(occurrence),
    route: occurrence.courseId
      ? `/courses/${encodeURIComponent(occurrence.courseId)}`
      : "",
  }));
  return Object.freeze({
    entries: Object.freeze(entries),
    issues: materialized.issues,
  });
}

export function agendaRuntimeSnapshot() {
  const state = getState();
  const durableSnapshot = flowdayRuntime()?.repository?.snapshot?.() ?? {};
  const courseById = new Map(state.courses.map((course) => [course.id, course]));
  const things = (durableSnapshot.things ?? [])
    .filter((thing) => !thing.deleted_at && [
      "exam",
      "reminder",
      "personal-event",
      "project-stage",
    ].includes(thing.type))
    .map((thing) => {
      const course = courseById.get(thing.course_id);
      return {
        ...thing,
        course_name: course?.name ?? "",
        course_color: course?.color ?? "gray",
      };
    });
  const plannedAssignments = (durableSnapshot.things ?? [])
    .filter((thing) => (
      !thing.deleted_at
      && thing.type === "assignment"
      && thing.status !== "completed"
      && thing.start_date
      && thing.start_date !== thing.due_date
    ))
    .map((thing) => {
      const course = courseById.get(thing.course_id);
      return createAgendaItemViewModel({
        id: `${thing.id}-planned-${thing.start_date}`,
        sourceId: thing.id,
        sourceType: "assignment",
        title: thing.title,
        subtitle: thing.due_date ? `截止 ${thing.due_date}` : "未設定截止日期",
        startDate: thing.start_date,
        allDay: true,
        dateRole: "scheduled",
        courseId: thing.course_id,
        courseName: course?.name ?? "",
        courseColor: course?.color ?? "gray",
        category: "assignment-plan",
        categoryLabel: "已安排",
        status: thing.status,
        statusLabel: "已安排",
        priority: thing.priority,
        completed: false,
        route: `/assignments/${encodeURIComponent(thing.id)}`,
        metadata: {
          thingType: "assignment",
          assignmentId: thing.id,
          plannedDate: thing.start_date,
        },
      });
    });
  const schoolEvents = selectSchoolCalendarEvents({
    includeHidden: false,
    semester: "all",
    filter: "all",
    searchQuery: "",
  });
  const schedule = courseOccurrenceSnapshot(durableSnapshot, state.courses);
  const canonicalCourseIds = new Set(
    (durableSnapshot.course_schedule_rules ?? [])
      .filter((row) => !row.deleted_at)
      .map((row) => row.course_id),
  );
  const timetableEntries = [
    ...schedule.entries,
    ...normalizeScheduleEntries(state.courses, canonicalCourseIds),
  ];
  const items = buildAgendaItems({
    assignments: state.assignments,
    courses: state.courses,
    schoolEvents,
    things: [...things, ...plannedAssignments, ...schedule.entries],
    includeScheduledTasks: true,
    includeHiddenSchoolEvents: false,
  });
  // 固定課程只屬於課表／本週與首頁下一堂課，不投影到一般行事曆。
  // 使用者自行建立的 personal event、考試與校務事件仍完整保留。
  const calendarItems = calendarAgendaItems(items);
  return Object.freeze({
    items,
    calendarItems,
    timetableEntries: Object.freeze(timetableEntries),
    scheduleIssues: schedule.issues,
    courses: Object.freeze(state.courses.map((course) => Object.freeze({
      id: course.id,
      name: course.name,
      color: course.color,
    }))),
    weekStart: state.preferences.weekStart === "sunday" ? "sunday" : "monday",
  });
}

export function agendaRouteState(routeName, reference = new Date()) {
  const today = localDateKey(reference);
  if (routeName === "calendar") {
    return {
      month: agendaViewState.calendar.month || today.slice(0, 7),
      selectedDate: agendaViewState.calendar.selectedDate || today,
      mode: agendaViewState.calendar.mode || "month",
      visibleTypes: agendaViewState.calendar.visibleTypes || "all",
      courseId: agendaViewState.calendar.courseId || "",
    };
  }
  const key = routeName === "timetable" ? "timetable" : "week";
  const state = {
    reference: agendaViewState[key].reference || today,
    selectedDate: agendaViewState[key].selectedDate || today,
  };
  if (key === "week") {
    return {
      ...state,
      rangeKey: agendaViewState.week.rangeKey || "this-week",
      filterType: agendaViewState.week.filterType || "all",
      highPriorityOnly: agendaViewState.week.highPriorityOnly || "false",
      plannedTodayOnly: agendaViewState.week.plannedTodayOnly || "false",
      unfinishedOnly: agendaViewState.week.unfinishedOnly || "true",
      collapsedDates: agendaViewState.week.collapsedDates || "",
    };
  }
  if (key === "timetable") {
    return {
      ...state,
      mode: normalizeTimetableMode(agendaViewState.timetable.mode),
      weekSegment: agendaViewState.timetable.weekSegment === "weekend" ? "weekend" : "weekdays",
    };
  }
  return state;
}

export function updateAgendaRouteState(routeName, nextState = {}) {
  const key = routeName === "calendar"
    ? "calendar"
    : routeName === "timetable"
      ? "timetable"
      : "week";
  agendaViewState[key] = {
    ...agendaViewState[key],
    ...Object.fromEntries(
      Object.entries(nextState).filter(([, value]) => typeof value === "string"),
    ),
  };
  return { ...agendaViewState[key] };
}

export function resetAgendaRouteState() {
  Object.values(agendaViewState).forEach((value) => {
    Object.keys(value).forEach((key) => {
      value[key] = key === "filterType"
        ? "all"
        : key === "visibleTypes"
          ? "all"
        : key === "rangeKey"
          ? "this-week"
        : key === "mode"
          ? (value === agendaViewState.calendar
            ? "month"
            : value === agendaViewState.timetable
              ? "today"
              : "week")
        : key === "weekSegment"
          ? "weekdays"
        : key === "unfinishedOnly"
          ? "true"
        : key.endsWith("Only")
          ? "false"
          : "";
    });
  });
}
