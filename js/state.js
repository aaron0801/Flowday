import { initialAssignments, initialCourses, initialSettings } from "./mock-data.js";
import { combineDateTime } from "./utils/date.js";
import { uid } from "./utils/dom.js";

const clone = (value) => structuredClone(value);

const initialSnapshot = {
  courses: clone(initialCourses),
  assignments: clone(initialAssignments),
  settings: clone(initialSettings),
};

let state = clone(initialSnapshot);
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener(getState()));
}

function findAssignment(id) {
  return state.assignments.find((assignment) => assignment.id === id);
}

function adjustProgress(assignment, wasDone, isDone) {
  const count = Math.max(assignment.subtasks.length + assignment.deliverables.length, 1);
  const delta = Math.max(Math.round(100 / count), 4);
  assignment.progress = Math.max(0, Math.min(100, assignment.progress + (isDone && !wasDone ? delta : !isDone && wasDone ? -delta : 0)));
  if (assignment.progress === 100) assignment.status = "已完成";
  if (assignment.progress < 100 && assignment.status === "已完成") assignment.status = "進行中";
}

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCourse(courseId) {
  return state.courses.find((course) => course.id === courseId);
}

export function getAssignment(assignmentId) {
  return findAssignment(assignmentId);
}

export function toggleSubtask(assignmentId, taskId, forceValue) {
  const assignment = findAssignment(assignmentId);
  const task = assignment?.subtasks.find((item) => item.id === taskId);
  if (!assignment || !task) return null;
  const wasDone = task.done;
  task.done = forceValue ?? !task.done;
  adjustProgress(assignment, wasDone, task.done);
  emit();
  return clone(task);
}

export function toggleDelivery(assignmentId, deliveryId) {
  const assignment = findAssignment(assignmentId);
  const delivery = assignment?.deliverables.find((item) => item.id === deliveryId);
  if (!assignment || !delivery) return;
  const wasDone = delivery.done;
  delivery.done = !delivery.done;
  adjustProgress(assignment, wasDone, delivery.done);
  emit();
}

export function updateSubtask(assignmentId, taskId, updates) {
  const assignment = findAssignment(assignmentId);
  const task = assignment?.subtasks.find((item) => item.id === taskId);
  if (!task) return;
  Object.assign(task, updates);
  emit();
}

export function removeSubtask(assignmentId, taskId) {
  const assignment = findAssignment(assignmentId);
  if (!assignment) return;
  assignment.subtasks = assignment.subtasks.filter((task) => task.id !== taskId);
  if (assignment.nextStepId === taskId) {
    assignment.nextStepId = assignment.subtasks.find((task) => !task.done)?.id ?? assignment.subtasks[0]?.id ?? "";
  }
  emit();
}

export function setNextStep(assignmentId, taskId) {
  const assignment = findAssignment(assignmentId);
  if (!assignment || !assignment.subtasks.some((task) => task.id === taskId)) return;
  assignment.nextStepId = taskId;
  emit();
}

export function addToToday(assignmentId, taskId) {
  const assignment = findAssignment(assignmentId);
  const task = assignment?.subtasks.find((item) => item.id === taskId);
  if (!task) return false;
  task.today = true;
  emit();
  return true;
}

export function removeFromToday(assignmentId, taskId) {
  const assignment = findAssignment(assignmentId);
  const task = assignment?.subtasks.find((item) => item.id === taskId);
  if (!task) return;
  task.today = false;
  emit();
}

export function saveAssignment(values, assignmentId = null) {
  const assignment = assignmentId ? findAssignment(assignmentId) : null;
  const taskTitles = values.subtasks.filter(Boolean);
  const deliveryTitles = values.deliverables.filter(Boolean);

  if (assignment) {
    assignment.title = values.title;
    assignment.courseId = values.courseId;
    assignment.dueAt = combineDateTime(values.dueDate, values.dueTime);
    assignment.priority = values.priority;
    assignment.status = values.status;
    assignment.description = values.description;
    assignment.notes = values.notes;
    assignment.teacherRequirements = values.teacherRequirements;
    assignment.gradingCriteria = values.gradingCriteria;
    assignment.subtasks = mergeNamedItems(assignment.subtasks, taskTitles, "task");
    assignment.deliverables = mergeNamedItems(assignment.deliverables, deliveryTitles, "delivery");
    assignment.resources = values.resourceUrl
      ? [{ id: assignment.resources[0]?.id ?? uid("resource"), title: "作業資源", url: values.resourceUrl }]
      : assignment.resources;
    if (!assignment.subtasks.some((task) => task.id === assignment.nextStepId)) {
      assignment.nextStepId = assignment.subtasks.find((task) => !task.done)?.id ?? "";
    }
    emit();
    return assignment.id;
  }

  const subtasks = taskTitles.map((title) => ({ id: uid("task"), title, done: false, today: false }));
  const newAssignment = {
    id: uid("assignment"),
    courseId: values.courseId,
    title: values.title,
    dueAt: combineDateTime(values.dueDate, values.dueTime),
    priority: values.priority,
    status: values.status,
    progress: 0,
    createdAt: new Date().toISOString().slice(0, 16),
    description: values.description,
    nextStepId: subtasks[0]?.id ?? "",
    subtasks,
    deliverables: deliveryTitles.map((title) => ({ id: uid("delivery"), title, done: false })),
    teacherRequirements: values.teacherRequirements,
    gradingCriteria: values.gradingCriteria,
    resources: values.resourceUrl ? [{ id: uid("resource"), title: "作業資源", url: values.resourceUrl }] : [],
    notes: values.notes,
  };
  state.assignments.unshift(newAssignment);
  emit();
  return newAssignment.id;
}

function mergeNamedItems(existingItems, titles, prefix) {
  return titles.map((title, index) => ({
    id: existingItems[index]?.id ?? uid(prefix),
    title,
    done: existingItems[index]?.done ?? false,
    ...(prefix === "task" ? { today: existingItems[index]?.today ?? false } : {}),
  }));
}

export function saveCourse(values) {
  const course = {
    id: uid("course"),
    name: values.name,
    teacher: values.teacher,
    color: values.color,
  };
  state.courses.push(course);
  emit();
  return course.id;
}

export function rescheduleAssignment(assignmentId, dueAt) {
  const assignment = findAssignment(assignmentId);
  if (!assignment) return;
  assignment.dueAt = dueAt;
  emit();
}

export function updateSetting(key, value) {
  if (!(key in state.settings)) return;
  state.settings[key] = value;
  emit();
}

export function clearAllData() {
  state.courses = [];
  state.assignments = [];
  emit();
}

export function restoreDemoData() {
  state = clone(initialSnapshot);
  emit();
}

export function exportSnapshot() {
  return clone(state);
}

export function importSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.courses) || !Array.isArray(snapshot.assignments)) {
    throw new Error("備份格式不正確");
  }

  state = {
    courses: clone(snapshot.courses),
    assignments: clone(snapshot.assignments),
    settings: { ...clone(initialSettings), ...(snapshot.settings ?? {}) },
  };
  emit();
}
