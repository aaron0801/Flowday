import { executeTransactionPlan } from "../data/transaction-plans.js";
import { normalizeProjectStructure } from "./project-domain.js";
import {
  buildProjectStructurePlan,
  buildProjectTaskCompletionPlan,
} from "./project-plans.js";

function assertRepository(repository) {
  if (!repository?.get || !repository?.list || !repository?.mutateBatch) {
    throw new TypeError("專案服務需要已初始化的 Flowday Repository");
  }
}

function repositoryRows(repository) {
  return {
    things: repository.list("things", { includeDeleted: true }),
    projectDetails: repository.list("project_details", { includeDeleted: true }),
    itemBlocks: repository.list("item_blocks", { includeDeleted: true }),
  };
}

/**
 * 從唯一正式資料來源 Repository 組合專案；不建立 View 專用正式資料副本。
 */
export function loadProjectStructure(repository, projectThingId, {
  now = new Date().toISOString(),
} = {}) {
  assertRepository(repository);
  const projectThing = repository.get("things", projectThingId);
  if (!projectThing || projectThing.type !== "assignment") return null;
  const rows = repositoryRows(repository);
  const details = rows.projectDetails.filter((detail) => (
    !detail.deleted_at && detail.parent_thing_id === projectThingId
  ));
  const detailsByThing = new Map(details.map((detail) => [detail.thing_id, detail]));
  const stages = rows.things
    .filter((thing) => !thing.deleted_at && detailsByThing.has(thing.id))
    .map((thing) => ({
      ...thing,
      detail: detailsByThing.get(thing.id),
    }));
  const tasks = rows.itemBlocks.filter((block) => (
    !block.deleted_at
    && block.thing_id === projectThingId
    && block.block_type === "task"
  ));
  return normalizeProjectStructure({ projectThing, stages, tasks }, {
    accountId: repository.accountId ?? projectThing.user_id,
    existingThings: rows.things,
    existingProjectDetails: rows.projectDetails,
    existingItemBlocks: rows.itemBlocks,
    now,
  });
}

export async function saveProjectStructure(repository, input, {
  replaceMissing = false,
  now = new Date().toISOString(),
} = {}) {
  assertRepository(repository);
  const rows = repositoryRows(repository);
  const plan = buildProjectStructurePlan({
    ...input,
    accountId: repository.accountId ?? input?.projectThing?.user_id,
    existingThings: rows.things,
    existingProjectDetails: rows.projectDetails,
    existingItemBlocks: rows.itemBlocks,
    replaceMissing,
    now,
  });
  if (plan.status !== "ready") {
    return Object.freeze({ ok: false, plan, reason: plan.reason });
  }
  const result = await executeTransactionPlan(repository, plan);
  return Object.freeze({ ok: true, plan, result });
}

export async function setProjectTaskCompleted(repository, {
  projectThingId,
  taskId,
  completed = true,
  now = new Date().toISOString(),
} = {}) {
  const structure = loadProjectStructure(repository, projectThingId, { now });
  if (!structure) {
    return Object.freeze({ ok: false, reason: "project-missing", plan: null });
  }
  const plan = buildProjectTaskCompletionPlan({ structure, taskId, completed, now });
  if (plan.status !== "ready") {
    return Object.freeze({ ok: false, reason: plan.reason, plan });
  }
  const result = await executeTransactionPlan(repository, plan);
  return Object.freeze({ ok: true, plan, result });
}
