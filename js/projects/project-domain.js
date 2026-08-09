import {
  isValidLocalDate,
  isValidLocalTime,
  normalizeThingEntity,
} from "../domain/thing-contract.js";
import { stablePlanId } from "../inbox/conversion-plan.js";

export const PROJECT_DOMAIN_VERSION = 1;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_PROJECT_MINUTES = 10 * 365 * 24 * 60;

function requiredAccountId(value) {
  const normalized = String(value ?? "").trim();
  if (!normalized || /[\u0000-\u001f|]/.test(normalized)) {
    throw new TypeError("專案需要有效的帳號 namespace");
  }
  return normalized;
}

function requiredUuid(value, field) {
  const normalized = String(value ?? "").trim();
  if (!UUID_PATTERN.test(normalized)) {
    throw new TypeError(`${field} 必須是 UUID`);
  }
  return normalized;
}

function nullableUuid(value, field) {
  const normalized = String(value ?? "").trim();
  return normalized ? requiredUuid(normalized, field) : null;
}

function nullableText(value, maximum) {
  const normalized = String(value ?? "").trim();
  return normalized ? normalized.slice(0, maximum) : null;
}

function requiredText(value, field, maximum = 500) {
  const normalized = nullableText(value, maximum);
  if (!normalized) throw new TypeError(`${field} 不可空白`);
  return normalized;
}

function nullableMinutes(value, field) {
  if (value == null || value === "") return null;
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > MAX_PROJECT_MINUTES) {
    throw new TypeError(`${field} 必須是有效的非負分鐘數`);
  }
  return Math.round(minutes);
}

function nullableDate(value, field) {
  const normalized = String(value ?? "").trim();
  if (!normalized) return null;
  if (!isValidLocalDate(normalized)) {
    throw new TypeError(`${field} 必須使用 YYYY-MM-DD 本地日期格式`);
  }
  return normalized;
}

function nullableTime(value, field) {
  const normalized = String(value ?? "").trim();
  if (!normalized) return null;
  if (!isValidLocalTime(normalized)) {
    throw new TypeError(`${field} 必須使用 HH:mm 本地時間格式`);
  }
  return normalized;
}

function uuidList(values, field, { disallow = [] } = {}) {
  const unique = [];
  const seen = new Set();
  for (const value of Array.isArray(values) ? values : []) {
    const id = requiredUuid(value, field);
    if (disallow.includes(id)) {
      throw new TypeError(`${field} 不可參照自己或父層`);
    }
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}

function canonicalStatus(value, completed = false) {
  if (completed) return "completed";
  const normalized = String(value ?? "").trim();
  return [
    "not-started",
    "planned",
    "in-progress",
    "waiting",
    "completed",
    "cancelled",
    "archived",
  ].includes(normalized) ? normalized : "not-started";
}

function canonicalProjectThing(projectThing, { accountId, now }) {
  const thing = normalizeThingEntity(projectThing, { accountId, now });
  if (thing.type !== "assignment") {
    throw new TypeError("專案根項目必須使用 assignment Thing");
  }
  return thing;
}

function existingById(rows = []) {
  return new Map(rows.map((row) => [row.id, row]));
}

function stableInputId({
  input,
  existingRows,
  usedIds,
  namespace,
  projectThingId,
  identityParts,
  index,
}) {
  const explicitId = nullableUuid(input?.id, "id");
  if (explicitId) {
    if (usedIds.has(explicitId)) throw new TypeError(`重複的專案識別碼：${explicitId}`);
    usedIds.add(explicitId);
    return explicitId;
  }
  const match = existingRows.find((candidate) => (
    !usedIds.has(candidate.id)
    && identityParts(candidate).every((part, partIndex) => (
      part === identityParts(input)[partIndex]
    ))
  ));
  const id = match?.id ?? stablePlanId(
    namespace,
    projectThingId,
    ...identityParts(input),
    String(index),
  );
  if (usedIds.has(id)) throw new TypeError(`無法建立唯一的專案識別碼：${id}`);
  usedIds.add(id);
  return id;
}

function stageIdentity(stage) {
  return [
    String(stage?.title ?? "").normalize("NFKC").trim().toLocaleLowerCase("zh-Hant"),
    String(stage?.sort_order ?? stage?.sortOrder ?? 0),
  ];
}

function taskIdentity(task) {
  return [
    String(task?.content ?? task?.title ?? task?.name ?? "")
      .normalize("NFKC")
      .trim()
      .toLocaleLowerCase("zh-Hant"),
    String(task?.stage_id ?? task?.stageId ?? ""),
    String(task?.sort_order ?? task?.sortOrder ?? 0),
  ];
}

export function normalizeProjectDetail(input, {
  accountId,
  thingId,
  parentThingId,
  existing = {},
  now = new Date().toISOString(),
} = {}) {
  const userId = requiredAccountId(input?.user_id ?? input?.userId ?? accountId);
  if (userId !== accountId) throw new TypeError("project_details 不可跨帳號");
  const normalizedThingId = requiredUuid(input?.thing_id ?? input?.thingId ?? thingId, "thing_id");
  const parentId = nullableUuid(
    input?.parent_thing_id ?? input?.parentThingId ?? parentThingId ?? existing.parent_thing_id,
    "parent_thing_id",
  );
  if (parentId === normalizedThingId) {
    throw new TypeError("專案階段不可把自己設為父層");
  }
  const id = nullableUuid(input?.id ?? existing.id, "project detail id")
    ?? stablePlanId("flowday-project-detail-v1", normalizedThingId);
  return Object.freeze({
    ...structuredClone(existing),
    id,
    user_id: userId,
    thing_id: normalizedThingId,
    parent_thing_id: parentId,
    estimated_minutes: nullableMinutes(
      input?.estimated_minutes ?? input?.estimatedMinutes ?? existing.estimated_minutes,
      "estimated_minutes",
    ),
    actual_minutes: nullableMinutes(
      input?.actual_minutes ?? input?.actualMinutes ?? existing.actual_minutes,
      "actual_minutes",
    ),
    dependency_ids: Object.freeze(uuidList(
      input?.dependency_ids ?? input?.dependencyIds ?? existing.dependency_ids,
      "dependency_ids",
      { disallow: [normalizedThingId, parentId].filter(Boolean) },
    )),
    created_at: existing.created_at ?? input?.created_at ?? input?.createdAt ?? now,
    updated_at: now,
    revision: Math.max(0, Number(existing.revision ?? input?.revision) || 0),
    deleted_at: input?.deleted_at ?? input?.deletedAt ?? existing.deleted_at ?? null,
    client_mutation_id: nullableUuid(
      input?.client_mutation_id ?? input?.clientMutationId ?? existing.client_mutation_id,
      "client_mutation_id",
    ) ?? stablePlanId("flowday-project-detail-mutation-v1", id, now),
    last_modified_device_id: nullableUuid(
      input?.last_modified_device_id
        ?? input?.lastModifiedDeviceId
        ?? existing.last_modified_device_id,
      "last_modified_device_id",
    ),
  });
}

export function normalizeProjectTask(input, {
  accountId,
  projectThingId,
  id,
  existing = {},
  sortOrder = 0,
  now = new Date().toISOString(),
} = {}) {
  const userId = requiredAccountId(input?.user_id ?? input?.userId ?? accountId);
  if (userId !== accountId) throw new TypeError("item_blocks 不可跨帳號");
  const taskId = requiredUuid(id ?? input?.id ?? existing.id, "task id");
  const rootId = requiredUuid(
    input?.thing_id ?? input?.thingId ?? projectThingId ?? existing.thing_id,
    "thing_id",
  );
  const completed = Boolean(input?.completed ?? input?.done ?? existing.completed);
  const dueDate = nullableDate(
    input?.due_date ?? input?.dueDate ?? existing.due_date,
    "due_date",
  );
  const dueTime = nullableTime(
    input?.due_time ?? input?.dueTime ?? existing.due_time,
    "due_time",
  );
  if (dueTime && !dueDate) throw new TypeError("due_time 需要 due_date");
  return Object.freeze({
    ...structuredClone(existing),
    id: taskId,
    user_id: userId,
    thing_id: rootId,
    block_type: "task",
    content: requiredText(input?.content ?? input?.title ?? input?.name ?? existing.content, "子任務名稱"),
    completed,
    scheduled_date: nullableDate(
      input?.scheduled_date ?? input?.scheduledDate ?? input?.date ?? existing.scheduled_date,
      "scheduled_date",
    ),
    due_date: dueDate,
    due_time: dueTime,
    estimated_minutes: nullableMinutes(
      input?.estimated_minutes ?? input?.estimatedMinutes ?? existing.estimated_minutes,
      "estimated_minutes",
    ),
    actual_minutes: nullableMinutes(
      input?.actual_minutes ?? input?.actualMinutes ?? existing.actual_minutes,
      "actual_minutes",
    ),
    stage_id: nullableUuid(input?.stage_id ?? input?.stageId ?? existing.stage_id, "stage_id"),
    assignee: nullableText(
      input?.assignee ?? input?.responsible ?? input?.owner ?? existing.assignee,
      120,
    ),
    dependency_ids: Object.freeze(uuidList(
      input?.dependency_ids ?? input?.dependencyIds ?? existing.dependency_ids,
      "dependency_ids",
      { disallow: [taskId] },
    )),
    sort_order: Number.isFinite(Number(input?.sort_order ?? input?.sortOrder))
      ? Number(input?.sort_order ?? input?.sortOrder)
      : sortOrder,
    confidence: ["high", "medium", "low"].includes(input?.confidence ?? existing.confidence)
      ? input?.confidence ?? existing.confidence
      : null,
    source_text: nullableText(
      input?.source_text ?? input?.sourceText ?? existing.source_text,
      20_000,
    ),
    created_at: existing.created_at ?? input?.created_at ?? input?.createdAt ?? now,
    updated_at: now,
    revision: Math.max(0, Number(existing.revision ?? input?.revision) || 0),
    deleted_at: input?.deleted_at ?? input?.deletedAt ?? existing.deleted_at ?? null,
    client_mutation_id: nullableUuid(
      input?.client_mutation_id ?? input?.clientMutationId ?? existing.client_mutation_id,
      "client_mutation_id",
    ) ?? stablePlanId("flowday-project-task-mutation-v1", taskId, now),
    last_modified_device_id: nullableUuid(
      input?.last_modified_device_id
        ?? input?.lastModifiedDeviceId
        ?? existing.last_modified_device_id,
      "last_modified_device_id",
    ),
  });
}

function normalizeStages(rawStages, options) {
  const existingThings = options.existingThings.filter((thing) => thing.type === "project-stage");
  const detailsByThing = new Map(
    options.existingProjectDetails.map((detail) => [detail.thing_id, detail]),
  );
  const usedIds = new Set();
  const staged = rawStages.map((input, index) => {
    const id = stableInputId({
      input,
      existingRows: existingThings,
      usedIds,
      namespace: "flowday-project-stage-v1",
      projectThingId: options.projectThing.id,
      identityParts: stageIdentity,
      index,
    });
    return { input, index, id, existing: existingById(existingThings).get(id) ?? {} };
  });
  return staged.map(({ input, index, id, existing }) => {
    const completed = Boolean(input?.completed) || input?.status === "completed";
    const thing = normalizeThingEntity({
      ...existing,
      ...input,
      id,
      user_id: options.accountId,
      title: input?.title,
      type: "project-stage",
      status: canonicalStatus(input?.status ?? existing.status, completed),
      course_id: input?.course_id ?? input?.courseId ?? options.projectThing.course_id,
      priority: input?.priority ?? options.projectThing.priority,
      due_date: input?.due_date ?? input?.dueDate ?? null,
      due_time: (input?.due_date ?? input?.dueDate)
        ? input?.due_time ?? input?.dueTime ?? null
        : null,
      source: input?.source ?? existing.source ?? "project",
      sort_order: Number.isFinite(Number(input?.sort_order ?? input?.sortOrder))
        ? Number(input?.sort_order ?? input?.sortOrder)
        : index,
      completed_at: completed
        ? input?.completed_at ?? input?.completedAt ?? existing.completed_at ?? options.now
        : null,
      updated_at: options.now,
    }, {
      accountId: options.accountId,
      now: options.now,
      generateId: () => id,
    });
    const detail = normalizeProjectDetail(input?.detail ?? input, {
      accountId: options.accountId,
      thingId: id,
      parentThingId: options.projectThing.id,
      existing: detailsByThing.get(id) ?? {},
      now: options.now,
    });
    return Object.freeze({ thing: Object.freeze(thing), detail });
  });
}

function normalizeTasks(rawTasks, options) {
  const existingTasks = options.existingItemBlocks
    .filter((block) => block.block_type === "task" && block.thing_id === options.projectThing.id);
  const taskMap = existingById(existingTasks);
  const usedIds = new Set();
  return rawTasks.map((input, index) => {
    const id = stableInputId({
      input,
      existingRows: existingTasks,
      usedIds,
      namespace: "flowday-project-task-v1",
      projectThingId: options.projectThing.id,
      identityParts: taskIdentity,
      index,
    });
    return normalizeProjectTask(input, {
      accountId: options.accountId,
      projectThingId: options.projectThing.id,
      id,
      existing: taskMap.get(id) ?? {},
      sortOrder: index,
      now: options.now,
    });
  });
}

export function analyzeProjectDependencies(nodes = []) {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const missing = [];
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  const dependents = new Map(nodes.map((node) => [node.id, []]));
  for (const node of nodes) {
    for (const dependencyId of node.dependency_ids ?? []) {
      if (!nodeMap.has(dependencyId)) {
        missing.push(Object.freeze({ nodeId: node.id, dependencyId }));
        continue;
      }
      indegree.set(node.id, (indegree.get(node.id) ?? 0) + 1);
      dependents.get(dependencyId).push(node.id);
    }
  }
  const queue = nodes
    .filter((node) => (indegree.get(node.id) ?? 0) === 0)
    .sort((left, right) => (
      Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      || left.id.localeCompare(right.id)
    ));
  const orderedIds = [];
  while (queue.length) {
    const current = queue.shift();
    orderedIds.push(current.id);
    for (const dependentId of dependents.get(current.id) ?? []) {
      indegree.set(dependentId, indegree.get(dependentId) - 1);
      if (indegree.get(dependentId) === 0) {
        queue.push(nodeMap.get(dependentId));
        queue.sort((left, right) => (
          Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
          || left.id.localeCompare(right.id)
        ));
      }
    }
  }
  const orderedIdSet = new Set(orderedIds);
  const cycleNodeIds = nodes
    .filter((node) => !orderedIdSet.has(node.id) && !missing.some((issue) => issue.nodeId === node.id))
    .map((node) => node.id)
    .sort();
  return Object.freeze({
    ok: missing.length === 0 && cycleNodeIds.length === 0,
    missing: Object.freeze(missing),
    cycleNodeIds: Object.freeze(cycleNodeIds),
    orderedIds: Object.freeze(orderedIds),
  });
}

export function validateProjectStructure(structure) {
  const stageIds = new Set(structure.stages.map((stage) => stage.thing.id));
  const stageGraph = analyzeProjectDependencies(
    structure.stages.map((stage) => ({
      id: stage.thing.id,
      sort_order: stage.thing.sort_order,
      dependency_ids: stage.detail.dependency_ids,
    })),
  );
  const taskGraph = analyzeProjectDependencies(structure.tasks);
  const missingStages = structure.tasks
    .filter((task) => task.stage_id && !stageIds.has(task.stage_id))
    .map((task) => Object.freeze({ taskId: task.id, stageId: task.stage_id }));
  const issues = [
    ...stageGraph.missing.map((issue) => ({ code: "missing-stage-dependency", ...issue })),
    ...stageGraph.cycleNodeIds.map((nodeId) => ({ code: "stage-dependency-cycle", nodeId })),
    ...taskGraph.missing.map((issue) => ({ code: "missing-task-dependency", ...issue })),
    ...taskGraph.cycleNodeIds.map((nodeId) => ({ code: "task-dependency-cycle", nodeId })),
    ...missingStages.map((issue) => ({ code: "missing-task-stage", ...issue })),
  ];
  return Object.freeze({
    valid: issues.length === 0,
    issues: Object.freeze(issues.map((issue) => Object.freeze(issue))),
    stageOrder: stageGraph.orderedIds,
    taskOrder: taskGraph.orderedIds,
  });
}

export function normalizeProjectStructure(input, {
  accountId = input?.projectThing?.user_id ?? input?.projectThing?.userId,
  existingThings = [],
  existingProjectDetails = [],
  existingItemBlocks = [],
  now = new Date().toISOString(),
} = {}) {
  const normalizedAccountId = requiredAccountId(accountId);
  const projectThing = Object.freeze(canonicalProjectThing(input?.projectThing, {
    accountId: normalizedAccountId,
    now,
  }));
  const options = {
    accountId: normalizedAccountId,
    projectThing,
    existingThings,
    existingProjectDetails,
    existingItemBlocks,
    now,
  };
  const stages = Object.freeze(normalizeStages(input?.stages ?? [], options));
  const tasks = Object.freeze(normalizeTasks(input?.tasks ?? [], options));
  const structure = {
    version: PROJECT_DOMAIN_VERSION,
    projectThing,
    stages,
    tasks,
  };
  const validation = validateProjectStructure(structure);
  return Object.freeze({ ...structure, validation });
}

function completedStageIds(structure) {
  const byStage = new Map(structure.stages.map((stage) => [stage.thing.id, []]));
  structure.tasks.forEach((task) => byStage.get(task.stage_id)?.push(task));
  return new Set(structure.stages
    .filter((stage) => {
      const tasks = byStage.get(stage.thing.id) ?? [];
      return tasks.length > 0
        ? tasks.every((task) => task.completed)
        : stage.thing.status === "completed";
    })
    .map((stage) => stage.thing.id));
}

export function selectProjectProgress(structure) {
  const completedStages = completedStageIds(structure);
  const completedTasks = structure.tasks.filter((task) => task.completed);
  const tasksByStage = new Map(structure.stages.map((stage) => [stage.thing.id, []]));
  structure.tasks.forEach((task) => tasksByStage.get(task.stage_id)?.push(task));
  const minutes = (field) => structure.tasks.reduce(
    (total, task) => total + (Number(task[field]) || 0),
    0,
  );
  const stageProgress = structure.stages.map((stage) => {
    const tasks = tasksByStage.get(stage.thing.id) ?? [];
    const completed = tasks.filter((task) => task.completed).length;
    return Object.freeze({
      stageId: stage.thing.id,
      total: tasks.length,
      completed,
      percent: tasks.length ? Math.round((completed / tasks.length) * 100) : null,
      isComplete: completedStages.has(stage.thing.id),
    });
  });
  return Object.freeze({
    total: structure.tasks.length,
    completed: completedTasks.length,
    percent: structure.tasks.length
      ? Math.round((completedTasks.length / structure.tasks.length) * 100)
      : null,
    estimatedMinutes: minutes("estimated_minutes"),
    actualMinutes: minutes("actual_minutes"),
    stages: Object.freeze(stageProgress),
  });
}

export function selectNextActionableProjectTask(structure) {
  if (!structure?.validation?.valid) return null;
  const tasksById = new Map(structure.tasks.map((task) => [task.id, task]));
  const stagesById = new Map(structure.stages.map((stage) => [stage.thing.id, stage]));
  const completedStages = completedStageIds(structure);
  const stageOrder = new Map(
    structure.validation.stageOrder.map((id, index) => [id, index]),
  );
  const candidates = structure.tasks.filter((task) => {
    if (task.completed) return false;
    if (task.dependency_ids.some((id) => !tasksById.get(id)?.completed)) return false;
    if (!task.stage_id) return true;
    const stage = stagesById.get(task.stage_id);
    if (!stage || stage.thing.status === "completed") return false;
    return stage.detail.dependency_ids.every((id) => completedStages.has(id));
  });
  candidates.sort((left, right) => (
    (stageOrder.get(left.stage_id) ?? Number.MAX_SAFE_INTEGER)
      - (stageOrder.get(right.stage_id) ?? Number.MAX_SAFE_INTEGER)
    || Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
    || String(left.scheduled_date ?? "9999-12-31").localeCompare(
      String(right.scheduled_date ?? "9999-12-31"),
    )
    || left.id.localeCompare(right.id)
  ));
  return candidates[0] ? structuredClone(candidates[0]) : null;
}

export function selectProjectTaskState(structure, taskId) {
  const task = structure.tasks.find((candidate) => candidate.id === taskId);
  if (!task) return Object.freeze({ state: "missing", blockers: Object.freeze([]) });
  if (!structure?.validation?.valid) {
    return Object.freeze({ state: "invalid-project", blockers: Object.freeze([]) });
  }
  if (task.completed) return Object.freeze({ state: "completed", blockers: Object.freeze([]) });
  const tasksById = new Map(structure.tasks.map((candidate) => [candidate.id, candidate]));
  const completedStages = completedStageIds(structure);
  const stage = structure.stages.find((candidate) => candidate.thing.id === task.stage_id);
  const blockers = [
    ...task.dependency_ids.filter((id) => !tasksById.get(id)?.completed),
    ...(stage?.detail.dependency_ids ?? []).filter((id) => !completedStages.has(id)),
  ];
  if (task.stage_id && !stage) blockers.push(task.stage_id);
  return Object.freeze({
    state: blockers.length ? "blocked" : "ready",
    blockers: Object.freeze([...new Set(blockers)]),
  });
}
