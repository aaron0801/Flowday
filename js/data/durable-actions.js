import { flowdayRuntime } from "../platform/runtime.js";
import {
  completeAssignment as updateCompletedInMemory,
  createAssignment as createAssignmentInMemory,
  createCourse as createCourseInMemory,
  deleteAssignment as deleteAssignmentInMemory,
  deleteCourse as deleteCourseInMemory,
  getAssignment,
  getCourse,
  getState,
  removeDeliverable as removeDeliverableInMemory,
  removeSubtask as removeSubtaskInMemory,
  reopenAssignment as reopenAssignmentInMemory,
  scheduleTask as scheduleTaskInMemory,
  setAssignmentSort as setAssignmentSortInMemory,
  setNextTask as setNextTaskInMemory,
  setAssignmentViewMode as setAssignmentViewModeInMemory,
  setCourseViewMode as setCourseViewModeInMemory,
  toggleDelivery as toggleDeliveryInMemory,
  toggleSubtask as toggleSubtaskInMemory,
  unscheduleTask as unscheduleTaskInMemory,
  updateAssignment as updateAssignmentInMemory,
  updateCourse as updateCourseInMemory,
  updatePreferences as updatePreferencesInMemory,
  updateSubtask as updateSubtaskInMemory,
} from "../state.js";
import { combineDateTime, localDateKey } from "../utils/date.js";
import {
  assignmentBlockToCloud,
  assignmentToCloud,
  courseToCloud,
} from "./mappers.js";

function runtimeRepository() {
  const runtime = flowdayRuntime();
  if (!runtime?.repository) throw new Error("Flowday 本機資料層尚未完成啟動");
  return runtime.repository;
}

function currentLocalDateTime(reference = new Date()) {
  const hour = String(reference.getHours()).padStart(2, "0");
  const minute = String(reference.getMinutes()).padStart(2, "0");
  return combineDateTime(localDateKey(reference), `${hour}:${minute}`);
}

function withStableIds(items = []) {
  return items
    .filter((item) => String(item?.title ?? item ?? "").trim())
    .map((item, index) => {
      const value = typeof item === "string" ? { title: item } : item;
      return {
        ...value,
        id: value.id || crypto.randomUUID(),
        title: String(value.title).trim(),
        order: index,
      };
    });
}

function normalizedAssignmentValues(values, existing = {}) {
  const dueAt = values.dueAt !== undefined
    ? values.dueAt
    : values.dueDate
      ? combineDateTime(values.dueDate, values.dueTime || "")
      : existing.dueAt ?? "";
  return {
    ...existing,
    ...values,
    id: values.id || existing.id || crypto.randomUUID(),
    title: String(values.title ?? existing.title ?? "").trim(),
    courseId: values.courseId ?? existing.courseId ?? "",
    dueAt,
    priority: values.priority ?? existing.priority ?? "中",
    status: values.status ?? existing.status ?? "未開始",
    completedAt: values.completedAt ?? existing.completedAt ?? null,
    nextStepId: values.nextTaskId ?? existing.nextStepId ?? "",
    originalAnnouncement: values.originalAnnouncement ?? existing.originalAnnouncement ?? "",
    parserVersion: values.parserVersion ?? existing.parserVersion ?? "",
    parserWarnings: values.parserWarnings ?? existing.parserWarnings ?? [],
    sourceSegments: values.sourceSegments ?? existing.sourceSegments ?? [],
    createdAt: existing.createdAt || values.createdAt || currentLocalDateTime(),
  };
}

function blockCollections(values, existing = {}) {
  return [
    ["task", "subtasks", withStableIds(values.subtasks ?? existing.subtasks ?? [])],
    ["deliverable", "deliverables", withStableIds(values.deliverables ?? existing.deliverables ?? [])],
    ["requirement", "teacherRequirements", withStableIds(values.teacherRequirements ?? existing.teacherRequirements ?? [])],
    ["grading-criterion", "gradingCriteria", withStableIds(values.gradingCriteria ?? existing.gradingCriteria ?? [])],
  ];
}

function blockMutation(repository, assignmentId, blockType, block, operation = "upsert") {
  const existing = repository.get("assignment_blocks", block.id, { includeDeleted: true }) ?? {};
  return {
    entityType: "assignment_blocks",
    operation,
    baseRevision: existing.revision ?? 0,
    entity: assignmentBlockToCloud(block, {
      accountId: repository.accountId,
      assignmentId,
      blockType,
      existing,
    }),
  };
}

function assignmentMutation(repository, assignment, operation = "upsert") {
  const existing = repository.get("assignments", assignment.id, { includeDeleted: true }) ?? {};
  return {
    entityType: "assignments",
    operation,
    baseRevision: existing.revision ?? 0,
    entity: assignmentToCloud(assignment, repository.accountId, existing),
  };
}

async function persistAssignment(values, existing = null) {
  const repository = runtimeRepository();
  const assignment = normalizedAssignmentValues(values, existing ?? {});
  const collections = blockCollections(values, existing ?? {});
  const nextBlockIds = new Set(collections.flatMap(([, , items]) => items.map((item) => item.id)));
  const previousBlocks = repository.list("assignment_blocks", { includeDeleted: false })
    .filter((block) => block.assignment_id === assignment.id);
  const mutations = [
    assignmentMutation(repository, assignment),
    ...collections.flatMap(([blockType, , items]) =>
      items.map((item) => blockMutation(repository, assignment.id, blockType, item))),
    ...previousBlocks
      .filter((block) => !nextBlockIds.has(block.id))
      .map((block) => ({
        entityType: "assignment_blocks",
        operation: "delete",
        baseRevision: block.revision,
        entity: block,
      })),
  ];
  await repository.mutateBatch(mutations);
  return {
    assignment,
    values: {
      ...values,
      id: assignment.id,
      createdAt: assignment.createdAt,
      subtasks: collections.find(([type]) => type === "task")[2],
      deliverables: collections.find(([type]) => type === "deliverable")[2],
      teacherRequirements: collections.find(([type]) => type === "requirement")[2],
      gradingCriteria: collections.find(([type]) => type === "grading-criterion")[2],
    },
  };
}

export async function createAssignment(values) {
  const prepared = await persistAssignment(values);
  return createAssignmentInMemory(prepared.values);
}

export async function createAssignments(valuesList = []) {
  const repository = runtimeRepository();
  const prepared = valuesList.map((values) => {
    const assignment = normalizedAssignmentValues(values);
    const collections = blockCollections(values);
    return {
      assignment,
      mutations: [
        assignmentMutation(repository, assignment),
        ...collections.flatMap(([blockType, , items]) =>
          items.map((item) => blockMutation(repository, assignment.id, blockType, item))),
      ],
      values: {
        ...values,
        id: assignment.id,
        createdAt: assignment.createdAt,
        subtasks: collections.find(([type]) => type === "task")[2],
        deliverables: collections.find(([type]) => type === "deliverable")[2],
        teacherRequirements: collections.find(([type]) => type === "requirement")[2],
        gradingCriteria: collections.find(([type]) => type === "grading-criterion")[2],
      },
    };
  });
  await repository.mutateBatch(prepared.flatMap((item) => item.mutations));
  return prepared.map((item) => createAssignmentInMemory(item.values));
}

export async function updateAssignment(assignmentId, values) {
  const current = getAssignment(assignmentId);
  if (!current) return false;
  const prepared = await persistAssignment({ ...values, id: assignmentId }, current);
  return updateAssignmentInMemory(assignmentId, prepared.values);
}

export async function deleteAssignment(assignmentId) {
  const repository = runtimeRepository();
  const current = getAssignment(assignmentId);
  if (!current) return false;
  const blocks = repository.list("assignment_blocks")
    .filter((block) => block.assignment_id === assignmentId);
  await repository.mutateBatch([
    assignmentMutation(repository, current, "delete"),
    ...blocks.map((block) => ({
      entityType: "assignment_blocks",
      operation: "delete",
      baseRevision: block.revision,
      entity: block,
    })),
  ]);
  return deleteAssignmentInMemory(assignmentId);
}

async function updateAssignmentStatus(assignmentId, status, completedAt) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) return false;
  const repository = runtimeRepository();
  await repository.mutateBatch([
    assignmentMutation(repository, { ...assignment, status, completedAt }),
  ]);
  return true;
}

export async function completeAssignment(assignmentId) {
  const completedAt = currentLocalDateTime();
  if (!await updateAssignmentStatus(assignmentId, "已完成", completedAt)) return false;
  return updateCompletedInMemory(assignmentId);
}

export async function reopenAssignment(assignmentId) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) return false;
  const nextStatus = assignment.actualProgress || assignment.nextStepId ? "進行中" : "未開始";
  if (!await updateAssignmentStatus(assignmentId, nextStatus, null)) return false;
  return reopenAssignmentInMemory(assignmentId);
}

async function persistBlockChange(assignmentId, blockId, blockType, changes, apply) {
  const assignment = getAssignment(assignmentId);
  const collection = blockType === "task" ? assignment?.subtasks : assignment?.deliverables;
  const item = collection?.find((candidate) => candidate.id === blockId);
  if (!item) return false;
  const repository = runtimeRepository();
  await repository.mutateBatch([
    blockMutation(repository, assignmentId, blockType, { ...item, ...changes }),
  ]);
  return apply();
}

export function toggleSubtask(assignmentId, taskId, forceValue) {
  const task = getAssignment(assignmentId)?.subtasks.find((item) => item.id === taskId);
  const done = forceValue ?? !task?.done;
  return persistBlockChange(assignmentId, taskId, "task", { done }, () =>
    toggleSubtaskInMemory(assignmentId, taskId, done));
}

export function toggleDelivery(assignmentId, deliveryId, forceValue) {
  const item = getAssignment(assignmentId)?.deliverables.find((candidate) => candidate.id === deliveryId);
  const done = forceValue ?? !item?.done;
  return persistBlockChange(assignmentId, deliveryId, "deliverable", { done }, () =>
    toggleDeliveryInMemory(assignmentId, deliveryId, done));
}

export function updateSubtask(assignmentId, taskId, updates) {
  return persistBlockChange(assignmentId, taskId, "task", updates, () =>
    updateSubtaskInMemory(assignmentId, taskId, updates));
}

async function deleteBlock(assignmentId, itemId, blockType, apply) {
  const repository = runtimeRepository();
  const existing = repository.get("assignment_blocks", itemId);
  if (!existing) return false;
  await repository.mutateBatch([{
    entityType: "assignment_blocks",
    operation: "delete",
    baseRevision: existing.revision,
    entity: existing,
  }]);
  return apply();
}

export function removeSubtask(assignmentId, taskId) {
  return deleteBlock(assignmentId, taskId, "task", () =>
    removeSubtaskInMemory(assignmentId, taskId));
}

export function removeDeliverable(assignmentId, deliveryId) {
  return deleteBlock(assignmentId, deliveryId, "deliverable", () =>
    removeDeliverableInMemory(assignmentId, deliveryId));
}

export function scheduleTask(assignmentId, taskId, dateKey) {
  return persistBlockChange(assignmentId, taskId, "task", { scheduledDate: dateKey }, () =>
    scheduleTaskInMemory(assignmentId, taskId, dateKey));
}

export function unscheduleTask(assignmentId, taskId) {
  return persistBlockChange(assignmentId, taskId, "task", { scheduledDate: null }, () =>
    unscheduleTaskInMemory(assignmentId, taskId));
}

export async function setNextTask(assignmentId, taskId) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) return false;
  const repository = runtimeRepository();
  await repository.mutateBatch([
    assignmentMutation(repository, { ...assignment, nextStepId: taskId, status: "進行中" }),
  ]);
  return setNextTaskInMemory(assignmentId, taskId);
}

export const addToToday = (assignmentId, taskId) =>
  scheduleTask(assignmentId, taskId, localDateKey());

export async function createCourse(values) {
  const repository = runtimeRepository();
  const id = values.id || crypto.randomUUID();
  await repository.mutate("courses", courseToCloud({ ...values, id }, repository.accountId));
  return createCourseInMemory({ ...values, id });
}

export async function updateCourse(courseId, values) {
  const repository = runtimeRepository();
  const course = getCourse(courseId);
  if (!course) return false;
  const existing = repository.get("courses", courseId, { includeDeleted: true }) ?? {};
  await repository.mutate(
    "courses",
    courseToCloud({ ...course, ...values, id: courseId }, repository.accountId, existing),
    { baseRevision: existing.revision ?? 0 },
  );
  return updateCourseInMemory(courseId, values);
}

export async function deleteCourse(courseId) {
  const repository = runtimeRepository();
  const course = getCourse(courseId);
  if (!course) return { ok: false, reason: "課程不存在" };
  const hasAssignments = getState().assignments.some((assignment) => assignment.courseId === courseId);
  if (hasAssignments) return { ok: false, reason: "課程仍有作業" };
  const existing = repository.get("courses", courseId);
  if (existing) await repository.remove("courses", courseId);
  return deleteCourseInMemory(courseId);
}

export async function updatePreferences(updates) {
  const repository = runtimeRepository();
  const existing = repository.list("user_preferences", { includeDeleted: true })[0];
  const values = { ...getState().preferences, ...updates };
  await repository.mutate("user_preferences", {
    ...existing,
    id: existing?.id || crypto.randomUUID(),
    values,
  }, {
    baseRevision: existing?.revision ?? 0,
  });
  return updatePreferencesInMemory(updates);
}

export async function setAssignmentSort(sortMode) {
  await updatePreferences({ assignmentSort: sortMode });
  return setAssignmentSortInMemory(sortMode);
}

export async function setAssignmentViewMode(viewMode) {
  if (!["detailed", "compact"].includes(viewMode)) return false;
  await updatePreferences({ assignmentViewMode: viewMode });
  return setAssignmentViewModeInMemory(viewMode);
}

export async function setCourseViewMode(viewMode) {
  if (!["detailed", "compact"].includes(viewMode)) return false;
  await updatePreferences({ courseViewMode: viewMode });
  return setCourseViewModeInMemory(viewMode);
}

export async function toggleCoursePin(courseId) {
  if (!getCourse(courseId)) return false;
  const pinned = new Set(getState().preferences.pinnedCourseIds ?? []);
  if (pinned.has(courseId)) pinned.delete(courseId);
  else pinned.add(courseId);
  await updatePreferences({ pinnedCourseIds: [...pinned] });
  return pinned.has(courseId);
}
