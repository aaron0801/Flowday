import { stablePlanId } from "../inbox/conversion-plan.js";
import {
  executeTransactionPlan,
  transactionPlanMutations,
} from "../data/transaction-plans.js";
import { buildSemesterCopyPlan } from "./copy-plan.js";
import { normalizeSemesterEntity } from "./domain.js";
import {
  searchSemesterHistory,
  selectCurrentSemester,
  selectCurrentSemesterData,
  selectSemesterData,
  selectSemesterSummaries,
} from "./selectors.js";

const SEMESTER_FIELDS = Object.freeze([
  "name",
  "academic_year",
  "term",
  "start_date",
  "end_date",
  "is_active",
  "archived_at",
]);

function text(value) {
  return String(value ?? "").trim();
}

function assertRepository(repository) {
  if (
    !repository?.accountId
    || typeof repository.get !== "function"
    || typeof repository.list !== "function"
    || typeof repository.mutateBatch !== "function"
    || typeof repository.snapshot !== "function"
  ) {
    throw new TypeError("An initialized Flowday repository is required");
  }
}

function operationId(value) {
  const normalized = text(value);
  if (!normalized) throw new TypeError("operationId is required");
  return normalized.slice(0, 200);
}

function mutationId(action, operation, entityId) {
  return stablePlanId("flowday-semester-mutation-v1", action, operation, entityId);
}

function persistedValue(entity, clientMutationId) {
  const value = structuredClone(entity);
  delete value._accountId;
  delete value._entityType;
  delete value._key;
  value.client_mutation_id = clientMutationId;
  return value;
}

function plan(action, operations, targetId) {
  return Object.freeze({
    id: stablePlanId("flowday-semester-plan-v1", action, targetId, operations[0]?.value?.client_mutation_id),
    status: "ready",
    targetThingId: targetId,
    operations: Object.freeze(operations.map(Object.freeze)),
  });
}

function operation(action, entityType, value) {
  return {
    action,
    entityType,
    id: value.id,
    value: Object.freeze(value),
  };
}

function sameFields(left, right, fields) {
  return fields.every((field) => JSON.stringify(left?.[field] ?? null) === JSON.stringify(right?.[field] ?? null));
}

function alreadyApplied(repository, transactionPlan) {
  const matches = transactionPlan.operations.map((item) => {
    const existing = repository.get(item.entityType, item.id, { includeDeleted: true });
    return existing?.client_mutation_id === item.value.client_mutation_id;
  });
  if (matches.every(Boolean)) return true;
  if (matches.some(Boolean)) {
    throw new Error("偵測到不完整的學期操作，已停止以避免重複或覆蓋資料");
  }
  return false;
}

async function execute(repository, transactionPlan) {
  if (alreadyApplied(repository, transactionPlan)) {
    return Object.freeze({
      ok: true,
      duplicate: true,
      targetSemesterId: transactionPlan.targetSemesterId ?? transactionPlan.targetThingId,
      entities: Object.freeze([]),
    });
  }
  transactionPlanMutations(repository, transactionPlan);
  const result = await executeTransactionPlan(repository, transactionPlan);
  return Object.freeze({
    ...result,
    targetSemesterId: transactionPlan.targetSemesterId ?? transactionPlan.targetThingId,
  });
}

export function createSemesterService(repository, {
  idFactory = () => crypto.randomUUID(),
  now = () => new Date().toISOString(),
} = {}) {
  assertRepository(repository);

  const ensureSemester = (id, { includeDeleted = false } = {}) => {
    const semester = repository.get("semesters", id, { includeDeleted });
    if (!semester) throw new Error(includeDeleted ? "找不到這筆學期資料" : "學期不存在");
    if (semester.user_id && semester.user_id !== repository.accountId) {
      throw new Error("學期不屬於目前帳號");
    }
    return semester;
  };

  const saveSemester = async (input, { operationId: requestedOperationId } = {}) => {
    const requestId = operationId(requestedOperationId);
    const existing = input?.id
      ? repository.get("semesters", input.id, { includeDeleted: true })
      : null;
    const value = normalizeSemesterEntity(input, {
      accountId: repository.accountId,
      existing: existing ?? {},
      now: now(),
      idFactory,
    });
    if (existing?.deleted_at) throw new Error("已刪除的學期必須先恢復才能編輯");
    if (existing && sameFields(existing, value, SEMESTER_FIELDS)) {
      return Object.freeze({ ok: true, duplicate: true, entity: structuredClone(existing) });
    }
    const clientMutationId = mutationId("save", requestId, value.id);
    const result = await execute(repository, plan("save", [operation(
      "upsert",
      "semesters",
      persistedValue(value, clientMutationId),
    )], value.id));
    return Object.freeze({ ...result, entity: result.entities[0] ?? existing ?? value });
  };

  const setCurrent = async (semesterId, { operationId: requestedOperationId } = {}) => {
    const requestId = operationId(requestedOperationId);
    const target = ensureSemester(semesterId);
    const active = repository.list("semesters").filter((row) => row.is_active);
    if (
      target.is_active
      && !target.archived_at
      && active.length === 1
      && active[0].id === target.id
    ) {
      return Object.freeze({ ok: true, duplicate: true, entity: target });
    }
    const changedAt = now();
    const changed = [target, ...active.filter((row) => row.id !== target.id)];
    const operations = changed.map((row) => {
      const isTarget = row.id === target.id;
      const value = {
        ...row,
        is_active: isTarget,
        archived_at: isTarget ? null : changedAt,
        updated_at: changedAt,
        client_mutation_id: mutationId("set-current", requestId, row.id),
      };
      return operation("upsert", "semesters", persistedValue(value, value.client_mutation_id));
    });
    const result = await execute(repository, plan("set-current", operations, target.id));
    return Object.freeze({ ...result, entity: repository.get("semesters", target.id) });
  };

  const archiveSemester = async (semesterId, { operationId: requestedOperationId } = {}) => {
    const requestId = operationId(requestedOperationId);
    const existing = ensureSemester(semesterId);
    if (!existing.is_active && existing.archived_at) {
      return Object.freeze({ ok: true, duplicate: true, entity: existing });
    }
    const clientMutationId = mutationId("archive", requestId, existing.id);
    const archivedAt = now();
    const value = persistedValue({
      ...existing,
      is_active: false,
      archived_at: archivedAt,
      updated_at: archivedAt,
    }, clientMutationId);
    const result = await execute(repository, plan("archive", [
      operation("upsert", "semesters", value),
    ], existing.id));
    return Object.freeze({ ...result, entity: result.entities[0] ?? existing });
  };

  const trashSemester = async (semesterId, { operationId: requestedOperationId } = {}) => {
    const requestId = operationId(requestedOperationId);
    const existing = ensureSemester(semesterId, { includeDeleted: true });
    if (existing.deleted_at) return Object.freeze({ ok: true, duplicate: true, entity: existing });
    if (existing.is_active) throw new Error("目前學期必須先封存，才能移至回收桶");
    const clientMutationId = mutationId("trash", requestId, existing.id);
    const value = persistedValue({ ...existing, updated_at: now() }, clientMutationId);
    const result = await execute(repository, plan("trash", [
      operation("delete", "semesters", value),
    ], existing.id));
    return Object.freeze({ ...result, entity: result.entities[0] ?? existing });
  };

  const restoreSemester = async (semesterId, { operationId: requestedOperationId } = {}) => {
    const requestId = operationId(requestedOperationId);
    const existing = ensureSemester(semesterId, { includeDeleted: true });
    if (!existing.deleted_at) return Object.freeze({ ok: true, duplicate: true, entity: existing });
    const clientMutationId = mutationId("restore", requestId, existing.id);
    const value = persistedValue({
      ...existing,
      deleted_at: null,
      is_active: false,
      archived_at: existing.archived_at ?? null,
      updated_at: now(),
    }, clientMutationId);
    const result = await execute(repository, plan("restore", [
      operation("upsert", "semesters", value),
    ], existing.id));
    return Object.freeze({ ...result, entity: result.entities[0] ?? value });
  };

  const previewCopy = ({ sourceSemesterId, targetSemester, operationId: requestedOperationId }) => {
    const requestId = operationId(requestedOperationId);
    const transactionPlan = buildSemesterCopyPlan({
      sourceSemester: ensureSemester(sourceSemesterId),
      targetSemester,
      courses: repository.list("courses"),
      scheduleRules: repository.list("course_schedule_rules"),
      accountId: repository.accountId,
      operationId: requestId,
      now: now(),
    });
    const colliding = transactionPlan.operations.find((item) => {
      const existing = repository.get(item.entityType, item.id, { includeDeleted: true });
      return existing && existing.client_mutation_id !== item.value.client_mutation_id;
    });
    if (colliding) {
      throw new Error("複製目標已存在其他資料，已停止以避免覆蓋");
    }
    return transactionPlan;
  };

  const copySemester = async (input) => execute(repository, previewCopy(input));

  const snapshot = () => repository.snapshot();
  return Object.freeze({
    list: (options) => selectSemesterSummaries(snapshot(), options),
    current: (options) => selectCurrentSemester(snapshot(), options),
    currentData: (options) => selectCurrentSemesterData(snapshot(), options),
    data: (semesterId, options) => selectSemesterData(snapshot(), semesterId, options),
    searchHistory: (query) => searchSemesterHistory(snapshot(), query),
    saveSemester,
    setCurrent,
    archiveSemester,
    trashSemester,
    restoreSemester,
    previewCopy,
    copySemester,
  });
}
