import { stablePlanId } from "../inbox/conversion-plan.js";
import {
  analyzeProjectDependencies,
  normalizeProjectStructure,
  selectProjectTaskState,
  validateProjectStructure,
} from "./project-domain.js";

function frozenOperation(action, entityType, value, now, namespace = "save") {
  const clientMutationId = stablePlanId(
    `flowday-project-${namespace}-mutation-v1`,
    entityType,
    value.id,
    now,
  );
  return Object.freeze({
    action,
    entityType,
    id: value.id,
    value: Object.freeze({
      ...structuredClone(value),
      client_mutation_id: clientMutationId,
      updated_at: now,
    }),
  });
}

function orderedByIds(rows, orderedIds, idOf) {
  const byId = new Map(rows.map((row) => [idOf(row), row]));
  return orderedIds.map((id) => byId.get(id)).filter(Boolean);
}

function scopedExisting({
  projectThingId,
  existingThings,
  existingProjectDetails,
  existingItemBlocks,
}) {
  const projectDetails = existingProjectDetails.filter((detail) => (
    !detail.deleted_at && detail.parent_thing_id === projectThingId
  ));
  const stageIds = new Set(projectDetails.map((detail) => detail.thing_id));
  return {
    stages: existingThings.filter((thing) => !thing.deleted_at && stageIds.has(thing.id)),
    projectDetails,
    tasks: existingItemBlocks.filter((block) => (
      !block.deleted_at
      && block.thing_id === projectThingId
      && block.block_type === "task"
    )),
  };
}

function deletionOperations({ structure, existing, now }) {
  const activeStageIds = new Set(structure.stages.map((stage) => stage.thing.id));
  const activeDetailIds = new Set(structure.stages.map((stage) => stage.detail.id));
  const activeTaskIds = new Set(structure.tasks.map((task) => task.id));
  const removedTasks = existing.tasks.filter((task) => !activeTaskIds.has(task.id));
  const removedDetails = existing.projectDetails
    .filter((detail) => !activeDetailIds.has(detail.id));
  const removedStages = existing.stages.filter((stage) => !activeStageIds.has(stage.id));
  const removalGraph = analyzeProjectDependencies(existing.tasks);
  const removalOrder = [...removalGraph.orderedIds].reverse();
  const removedTaskById = new Map(removedTasks.map((task) => [task.id, task]));
  const orderedRemovedTasks = removalOrder
    .map((id) => removedTaskById.get(id))
    .filter(Boolean)
    .concat(removedTasks.filter((task) => !removalOrder.includes(task.id)));
  return [
    // 先刪除依賴者，再刪除其前置任務，符合資料庫 dependency-in-use guard。
    ...orderedRemovedTasks.map((task) => frozenOperation(
      "delete",
      "item_blocks",
      task,
      now,
      "delete-task",
    )),
    ...removedDetails.map((detail) => frozenOperation(
      "delete",
      "project_details",
      detail,
      now,
      "delete-stage-detail",
    )),
    ...removedStages.map((stage) => frozenOperation(
      "delete",
      "things",
      stage,
      now,
      "delete-stage",
    )),
  ];
}

/**
 * 建立單次 IndexedDB transaction 可執行的專案結構計畫。
 * 預設不刪除未出現在輸入中的既有項目；只有明確 replaceMissing 才產生 tombstone。
 */
export function buildProjectStructurePlan({
  projectThing,
  stages = [],
  tasks = [],
  accountId = projectThing?.user_id ?? projectThing?.userId,
  existingThings = [],
  existingProjectDetails = [],
  existingItemBlocks = [],
  replaceMissing = false,
  now = new Date().toISOString(),
} = {}) {
  const structure = normalizeProjectStructure({ projectThing, stages, tasks }, {
    accountId,
    existingThings: existingThings.filter((row) => !row.deleted_at),
    existingProjectDetails: existingProjectDetails.filter((row) => !row.deleted_at),
    existingItemBlocks: existingItemBlocks.filter((row) => !row.deleted_at),
    now,
  });
  const validation = validateProjectStructure(structure);
  const planId = stablePlanId(
    "flowday-project-structure-plan-v1",
    structure.projectThing.id,
    now,
  );
  if (!validation.valid) {
    return Object.freeze({
      id: planId,
      status: "invalid",
      reason: "dependency-validation-failed",
      targetThingId: structure.projectThing.id,
      structure,
      issues: validation.issues,
      operations: Object.freeze([]),
    });
  }

  const existing = scopedExisting({
    projectThingId: structure.projectThing.id,
    existingThings,
    existingProjectDetails,
    existingItemBlocks,
  });
  const existingTaskGraph = analyzeProjectDependencies(existing.tasks);
  if (replaceMissing && !existingTaskGraph.ok) {
    const issues = [
      ...existingTaskGraph.missing.map((issue) => Object.freeze({
        code: "existing-task-dependency-missing",
        ...issue,
      })),
      ...existingTaskGraph.cycleNodeIds.map((nodeId) => Object.freeze({
        code: "existing-task-dependency-cycle",
        nodeId,
      })),
    ];
    return Object.freeze({
      id: planId,
      status: "invalid",
      reason: "existing-dependency-validation-failed",
      targetThingId: structure.projectThing.id,
      structure,
      issues: Object.freeze(issues),
      operations: Object.freeze([]),
    });
  }

  const orderedStages = orderedByIds(
    structure.stages,
    validation.stageOrder,
    (stage) => stage.thing.id,
  );
  const orderedTasks = orderedByIds(
    structure.tasks,
    validation.taskOrder,
    (task) => task.id,
  );
  const operations = [
    frozenOperation("upsert", "things", structure.projectThing, now, "save-project"),
    // 先建立所有 stage Thing，後續 project_details 才能安全參照前置階段。
    ...[...structure.stages]
      .sort((left, right) => (
        left.thing.sort_order - right.thing.sort_order
        || left.thing.id.localeCompare(right.thing.id)
      ))
      .map((stage) => frozenOperation(
        "upsert",
        "things",
        stage.thing,
        now,
        "save-stage",
      )),
    ...orderedStages.map((stage) => frozenOperation(
      "upsert",
      "project_details",
      stage.detail,
      now,
      "save-stage-detail",
    )),
    // item_blocks 的關聯 Trigger 會驗證 dependency_ids，因此依拓撲順序寫入。
    ...orderedTasks.map((task) => frozenOperation(
      "upsert",
      "item_blocks",
      task,
      now,
      "save-task",
    )),
  ];
  if (replaceMissing) {
    operations.push(...deletionOperations({
      structure,
      existing,
      now,
    }));
  }

  return Object.freeze({
    id: planId,
    status: "ready",
    reason: null,
    targetThingId: structure.projectThing.id,
    replaceMissing: Boolean(replaceMissing),
    structure,
    issues: Object.freeze([]),
    operations: Object.freeze(operations),
  });
}

/**
 * 完成／復原單一子任務；若該階段所有子任務完成，同一 transaction 會更新階段狀態。
 */
export function buildProjectTaskCompletionPlan({
  structure,
  taskId,
  completed = true,
  now = new Date().toISOString(),
} = {}) {
  const task = structure?.tasks?.find((candidate) => candidate.id === taskId);
  if (!task) {
    return Object.freeze({
      status: "invalid",
      reason: "task-missing",
      operations: Object.freeze([]),
    });
  }
  const taskState = selectProjectTaskState(structure, taskId);
  if (completed && taskState.state !== "ready" && taskState.state !== "completed") {
    return Object.freeze({
      status: "invalid",
      reason: taskState.state === "blocked" ? "task-blocked" : "project-invalid",
      blockers: taskState.blockers,
      operations: Object.freeze([]),
    });
  }
  const stage = task.stage_id
    ? structure.stages.find((candidate) => candidate.thing.id === task.stage_id)
    : null;
  const nextTask = Object.freeze({
    ...task,
    completed: Boolean(completed),
    actual_minutes: task.actual_minutes,
  });
  const operations = [frozenOperation(
    "upsert",
    "item_blocks",
    nextTask,
    now,
    completed ? "complete-task" : "reopen-task",
  )];
  if (stage) {
    const stageTasks = structure.tasks
      .filter((candidate) => candidate.stage_id === stage.thing.id)
      .map((candidate) => candidate.id === taskId ? nextTask : candidate);
    const stageComplete = stageTasks.length > 0 && stageTasks.every((candidate) => candidate.completed);
    const nextStage = {
      ...stage.thing,
      status: stageComplete ? "completed" : "in-progress",
      completed_at: stageComplete ? stage.thing.completed_at ?? now : null,
    };
    if (nextStage.status !== stage.thing.status
      || nextStage.completed_at !== stage.thing.completed_at) {
      operations.push(frozenOperation(
        "upsert",
        "things",
        nextStage,
        now,
        stageComplete ? "complete-stage" : "reopen-stage",
      ));
    }
  }
  return Object.freeze({
    id: stablePlanId("flowday-project-task-completion-plan-v1", taskId, String(completed), now),
    status: "ready",
    targetThingId: structure.projectThing.id,
    operations: Object.freeze(operations),
  });
}
