import { initialAssignments, initialCourses, initialSettings } from "./mock-data.js";
import { combineDateTime, getDayDistance, localDateKey, todayKey } from "./utils/date.js";
import { uid } from "./utils/dom.js";
import { loadPreferences, savePreferences } from "./utils/preferences.js";

const clone = (value) => structuredClone(value);
const listeners = new Set();
let lastCreate = { signature: "", at: 0, id: "" };

function normalizeAssignmentData(courses, assignments, preferences = initialSettings) {
  const normalized = {
    courses: clone(courses),
    assignments: [],
    tasks: [],
    deliverables: [],
    requirements: [],
    gradingCriteria: [],
    resources: [],
    preferences: { ...clone(initialSettings), ...clone(preferences) },
    ui: {
      assignmentList: {
        query: "",
        filter: "全部",
        courseId: "",
        overdueOnly: false,
        highPriorityOnly: false,
        sort: "最快到期",
        searchOpen: false,
      },
      quickPaste: {
        sourceText: "",
        parsed: null,
      },
      home: {
        showCompleted: false,
      },
    },
  };

  assignments.forEach((source) => {
    const {
      subtasks = [],
      deliverables = [],
      teacherRequirements = [],
      gradingCriteria = [],
      resources = [],
      progress: _legacyProgress,
      ...assignment
    } = clone(source);
    normalized.assignments.push({
      ...assignment,
      archived: Boolean(assignment.archived),
      completedAt:
        assignment.completedAt
        ?? (assignment.status === "已完成"
          ? assignment.updatedAt ?? assignment.dueAt ?? combineDateTime(localDateKey(), "12:00")
          : null),
      manualInProgress:
        assignment.manualInProgress
        ?? (assignment.status === "進行中"),
      createdAt: assignment.createdAt || combineDateTime(localDateKey(), "12:00"),
    });
    subtasks.forEach((task, index) => {
      normalized.tasks.push({
        ...task,
        assignmentId: assignment.id,
        order: index,
        scheduledDate: task.scheduledDate ?? (task.today ? todayKey() : null),
      });
    });
    deliverables.forEach((item, index) => {
      normalized.deliverables.push({ ...item, assignmentId: assignment.id, order: index });
    });
    teacherRequirements.forEach((title, index) => {
      normalized.requirements.push({
        id: uid("requirement"),
        assignmentId: assignment.id,
        title,
        order: index,
      });
    });
    gradingCriteria.forEach((title, index) => {
      normalized.gradingCriteria.push({
        id: uid("criterion"),
        assignmentId: assignment.id,
        title,
        order: index,
      });
    });
    resources.forEach((resource, index) => {
      normalized.resources.push({ ...resource, assignmentId: assignment.id, order: index });
    });
  });

  return normalized;
}

const initialSnapshot = normalizeAssignmentData(initialCourses, initialAssignments, {
  ...initialSettings,
  ...loadPreferences(),
});
let state = clone(initialSnapshot);

function emit(action = "change") {
  listeners.forEach((listener) => listener(getState(), action));
}

function assignmentRecord(id) {
  return state.assignments.find((assignment) => assignment.id === id);
}

function ordered(items, assignmentId) {
  return items
    .filter((item) => item.assignmentId === assignmentId)
    .sort((a, b) => a.order - b.order);
}

function assignmentItems(assignmentId) {
  return {
    subtasks: ordered(state.tasks, assignmentId),
    deliverables: ordered(state.deliverables, assignmentId),
    teacherRequirements: ordered(state.requirements, assignmentId).map((item) => item.title),
    gradingCriteria: ordered(state.gradingCriteria, assignmentId).map((item) => item.title),
    resources: ordered(state.resources, assignmentId),
  };
}

function progressFor(assignmentId) {
  const items = [
    ...state.tasks.filter((task) => task.assignmentId === assignmentId),
    ...state.deliverables.filter((item) => item.assignmentId === assignmentId),
  ];
  if (!items.length) return null;
  return Math.round((items.filter((item) => item.done).length / items.length) * 100);
}

function statusFor(record) {
  if (record.completedAt) return "已完成";
  const tasks = state.tasks.filter((task) => task.assignmentId === record.id);
  const deliveries = state.deliverables.filter((item) => item.assignmentId === record.id);
  const hasProgress = [...tasks, ...deliveries].some((item) => item.done);
  const hasSchedule = tasks.some((task) => task.scheduledDate);
  if (record.manualInProgress || record.nextStepId || hasProgress || hasSchedule) return "進行中";
  return "未開始";
}

function composedAssignment(record) {
  if (!record) return null;
  const actualProgress = progressFor(record.id);
  const status = statusFor(record);
  const progress = status === "已完成" ? 100 : actualProgress;
  return {
    ...record,
    status,
    progress,
    actualProgress,
    ...assignmentItems(record.id),
  };
}

function syncCompletionStatus(assignmentId) {
  return Boolean(assignmentRecord(assignmentId));
}

function replaceOwnedItems(collectionName, assignmentId, items, prefix) {
  const existing = new Map(
    state[collectionName]
      .filter((item) => item.assignmentId === assignmentId)
      .map((item) => [item.id, item]),
  );
  state[collectionName] = state[collectionName].filter((item) => item.assignmentId !== assignmentId);
  items
    .filter((item) => String(item.title ?? item).trim())
    .forEach((item, order) => {
      const value = typeof item === "string" ? { title: item } : item;
      const previous = existing.get(value.id);
      state[collectionName].push({
        ...previous,
        ...value,
        id: previous?.id ?? value.id ?? uid(prefix),
        assignmentId,
        title: String(value.title).trim(),
        order,
        ...(collectionName === "tasks"
          ? {
              done: value.done ?? previous?.done ?? false,
              scheduledDate: value.scheduledDate ?? previous?.scheduledDate ?? null,
            }
          : collectionName === "deliverables"
            ? { done: value.done ?? previous?.done ?? false }
            : {}),
      });
    });
}

function assignmentPayload(values, existing = {}) {
  return {
    title: String(values.title ?? existing.title ?? "").trim(),
    courseId: values.courseId ?? existing.courseId ?? "",
    dueAt:
      values.dueAt ??
      (values.dueDate
        ? combineDateTime(values.dueDate, values.dueTime)
        : existing.dueAt ?? combineDateTime(localDateKey(), "23:59")),
    priority: values.priority ?? existing.priority ?? "中",
    description: String(values.description ?? existing.description ?? "").trim(),
    notes: String(values.notes ?? existing.notes ?? "").trim(),
    archived: values.archived ?? existing.archived ?? false,
    originalAnnouncement: String(
      values.originalAnnouncement ?? existing.originalAnnouncement ?? "",
    ),
    parserVersion: values.parserVersion ?? existing.parserVersion ?? "",
    parsedAt: values.parsedAt ?? existing.parsedAt ?? "",
    sourceSegments: clone(values.sourceSegments ?? existing.sourceSegments ?? []),
    parserWarnings: clone(values.parserWarnings ?? existing.parserWarnings ?? []),
    completedAt: values.completedAt ?? existing.completedAt ?? null,
    manualInProgress: values.manualInProgress ?? existing.manualInProgress ?? false,
  };
}

function applyRequestedStatus(assignment, status) {
  if (!status) return;
  if (status === "已完成") {
    assignment.completedAt ||= currentLocalDateTime();
    assignment.manualInProgress = false;
  } else if (status === "進行中") {
    assignment.completedAt = null;
    assignment.manualInProgress = true;
  } else if (status === "未開始") {
    assignment.completedAt = null;
    assignment.manualInProgress = false;
  }
}

function currentLocalDateTime(reference = new Date()) {
  const hour = String(reference.getHours()).padStart(2, "0");
  const minute = String(reference.getMinutes()).padStart(2, "0");
  return combineDateTime(localDateKey(reference), `${hour}:${minute}`);
}

export function getState() {
  return {
    ...state,
    assignments: state.assignments.map(composedAssignment),
  };
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCourse(courseId) {
  return state.courses.find((course) => course.id === courseId) ?? null;
}

export function getAssignment(assignmentId) {
  return composedAssignment(assignmentRecord(assignmentId));
}

export function selectAssignments({ includeArchived = false } = {}) {
  return state.assignments
    .filter((assignment) => includeArchived || !assignment.archived)
    .map(composedAssignment);
}

export function selectTasksForDate(dateKey) {
  return state.tasks
    .filter((task) =>
      task.scheduledDate === dateKey
      && statusFor(assignmentRecord(task.assignmentId)) !== "已完成",
    )
    .map((task) => {
      const assignment = composedAssignment(assignmentRecord(task.assignmentId));
      return {
        ...task,
        assignmentTitle: assignment?.title ?? "",
        courseId: assignment?.courseId ?? "",
      };
    });
}

export function selectCourseStats(courseId) {
  const assignments = selectAssignments().filter((assignment) => assignment.courseId === courseId);
  const active = assignments.filter((assignment) => assignment.status !== "已完成");
  const nearest = [...active].sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0] ?? null;
  return { assignments, active, completed: assignments.filter((item) => item.status === "已完成"), nearest };
}

export function createAssignment(values) {
  const payload = assignmentPayload(values);
  if (!payload.title || !payload.courseId || !payload.dueAt?.split("T")[0]) return null;

  const signature = JSON.stringify([payload.title, payload.courseId, payload.dueAt]);
  const now = Date.now();
  if (signature === lastCreate.signature && now - lastCreate.at < 900) return lastCreate.id;

  const id = uid("assignment");
  const assignment = {
    id,
    ...payload,
    createdAt: combineDateTime(localDateKey(), "12:00"),
    nextStepId: "",
  };
  applyRequestedStatus(assignment, values.status);
  state.assignments.unshift(assignment);
  replaceOwnedItems("tasks", id, values.subtasks ?? [], "task");
  replaceOwnedItems("deliverables", id, values.deliverables ?? [], "delivery");
  replaceOwnedItems("requirements", id, values.teacherRequirements ?? [], "requirement");
  replaceOwnedItems("gradingCriteria", id, values.gradingCriteria ?? [], "criterion");
  replaceOwnedItems("resources", id, values.resources ?? [], "resource");
  assignment.nextStepId = state.tasks.some(
    (task) => task.assignmentId === id && task.id === values.nextTaskId,
  )
    ? values.nextTaskId
    : "";
  lastCreate = { signature, at: now, id };
  emit("createAssignment");
  return id;
}

export function updateAssignment(assignmentId, values) {
  const assignment = assignmentRecord(assignmentId);
  if (!assignment) return false;
  Object.assign(assignment, assignmentPayload(values, assignment));
  applyRequestedStatus(assignment, values.status);

  if (values.subtasks) replaceOwnedItems("tasks", assignmentId, values.subtasks, "task");
  if (values.deliverables) replaceOwnedItems("deliverables", assignmentId, values.deliverables, "delivery");
  if (values.teacherRequirements) {
    replaceOwnedItems("requirements", assignmentId, values.teacherRequirements, "requirement");
  }
  if (values.gradingCriteria) {
    replaceOwnedItems("gradingCriteria", assignmentId, values.gradingCriteria, "criterion");
  }
  if (values.resources) replaceOwnedItems("resources", assignmentId, values.resources, "resource");

  const tasks = ordered(state.tasks, assignmentId);
  if (assignment.nextStepId && !tasks.some((task) => task.id === assignment.nextStepId)) {
    assignment.nextStepId = tasks.find((task) => !task.done)?.id ?? tasks[0]?.id ?? "";
  }
  if (!values.status) syncCompletionStatus(assignmentId);
  emit("updateAssignment");
  return true;
}

export function deleteAssignment(assignmentId) {
  if (!assignmentRecord(assignmentId)) return false;
  state.assignments = state.assignments.filter((item) => item.id !== assignmentId);
  ["tasks", "deliverables", "requirements", "gradingCriteria", "resources"].forEach((name) => {
    state[name] = state[name].filter((item) => item.assignmentId !== assignmentId);
  });
  emit("deleteAssignment");
  return true;
}

export function archiveAssignment(assignmentId, archived = true) {
  const assignment = assignmentRecord(assignmentId);
  if (!assignment) return false;
  assignment.archived = archived;
  emit("archiveAssignment");
  return true;
}

export function completeAssignment(assignmentId) {
  const assignment = assignmentRecord(assignmentId);
  if (!assignment || assignment.completedAt) return Boolean(assignment);
  assignment.completedAt = currentLocalDateTime();
  assignment.manualInProgress = false;
  emit("completeAssignment");
  return true;
}

export function reopenAssignment(assignmentId) {
  const assignment = assignmentRecord(assignmentId);
  if (!assignment) return false;
  assignment.completedAt = null;
  assignment.manualInProgress = false;
  emit("reopenAssignment");
  return true;
}

export function completeTask(assignmentId, taskId) {
  return setTaskCompletion(assignmentId, taskId, true);
}

export function undoTask(assignmentId, taskId) {
  return setTaskCompletion(assignmentId, taskId, false);
}

function setTaskCompletion(assignmentId, taskId, done) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task || task.done === done) return Boolean(task);
  task.done = done;
  syncCompletionStatus(assignmentId);
  emit(done ? "completeTask" : "undoTask");
  return true;
}

export function toggleSubtask(assignmentId, taskId, forceValue) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task) return null;
  setTaskCompletion(assignmentId, taskId, forceValue ?? !task.done);
  return clone(task);
}

export function toggleDelivery(assignmentId, deliveryId, forceValue) {
  const item = state.deliverables.find(
    (delivery) => delivery.id === deliveryId && delivery.assignmentId === assignmentId,
  );
  if (!item) return false;
  item.done = forceValue ?? !item.done;
  syncCompletionStatus(assignmentId);
  emit(item.done ? "completeDeliverable" : "undoDeliverable");
  return true;
}

export function updateSubtask(assignmentId, taskId, updates) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task) return false;
  Object.assign(task, updates, { title: String(updates.title ?? task.title).trim() });
  emit("updateTask");
  return true;
}

export function removeSubtask(assignmentId, taskId) {
  const assignment = assignmentRecord(assignmentId);
  if (!assignment) return false;
  const before = state.tasks.length;
  state.tasks = state.tasks.filter((task) => !(task.id === taskId && task.assignmentId === assignmentId));
  if (state.tasks.length === before) return false;
  if (assignment.nextStepId === taskId) {
    assignment.nextStepId = ordered(state.tasks, assignmentId).find((task) => !task.done)?.id ?? "";
  }
  syncCompletionStatus(assignmentId);
  emit("deleteTask");
  return true;
}

export function removeDeliverable(assignmentId, deliveryId) {
  const before = state.deliverables.length;
  state.deliverables = state.deliverables.filter(
    (item) => !(item.id === deliveryId && item.assignmentId === assignmentId),
  );
  if (state.deliverables.length === before) return false;
  syncCompletionStatus(assignmentId);
  emit("deleteDeliverable");
  return true;
}

export function scheduleTask(assignmentId, taskId, dateKey) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  task.scheduledDate = dateKey;
  emit("scheduleTask");
  return true;
}

export function unscheduleTask(assignmentId, taskId) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task) return false;
  task.scheduledDate = null;
  emit("unscheduleTask");
  return true;
}

export function setNextTask(assignmentId, taskId) {
  const assignment = assignmentRecord(assignmentId);
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!assignment || !task) return false;
  assignment.nextStepId = taskId;
  emit("setNextTask");
  return true;
}

export const setNextStep = setNextTask;
export const addToToday = (assignmentId, taskId) => scheduleTask(assignmentId, taskId, todayKey());
export const removeFromToday = unscheduleTask;

export function createCourse(values) {
  const name = String(values.name ?? "").trim();
  if (!name) return null;
  const course = {
    id: uid("course"),
    name,
    teacher: String(values.teacher ?? "").trim() || "尚未設定老師",
    color: values.color ?? "blue",
  };
  state.courses.push(course);
  emit("createCourse");
  return course.id;
}

export function updateCourse(courseId, values) {
  const course = getCourse(courseId);
  if (!course) return false;
  Object.assign(course, {
    name: String(values.name ?? course.name).trim(),
    teacher: String(values.teacher ?? course.teacher).trim(),
    color: values.color ?? course.color,
  });
  emit("updateCourse");
  return true;
}

export function deleteCourse(courseId) {
  const count = state.assignments.filter((assignment) => assignment.courseId === courseId).length;
  if (count) return { ok: false, reason: `這門課仍有 ${count} 份作業，請先移動或刪除作業。` };
  state.courses = state.courses.filter((course) => course.id !== courseId);
  emit("deleteCourse");
  return { ok: true };
}

export const saveCourse = createCourse;

export function updatePreferences(updates) {
  state.preferences = { ...state.preferences, ...updates };
  Object.assign(state.preferences, savePreferences(state.preferences));
  emit("updatePreferences");
  return clone(state.preferences);
}

export function toggleCoursePin(courseId) {
  if (!getCourse(courseId)) return false;
  const pinned = new Set(state.preferences.pinnedCourseIds ?? []);
  if (pinned.has(courseId)) pinned.delete(courseId);
  else pinned.add(courseId);
  updatePreferences({ pinnedCourseIds: [...pinned] });
  return pinned.has(courseId);
}

function courseMetrics(courseId) {
  const assignments = selectAssignments()
    .filter((assignment) => assignment.courseId === courseId && assignment.status !== "已完成");
  const distances = assignments.map((assignment) => getDayDistance(assignment.dueAt));
  const progressValues = assignments
    .map((assignment) => assignment.progress)
    .filter(Number.isFinite);
  return {
    assignments,
    overdue: distances.filter((distance) => distance < 0).length,
    dueToday: distances.filter((distance) => distance === 0).length,
    dueTomorrow: distances.filter((distance) => distance === 1).length,
    dueSoon: distances.filter((distance) => distance >= 2 && distance <= 3).length,
    highPriority: assignments.filter((assignment) => assignment.priority === "高").length,
    nearestDistance: distances.length ? Math.min(...distances) : Number.POSITIVE_INFINITY,
    averageRemaining: progressValues.length
      ? 100 - Math.round(progressValues.reduce((sum, value) => sum + value, 0) / progressValues.length)
      : 100,
  };
}

function compareCourseMetrics(a, b, sort) {
  if (sort === "最近到期") {
    return a.metrics.nearestDistance - b.metrics.nearestDistance;
  }
  if (sort === "未完成最多") {
    return b.metrics.assignments.length - a.metrics.assignments.length;
  }
  if (sort === "高優先度最多") {
    return b.metrics.highPriority - a.metrics.highPriority;
  }
  if (sort === "進度最落後") {
    return b.metrics.averageRemaining - a.metrics.averageRemaining;
  }
  if (sort === "課程名稱") return a.course.name.localeCompare(b.course.name, "zh-Hant");
  return (
    b.metrics.overdue - a.metrics.overdue
    || b.metrics.dueToday - a.metrics.dueToday
    || b.metrics.dueTomorrow - a.metrics.dueTomorrow
    || b.metrics.dueSoon - a.metrics.dueSoon
    || b.metrics.highPriority - a.metrics.highPriority
    || b.metrics.assignments.length - a.metrics.assignments.length
    || b.metrics.averageRemaining - a.metrics.averageRemaining
  );
}

export function selectSortedCourses(sort = state.preferences.courseSort ?? "最需要處理") {
  const pinned = new Set(state.preferences.pinnedCourseIds ?? []);
  return state.courses
    .map((course) => ({ course, metrics: courseMetrics(course.id) }))
    .sort((a, b) => {
      const pinDifference = Number(pinned.has(b.course.id)) - Number(pinned.has(a.course.id));
      if (pinDifference) return pinDifference;
      const emptyDifference =
        Number(a.metrics.assignments.length === 0) - Number(b.metrics.assignments.length === 0);
      if (emptyDifference) return emptyDifference;
      return compareCourseMetrics(a, b, sort)
        || a.course.name.localeCompare(b.course.name, "zh-Hant");
    })
    .map(({ course, metrics }) => ({ ...course, metrics, pinned: pinned.has(course.id) }));
}

export function selectCompletedAssignments() {
  return selectAssignments()
    .filter((assignment) => assignment.status === "已完成")
    .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));
}

export function updateSetting(key, value) {
  if (!(key in state.preferences)) return;
  updatePreferences({ [key]: value });
}

export function updateUi(section, updates) {
  state.ui[section] = { ...(state.ui[section] ?? {}), ...updates };
  emit("updateUi");
}

export function clearAllData() {
  state.courses = [];
  state.assignments = [];
  state.tasks = [];
  state.deliverables = [];
  state.requirements = [];
  state.gradingCriteria = [];
  state.resources = [];
  emit("clearAllData");
}

export function restoreDemoData() {
  const preferences = clone(state.preferences);
  state = clone(initialSnapshot);
  state.preferences = preferences;
  emit("restoreDemoData");
}

export function exportSnapshot() {
  return clone(state);
}

export function importSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.courses) || !Array.isArray(snapshot.assignments)) {
    throw new Error("備份格式不正確");
  }
  if (Array.isArray(snapshot.tasks)) {
    state = {
      ...clone(initialSnapshot),
      ...clone(snapshot),
      preferences: { ...clone(initialSettings), ...(snapshot.preferences ?? snapshot.settings ?? {}) },
      ui: clone(initialSnapshot.ui),
    };
  } else {
    state = normalizeAssignmentData(
      snapshot.courses,
      snapshot.assignments,
      snapshot.preferences ?? snapshot.settings ?? initialSettings,
    );
  }
  emit("importSnapshot");
}

export function rescheduleAssignment(assignmentId, dueAt) {
  return updateAssignment(assignmentId, { dueAt });
}

// 第一階段舊表單的相容入口；新程式應使用 createAssignment / updateAssignment。
export function saveAssignment(values, assignmentId = null) {
  const normalized = {
    ...values,
    subtasks: values.subtasks ?? [],
    deliverables: values.deliverables ?? [],
    teacherRequirements: values.teacherRequirements ?? [],
    gradingCriteria: values.gradingCriteria ?? [],
    resources: values.resources ?? (values.resourceUrl
      ? [{ title: "作業資源", url: values.resourceUrl }]
      : []),
  };
  if (assignmentId) {
    updateAssignment(assignmentId, normalized);
    return assignmentId;
  }
  return createAssignment(normalized);
}
