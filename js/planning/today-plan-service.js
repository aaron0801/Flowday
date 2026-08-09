const CLOCK_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const MAX_ESTIMATED_MINUTES = 24 * 60;
const DIRECTIONS = new Set(["up", "down"]);

export class TodayPlanValidationError extends Error {
  constructor(message, field = "") {
    super(message);
    this.name = "TodayPlanValidationError";
    this.field = field;
  }
}

function requireRepository(repository) {
  if (!repository?.get || !repository?.mutateBatch) {
    throw new TypeError("An initialized Flowday repository is required");
  }
  return repository;
}

function normalizedTime(value) {
  const time = String(value ?? "").trim();
  if (!time) return null;
  if (!CLOCK_PATTERN.test(time)) {
    throw new TodayPlanValidationError("預計時間必須使用 24 小時制 HH:mm", "plannedStartTime");
  }
  return time;
}

function normalizedDuration(value) {
  if (value == null || String(value).trim() === "") return null;
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes)
    || minutes < 1 || minutes > MAX_ESTIMATED_MINUTES) {
    throw new TodayPlanValidationError("預估時長必須是 1 至 1440 分鐘的整數", "estimatedMinutes");
  }
  return minutes;
}

function taskBlock(repository, taskId, assignmentId = "") {
  const task = repository.get("item_blocks", taskId);
  if (!task || task.block_type !== "task") {
    throw new TodayPlanValidationError("找不到要調整的今天事項");
  }
  if (assignmentId && task.thing_id !== assignmentId) {
    throw new TodayPlanValidationError("今天事項與原作業不一致");
  }
  if (!task.scheduled_date) {
    throw new TodayPlanValidationError("這個事項尚未加入今天計畫");
  }
  return task;
}

function mutation(task, changes) {
  return Object.freeze({
    entityType: "item_blocks",
    operation: "upsert",
    baseRevision: Number(task.revision) || 0,
    entity: Object.freeze({ ...task, ...changes }),
  });
}

export function buildTodayPlanTaskSettingsMutation(repository, {
  assignmentId = "",
  taskId,
  plannedStartTime = null,
  estimatedMinutes = null,
} = {}) {
  requireRepository(repository);
  const task = taskBlock(repository, taskId, assignmentId);
  return mutation(task, {
    planned_start_time: normalizedTime(plannedStartTime),
    estimated_minutes: normalizedDuration(estimatedMinutes),
  });
}

export async function updateTodayPlanTaskSettings(repository, input = {}) {
  const planned = buildTodayPlanTaskSettingsMutation(repository, input);
  const [entity] = await repository.mutateBatch([planned]);
  return Object.freeze({ ok: true, entity });
}

export function buildTodayPlanMoveMutations(repository, {
  taskIds = [],
  taskId,
  direction,
} = {}) {
  requireRepository(repository);
  if (!DIRECTIONS.has(direction)) {
    throw new TodayPlanValidationError("不支援的今天計畫排序方向");
  }
  const ids = taskIds.map((id) => String(id ?? "").trim()).filter(Boolean);
  if (new Set(ids).size !== ids.length) {
    throw new TodayPlanValidationError("今天計畫包含重複事項，無法安全排序");
  }
  const currentIndex = ids.indexOf(String(taskId ?? ""));
  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (currentIndex < 0) {
    throw new TodayPlanValidationError("找不到要排序的今天事項");
  }
  if (targetIndex < 0 || targetIndex >= ids.length) return Object.freeze([]);

  const ordered = [...ids];
  [ordered[currentIndex], ordered[targetIndex]] = [ordered[targetIndex], ordered[currentIndex]];
  const rows = ordered.map((id) => taskBlock(repository, id));
  const scheduledDates = new Set(rows.map((task) => task.scheduled_date));
  if (scheduledDates.size !== 1) {
    throw new TodayPlanValidationError("只能排序同一天的事項");
  }
  return Object.freeze(rows.map((task, index) => mutation(task, { plan_order: index })));
}

export async function moveTodayPlanTask(repository, input = {}) {
  const mutations = buildTodayPlanMoveMutations(repository, input);
  if (!mutations.length) return Object.freeze({ ok: true, moved: false, entities: [] });
  const entities = await repository.mutateBatch(mutations);
  return Object.freeze({ ok: true, moved: true, entities: Object.freeze(entities) });
}
