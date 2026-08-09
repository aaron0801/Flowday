import { isKnownEntityType } from "./schema.js";

const ACTIONS = new Set(["upsert", "delete"]);

function validateOperation(operation, index) {
  if (!operation || typeof operation !== "object") {
    throw new TypeError(`Transaction operation ${index + 1} is invalid`);
  }
  if (!ACTIONS.has(operation.action)) {
    throw new TypeError(`Transaction operation ${index + 1} has an unsupported action`);
  }
  if (!isKnownEntityType(operation.entityType)) {
    throw new TypeError(`Transaction operation ${index + 1} has an unknown entity type`);
  }
  if (!operation.value || typeof operation.value !== "object") {
    throw new TypeError(`Transaction operation ${index + 1} has no entity value`);
  }
  if (!operation.id || operation.value.id !== operation.id) {
    throw new TypeError(`Transaction operation ${index + 1} has inconsistent entity ids`);
  }
  return operation;
}

/**
 * 將純 transaction plan 轉成 Repository 的單一 IndexedDB transaction。
 * 此層不推導產品資料，也不修改 plan；它只負責驗證與原子執行。
 */
export function transactionPlanMutations(repository, plan) {
  if (!repository?.mutateBatch || !repository?.get) {
    throw new TypeError("An initialized Flowday repository is required");
  }
  if (!plan || typeof plan !== "object") {
    throw new TypeError("A transaction plan is required");
  }
  if (plan.status === "duplicate") return Object.freeze([]);
  if (!["ready", "inbox"].includes(plan.status)
    || !Array.isArray(plan.operations)
    || !plan.operations.length) {
    throw new TypeError("Only a ready or inbox transaction plan can be executed");
  }

  const entityKeys = new Set();
  const mutations = plan.operations.map((rawOperation, index) => {
    const operation = validateOperation(rawOperation, index);
    const entityKey = `${operation.entityType}:${operation.id}`;
    if (entityKeys.has(entityKey)) {
      throw new TypeError(`Transaction plan contains duplicate operation for ${entityKey}`);
    }
    entityKeys.add(entityKey);
    const existing = repository.get(operation.entityType, operation.id, {
      includeDeleted: true,
    });
    return Object.freeze({
      entityType: operation.entityType,
      entity: operation.value,
      operation: operation.action,
      baseRevision: Number(existing?.revision) || 0,
      clientMutationId: operation.value.client_mutation_id,
    });
  });
  return Object.freeze(mutations);
}

export async function executeTransactionPlan(repository, plan) {
  if (plan?.status === "duplicate") {
    return Object.freeze({
      ok: true,
      duplicate: true,
      targetThingId: plan.duplicateThingId ?? plan.targetThingId ?? null,
      entities: Object.freeze([]),
    });
  }
  const mutations = transactionPlanMutations(repository, plan);
  const entities = await repository.mutateBatch(mutations);
  return Object.freeze({
    ok: true,
    duplicate: false,
    targetThingId: plan.targetThingId ?? null,
    entities: Object.freeze(entities),
  });
}
