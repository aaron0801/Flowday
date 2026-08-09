import { flowdayRuntime } from "../platform/runtime.js";
import {
  getAssignment,
  getCourse,
  getState,
} from "../state.js";
import { combineDateTime, localDateKey } from "../utils/date.js";
import { normalizeAssignmentAttachments } from "../assignments/attachment-domain.js";
import {
  assignmentDetailToCloud,
  assignmentToThing,
  courseToCloud,
  itemAttachmentToCloud,
  itemBlockToCloud,
  itemLinkToCloud,
  normalizeParserContext,
} from "./mappers.js";
import {
  moveTodayPlanTask as persistTodayPlanTaskMove,
  updateTodayPlanTaskSettings as persistTodayPlanTaskSettings,
} from "../planning/today-plan-service.js";

let recentCreate = { signature: "", at: 0, id: "" };

function runtimeRepository() {
  const runtime = flowdayRuntime();
  if (!runtime?.repository) throw new Error("Flowday 本機資料層尚未完成啟動");
  if (runtime.schema3Migration?.ok === false) {
    throw new Error("Flowday 資料升級尚未安全完成，已保留原始資料並暫停寫入");
  }
  return runtime.repository;
}

function currentLocalDateTime(reference = new Date()) {
  const hour = String(reference.getHours()).padStart(2, "0");
  const minute = String(reference.getMinutes()).padStart(2, "0");
  return combineDateTime(localDateKey(reference), `${hour}:${minute}`);
}

function withStableIds(items = [], previousItems = []) {
  const previous = previousItems.map((item) => ({
    ...item,
    title: String(item.title ?? item.content ?? "").trim(),
  }));
  const usedIds = new Set();
  return items
    .filter((item) => String(item?.title ?? item ?? "").trim())
    .map((item, index) => {
      const value = typeof item === "string" ? { title: item } : item;
      const title = String(value.title).trim();
      const sameContent = previous.find(
        (candidate) => !usedIds.has(candidate.id) && candidate.title === title,
      );
      const samePosition = previous[index] && !usedIds.has(previous[index].id)
        ? previous[index]
        : null;
      const fallback = previous.find((candidate) => !usedIds.has(candidate.id));
      const id = value.id || sameContent?.id || samePosition?.id || fallback?.id || crypto.randomUUID();
      usedIds.add(id);
      return {
        ...value,
        id,
        title,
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
    parserContext: normalizeParserContext(
      values.parserContext ?? existing.parserContext ?? {},
    ),
    createdAt: existing.createdAt || values.createdAt || currentLocalDateTime(),
  };
}

function previousBlocksOfType(previousBlocks, blockType) {
  return previousBlocks
    .filter((block) => block.block_type === blockType)
    .sort((left, right) => (left.sort_order ?? 0) - (right.sort_order ?? 0));
}

function stateItemsForPreviousBlocks(previousBlocks, blockType) {
  return previousBlocksOfType(previousBlocks, blockType).map((block) => ({
    id: block.id,
    title: block.content,
    done: block.completed,
    scheduledDate: block.scheduled_date ?? null,
    plannedStartTime: block.planned_start_time
      ? String(block.planned_start_time).slice(0, 5)
      : null,
    estimatedMinutes: block.estimated_minutes ?? null,
    planOrder: block.plan_order ?? null,
    order: block.sort_order,
    confidence: block.confidence,
    sourceText: block.source_text,
    blockType,
  }));
}

function blockCollections(values, existing = {}, previousBlocks = []) {
  const collection = (blockType, key) => [
    blockType,
    key,
    withStableIds(
      values[key] ?? existing[key] ?? [],
      stateItemsForPreviousBlocks(previousBlocks, blockType),
    ),
  ];
  const notes = values.notes !== undefined ? values.notes : existing.notes;
  const normalizedNotes = String(notes ?? "").trim();
  const previousNoteItems = stateItemsForPreviousBlocks(previousBlocks, "note");
  const previousNotes = previousNoteItems.map((item) => item.title).join("\n");
  const noteItems = normalizedNotes === previousNotes
    ? previousNoteItems
    : normalizedNotes
      ? [{ title: normalizedNotes }]
      : [];
  const resources = Array.isArray(values.resources)
    ? values.resources
    : Array.isArray(existing.resources)
      ? existing.resources
      : [];
  const preservedSpecialCollections = ["reminder", "unknown"].map((blockType) => {
    const provided = resources.filter((item) => item?.blockType === blockType);
    const previous = stateItemsForPreviousBlocks(previousBlocks, blockType);
    return [
      blockType,
      "resources",
      withStableIds(provided.length ? provided : previous, previous),
    ];
  });
  return [
    collection("task", "subtasks"),
    collection("deliverable", "deliverables"),
    collection("requirement", "teacherRequirements"),
    collection("grading-criterion", "gradingCriteria"),
    ["note", "notes", withStableIds(noteItems, previousNoteItems)],
    ...preservedSpecialCollections,
  ];
}

function blockMutation(repository, assignmentId, blockType, block, operation = "upsert") {
  const existing = repository.get("item_blocks", block.id, { includeDeleted: true }) ?? {};
  return {
    entityType: "item_blocks",
    operation,
    baseRevision: existing.revision ?? 0,
    entity: itemBlockToCloud(block, {
      accountId: repository.accountId,
      thingId: assignmentId,
      blockType,
      existing,
    }),
  };
}

function assignmentMutation(repository, assignment, operation = "upsert") {
  const existing = repository.get("things", assignment.id, { includeDeleted: true }) ?? {};
  return {
    entityType: "things",
    operation,
    baseRevision: existing.revision ?? 0,
    entity: assignmentToThing(assignment, repository.accountId, existing),
  };
}

function assignmentDetailMutation(repository, assignment, operation = "upsert") {
  const existing = repository.get(
    "assignment_details",
    assignment.id,
    { includeDeleted: true },
  ) ?? {};
  return {
    entityType: "assignment_details",
    operation,
    baseRevision: existing.revision ?? 0,
    entity: assignmentDetailToCloud(assignment, repository.accountId, existing),
  };
}

function linkMutation(repository, assignmentId, link, operation = "upsert") {
  const existing = repository.get("item_links", link.id, { includeDeleted: true }) ?? {};
  return {
    entityType: "item_links",
    operation,
    baseRevision: existing.revision ?? 0,
    entity: itemLinkToCloud(link, {
      accountId: repository.accountId,
      thingId: assignmentId,
      existing,
    }),
  };
}

function linkCollection(values, existing, previousLinks) {
  const source = Array.isArray(values.resources)
    ? values.resources
    : Array.isArray(existing.resources)
      ? existing.resources
      : [];
  return withStableIds(
    source.filter((item) => (
      item?.url
      && item.kind !== "attachment"
      && !["reminder", "unknown"].includes(item.blockType)
    )),
    previousLinks.map((link) => ({
      id: link.id,
      title: link.label || "作業資源",
      url: link.url,
      order: link.sort_order,
    })),
  );
}

function attachmentMutation(repository, assignmentId, attachment, operation = "upsert") {
  const existing = repository.get("item_attachments", attachment.id, { includeDeleted: true }) ?? {};
  return {
    entityType: "item_attachments",
    operation,
    baseRevision: existing.revision ?? 0,
    entity: itemAttachmentToCloud(attachment, {
      accountId: repository.accountId,
      thingId: assignmentId,
      existing,
    }),
  };
}

function attachmentCollection(values, existing, previousAttachments) {
  const source = Array.isArray(values.attachments)
    ? values.attachments
    : Array.isArray(existing.resources)
      ? existing.resources.filter((item) => item?.kind === "attachment")
      : [];
  const normalized = normalizeAssignmentAttachments(source);
  return withStableIds(
    normalized,
    previousAttachments.map((attachment) => ({
      id: attachment.id,
      title: attachment.name,
      name: attachment.name,
      kind: "attachment",
      provider: attachment.provider ?? "",
      mediaType: attachment.media_type ?? "",
      sizeBytes: attachment.size_bytes ?? null,
      storagePath: attachment.storage_path ?? "",
      externalUrl: attachment.external_url ?? "",
      url: attachment.external_url ?? "",
      checksum: attachment.checksum ?? "",
      order: attachment.sort_order,
    })),
  ).map((attachment, index) => ({
    ...attachment,
    name: attachment.name ?? attachment.title,
    kind: "attachment",
    order: index,
  }));
}

async function persistAssignment(values, existing = null) {
  const repository = runtimeRepository();
  const assignment = normalizedAssignmentValues(values, existing ?? {});
  const previousBlocks = repository.list("item_blocks", { includeDeleted: false })
    .filter((block) => block.thing_id === assignment.id);
  const previousLinks = repository.list("item_links", { includeDeleted: false })
    .filter((link) => link.thing_id === assignment.id);
  const previousAttachments = repository.list("item_attachments", { includeDeleted: false })
    .filter((attachment) => attachment.thing_id === assignment.id);
  const collections = blockCollections(values, existing ?? {}, previousBlocks);
  const links = linkCollection(values, existing ?? {}, previousLinks);
  const attachments = attachmentCollection(values, existing ?? {}, previousAttachments);
  const nextBlockIds = new Set(collections.flatMap(([, , items]) => items.map((item) => item.id)));
  const nextLinkIds = new Set(links.map((link) => link.id));
  const nextAttachmentIds = new Set(attachments.map((attachment) => attachment.id));
  const mutations = [
    assignmentMutation(repository, assignment),
    assignmentDetailMutation(repository, assignment),
    ...collections.flatMap(([blockType, , items]) =>
      items.map((item) => blockMutation(repository, assignment.id, blockType, item))),
    ...previousBlocks
      .filter((block) => !nextBlockIds.has(block.id))
      .map((block) => ({
        entityType: "item_blocks",
        operation: "delete",
        baseRevision: block.revision,
        entity: block,
      })),
    ...links.map((link) => linkMutation(repository, assignment.id, link)),
    ...previousLinks
      .filter((link) => !nextLinkIds.has(link.id))
      .map((link) => ({
        entityType: "item_links",
        operation: "delete",
        baseRevision: link.revision,
        entity: link,
      })),
    ...attachments.map((attachment) => attachmentMutation(repository, assignment.id, attachment)),
    ...previousAttachments
      .filter((attachment) => !nextAttachmentIds.has(attachment.id))
      .map((attachment) => ({
        entityType: "item_attachments",
        operation: "delete",
        baseRevision: attachment.revision,
        entity: attachment,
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
      resources: collections
        .filter(([type]) => type === "reminder" || type === "unknown")
        .flatMap(([, , items]) => items)
        .concat(links, attachments),
    },
  };
}

export async function createAssignment(values) {
  const signature = JSON.stringify([
    String(values.title ?? "").trim(),
    values.courseId ?? "",
    values.dueAt ?? values.dueDate ?? "",
    values.dueTime ?? "",
  ]);
  const now = Date.now();
  if (signature === recentCreate.signature && now - recentCreate.at < 900) {
    return recentCreate.id;
  }
  const prepared = await persistAssignment(values);
  recentCreate = { signature, at: now, id: prepared.assignment.id };
  return prepared.assignment.id;
}

export async function createAssignments(valuesList = []) {
  const repository = runtimeRepository();
  const prepared = valuesList.map((values) => {
    const assignment = normalizedAssignmentValues(values);
    const collections = blockCollections(values);
    const links = linkCollection(values, {}, []);
    const attachments = attachmentCollection(values, {}, []);
    return {
      assignment,
      mutations: [
        assignmentMutation(repository, assignment),
        assignmentDetailMutation(repository, assignment),
        ...collections.flatMap(([blockType, , items]) =>
          items.map((item) => blockMutation(repository, assignment.id, blockType, item))),
        ...links.map((link) => linkMutation(repository, assignment.id, link)),
        ...attachments.map((attachment) => attachmentMutation(repository, assignment.id, attachment)),
      ],
      values: {
        ...values,
        id: assignment.id,
        createdAt: assignment.createdAt,
        subtasks: collections.find(([type]) => type === "task")[2],
        deliverables: collections.find(([type]) => type === "deliverable")[2],
        teacherRequirements: collections.find(([type]) => type === "requirement")[2],
        gradingCriteria: collections.find(([type]) => type === "grading-criterion")[2],
        resources: collections
          .filter(([type]) => type === "reminder" || type === "unknown")
          .flatMap(([, , items]) => items)
          .concat(links, attachments),
      },
    };
  });
  await repository.mutateBatch(prepared.flatMap((item) => item.mutations));
  return prepared.map((item) => item.assignment.id);
}

export async function updateAssignment(assignmentId, values) {
  const current = getAssignment(assignmentId);
  if (!current) return false;
  await persistAssignment({ ...values, id: assignmentId }, current);
  return true;
}

export async function deleteAssignment(assignmentId) {
  const repository = runtimeRepository();
  const current = getAssignment(assignmentId);
  if (!current) return false;
  const blocks = repository.list("item_blocks")
    .filter((block) => block.thing_id === assignmentId);
  const links = repository.list("item_links")
    .filter((link) => link.thing_id === assignmentId);
  const attachments = repository.list("item_attachments")
    .filter((attachment) => attachment.thing_id === assignmentId);
  const detail = repository.get("assignment_details", assignmentId);
  await repository.mutateBatch([
    ...blocks.map((block) => ({
      entityType: "item_blocks",
      operation: "delete",
      baseRevision: block.revision,
      entity: block,
    })),
    ...links.map((link) => ({
      entityType: "item_links",
      operation: "delete",
      baseRevision: link.revision,
      entity: link,
    })),
    ...attachments.map((attachment) => ({
      entityType: "item_attachments",
      operation: "delete",
      baseRevision: attachment.revision,
      entity: attachment,
    })),
    ...(detail ? [assignmentDetailMutation(repository, current, "delete")] : []),
    assignmentMutation(repository, current, "delete"),
  ]);
  return true;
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
  return true;
}

export async function reopenAssignment(assignmentId) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) return false;
  const nextStatus = assignment.actualProgress || assignment.nextStepId ? "進行中" : "未開始";
  if (!await updateAssignmentStatus(assignmentId, nextStatus, null)) return false;
  return true;
}

async function persistBlockChange(assignmentId, blockId, blockType, changes) {
  const assignment = getAssignment(assignmentId);
  const collection = blockType === "task" ? assignment?.subtasks : assignment?.deliverables;
  const item = collection?.find((candidate) => candidate.id === blockId);
  if (!item) return false;
  const repository = runtimeRepository();
  await repository.mutateBatch([
    blockMutation(repository, assignmentId, blockType, { ...item, ...changes }),
  ]);
  return true;
}

export function toggleSubtask(assignmentId, taskId, forceValue) {
  const task = getAssignment(assignmentId)?.subtasks.find((item) => item.id === taskId);
  if (!task) return Promise.resolve(false);
  const done = forceValue ?? !task?.done;
  return persistBlockChange(assignmentId, taskId, "task", { done });
}

export function toggleDelivery(assignmentId, deliveryId, forceValue) {
  const item = getAssignment(assignmentId)?.deliverables.find((candidate) => candidate.id === deliveryId);
  if (!item) return Promise.resolve(false);
  const done = forceValue ?? !item?.done;
  return persistBlockChange(assignmentId, deliveryId, "deliverable", { done });
}

export function updateSubtask(assignmentId, taskId, updates) {
  return persistBlockChange(assignmentId, taskId, "task", updates);
}

async function deleteBlock(assignmentId, itemId, expectedType) {
  const repository = runtimeRepository();
  const existing = repository.get("item_blocks", itemId);
  if (
    !existing
    || existing.thing_id !== assignmentId
    || existing.block_type !== expectedType
  ) return false;
  await repository.mutateBatch([{
    entityType: "item_blocks",
    operation: "delete",
    baseRevision: existing.revision,
    entity: existing,
  }]);
  return true;
}

export async function removeSubtask(assignmentId, taskId) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) return false;
  const repository = runtimeRepository();
  const existing = repository.get("item_blocks", taskId);
  if (
    !existing
    || existing.thing_id !== assignmentId
    || existing.block_type !== "task"
  ) return false;
  const remainingTasks = assignment.subtasks.filter((task) => task.id !== taskId);
  const nextStepId = assignment.nextStepId === taskId
    ? remainingTasks.find((task) => !task.done)?.id ?? ""
    : assignment.nextStepId;
  const mutations = [{
    entityType: "item_blocks",
    operation: "delete",
    baseRevision: existing.revision,
    entity: existing,
  }];
  if (nextStepId !== assignment.nextStepId) {
    mutations.push(assignmentMutation(repository, { ...assignment, nextStepId }));
  }
  await repository.mutateBatch(mutations);
  return true;
}

export function removeDeliverable(assignmentId, deliveryId) {
  return deleteBlock(assignmentId, deliveryId, "deliverable");
}

export function scheduleTask(assignmentId, taskId, dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey ?? ""))) {
    return Promise.resolve(false);
  }
  return persistBlockChange(assignmentId, taskId, "task", { scheduledDate: dateKey });
}

export function unscheduleTask(assignmentId, taskId) {
  return persistBlockChange(assignmentId, taskId, "task", {
    scheduledDate: null,
    plannedStartTime: null,
    planOrder: null,
  });
}

export function updateTodayPlanTaskSettings(assignmentId, taskId, values) {
  return persistTodayPlanTaskSettings(runtimeRepository(), {
    assignmentId,
    taskId,
    plannedStartTime: values?.plannedStartTime,
    estimatedMinutes: values?.estimatedMinutes,
  });
}

export function moveTodayPlanTask(taskIds, taskId, direction) {
  return persistTodayPlanTaskMove(runtimeRepository(), {
    taskIds,
    taskId,
    direction,
  });
}

export async function setNextTask(assignmentId, taskId) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) return false;
  if (taskId && !assignment.subtasks.some((task) => task.id === taskId && !task.done)) {
    return false;
  }
  const repository = runtimeRepository();
  await repository.mutateBatch([
    assignmentMutation(repository, { ...assignment, nextStepId: taskId, status: "進行中" }),
  ]);
  return true;
}

export const addToToday = (assignmentId, taskId) =>
  scheduleTask(assignmentId, taskId, localDateKey());

export async function createCourse(values) {
  const repository = runtimeRepository();
  const id = values.id || crypto.randomUUID();
  await repository.mutate("courses", courseToCloud({ ...values, id }, repository.accountId));
  return id;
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
  return true;
}

function repositoryMutation(entityType, entity, operation = "upsert") {
  return {
    entityType,
    operation,
    baseRevision: entity.revision ?? 0,
    entity,
  };
}

export async function deleteCourse(courseId, { preserveRelated = false } = {}) {
  const repository = runtimeRepository();
  const course = getCourse(courseId);
  if (!course) return { ok: false, reason: "課程不存在" };
  const relatedThings = repository.list("things")
    .filter((thing) => thing.course_id === courseId);
  const legacyAssignments = repository.list("assignments")
    .filter((assignment) => assignment.course_id === courseId);
  const scheduleRules = repository.list("course_schedule_rules")
    .filter((rule) => rule.course_id === courseId);
  const ruleIds = new Set(scheduleRules.map((rule) => rule.id));
  const exceptions = repository.list("course_occurrence_exceptions")
    .filter((exception) => ruleIds.has(exception.schedule_rule_id));
  const hasAssignments = getState().assignments.some((assignment) => assignment.courseId === courseId);
  const hasRelatedContent = hasAssignments || relatedThings.length || legacyAssignments.length;
  if (hasRelatedContent && !preserveRelated) {
    return {
      ok: false,
      reason: "課程仍有相關內容",
      relatedCount: new Set([
        ...relatedThings.map((thing) => thing.id),
        ...legacyAssignments.map((assignment) => assignment.id),
      ]).size,
    };
  }
  const existing = repository.get("courses", courseId);
  if (!existing) return { ok: false, reason: "課程資料已不存在" };

  if (!preserveRelated) {
    await repository.mutateBatch([
      ...exceptions.map((exception) => repositoryMutation(
        "course_occurrence_exceptions",
        exception,
        "delete",
      )),
      ...scheduleRules.map((rule) => repositoryMutation("course_schedule_rules", rule, "delete")),
      repositoryMutation("courses", existing, "delete"),
    ]);
    return { ok: true, unlinkedCount: 0, removedScheduleCount: scheduleRules.length };
  }

  const mutations = [
    ...relatedThings.map((thing) => repositoryMutation("things", {
      ...thing,
      course_id: null,
      status: thing.type === "course-session" ? "archived" : thing.status,
    })),
    ...legacyAssignments.map((assignment) => repositoryMutation("assignments", {
      ...assignment,
      course_id: null,
    })),
    ...exceptions.map((exception) => repositoryMutation(
      "course_occurrence_exceptions",
      exception,
      "delete",
    )),
    ...scheduleRules.map((rule) => repositoryMutation("course_schedule_rules", rule, "delete")),
    repositoryMutation("courses", existing, "delete"),
  ];
  await repository.mutateBatch(mutations);
  return {
    ok: true,
    unlinkedCount: new Set([
      ...relatedThings.map((thing) => thing.id),
      ...legacyAssignments.map((assignment) => assignment.id),
    ]).size,
    removedScheduleCount: scheduleRules.length,
  };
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
  return getState().preferences;
}

export async function setAssignmentSort(sortMode) {
  await updatePreferences({ assignmentSort: sortMode });
  return true;
}

export async function setAssignmentViewMode(viewMode) {
  if (!["detailed", "compact"].includes(viewMode)) return false;
  await updatePreferences({ assignmentViewMode: viewMode });
  return true;
}

export async function setCourseViewMode(viewMode) {
  if (!["detailed", "compact"].includes(viewMode)) return false;
  await updatePreferences({ courseViewMode: viewMode });
  return true;
}

export async function toggleCoursePin(courseId) {
  if (!getCourse(courseId)) return false;
  const pinned = new Set(getState().preferences.pinnedCourseIds ?? []);
  if (pinned.has(courseId)) pinned.delete(courseId);
  else pinned.add(courseId);
  await updatePreferences({ pinnedCourseIds: [...pinned] });
  return pinned.has(courseId);
}
