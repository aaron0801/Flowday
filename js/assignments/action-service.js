import {
  AssignmentActionError,
  buildBatchAssignmentActionPlan,
} from "./action-domain.js";
import {
  executeTransactionPlan,
  transactionPlanMutations,
} from "../data/transaction-plans.js";
import { assignmentNotificationRuleSnapshot } from "../notifications/service.js";

const CHILD_QUERIES = Object.freeze([
  ["assignment_details", "detail"],
  ["item_blocks", "blocks"],
  ["item_links", "links"],
  ["thing_reminders", "reminders"],
]);

function assertRepository(repository) {
  if (!repository?.get || !repository?.list || !repository?.mutateBatch || !repository?.accountId) {
    throw new TypeError("An initialized Flowday repository is required");
  }
}

function rowsForThing(repository, entityType, thingId, { includeDeleted }) {
  return repository.list(entityType, { includeDeleted })
    .filter((row) => row.thing_id === thingId);
}

export function assignmentActionRecord(repository, assignmentId, {
  includeDeleted = false,
} = {}) {
  assertRepository(repository);
  const thing = repository.get("things", assignmentId, { includeDeleted });
  if (!thing) {
    throw new AssignmentActionError(
      "entity-missing",
      includeDeleted ? "回收桶中找不到這份作業" : "找不到這份作業",
      { assignmentId },
    );
  }
  if (thing.user_id !== repository.accountId) {
    throw new AssignmentActionError("account-mismatch", "作業不屬於目前帳號");
  }
  const record = { thing };
  CHILD_QUERIES.forEach(([entityType, key]) => {
    const rows = rowsForThing(repository, entityType, thing.id, { includeDeleted });
    record[key] = key === "detail" ? rows[0] ?? null : rows;
  });
  record.notifications = repository.list("notification_inbox", { includeDeleted: true })
    .filter((row) => (
      row.entity_id === thing.id
      && ["things", "assignments"].includes(row.entity_type)
      && row.notification_type === "deadline-reminder"
    ));
  record.notificationRule = assignmentNotificationRuleSnapshot(repository);
  return structuredClone(record);
}

function planAlreadyApplied(repository, plan) {
  if (plan.status === "duplicate") return true;
  const states = plan.operations.map((item) => {
    const existing = repository.get(item.entityType, item.id, { includeDeleted: true });
    return existing?.client_mutation_id === item.value.client_mutation_id;
  });
  if (states.every(Boolean)) return true;
  if (states.some(Boolean)) {
    throw new AssignmentActionError(
      "partial-operation",
      "偵測到不完整的先前操作，已停止以避免覆蓋資料",
      { planId: plan.id },
    );
  }
  return false;
}

export function planAssignmentAction(repository, {
  assignmentIds = [],
  action,
  operationId = crypto.randomUUID(),
  ...options
} = {}) {
  assertRepository(repository);
  const uniqueIds = [...new Set((Array.isArray(assignmentIds) ? assignmentIds : [assignmentIds])
    .map((id) => String(id ?? "").trim())
    .filter(Boolean))];
  const includeDeleted = action === "restore" || action === "trash";
  const records = uniqueIds.map((assignmentId) => assignmentActionRecord(
    repository,
    assignmentId,
    { includeDeleted },
  ));
  return buildBatchAssignmentActionPlan({
    ...options,
    records,
    action,
    accountId: repository.accountId,
    operationId,
  });
}

export async function executeAssignmentAction(repository, input = {}) {
  const plan = planAssignmentAction(repository, input);
  if (planAlreadyApplied(repository, plan)) {
    return Object.freeze({
      ok: true,
      duplicate: true,
      targetThingId: plan.targetThingId,
      targetThingIds: plan.targetThingIds,
      history: plan.history,
      entities: Object.freeze([]),
    });
  }
  // Validate before opening the single IndexedDB transaction. No local cache
  // is changed until repository.mutateBatch resolves successfully.
  transactionPlanMutations(repository, plan);
  const result = await executeTransactionPlan(repository, plan);
  return Object.freeze({
    ...result,
    targetThingIds: plan.targetThingIds,
    history: plan.history,
  });
}

export const executeBatchAssignmentAction = executeAssignmentAction;
