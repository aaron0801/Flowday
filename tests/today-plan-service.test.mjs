import assert from "node:assert/strict";
import test from "node:test";

import {
  TodayPlanValidationError,
  buildTodayPlanMoveMutations,
  buildTodayPlanTaskSettingsMutation,
  moveTodayPlanTask,
  updateTodayPlanTaskSettings,
} from "../js/planning/today-plan-service.js";

function task(id, overrides = {}) {
  return {
    id,
    user_id: "local-preview",
    thing_id: overrides.thing_id ?? "assignment-a",
    block_type: "task",
    content: overrides.content ?? id,
    completed: false,
    scheduled_date: overrides.scheduled_date ?? "2026-08-03",
    planned_start_time: overrides.planned_start_time ?? null,
    plan_order: overrides.plan_order ?? null,
    estimated_minutes: overrides.estimated_minutes ?? null,
    sort_order: overrides.sort_order ?? 0,
    revision: overrides.revision ?? 2,
    deleted_at: null,
  };
}

class FakeRepository {
  constructor(rows, { fail = false } = {}) {
    this.rows = new Map(rows.map((row) => [row.id, structuredClone(row)]));
    this.fail = fail;
    this.calls = [];
  }

  get(type, id) {
    assert.equal(type, "item_blocks");
    const row = this.rows.get(id);
    return row ? structuredClone(row) : null;
  }

  async mutateBatch(mutations) {
    this.calls.push(structuredClone(mutations));
    if (this.fail) throw new Error("模擬 IndexedDB transaction abort");
    mutations.forEach((mutation) => {
      this.rows.set(mutation.entity.id, structuredClone(mutation.entity));
    });
    return mutations.map((mutation) => structuredClone(mutation.entity));
  }
}

test("今天事項的預計時間與預估時長由單一 canonical mutation 更新", async () => {
  const repository = new FakeRepository([task("task-a", { sort_order: 7 })]);
  const result = await updateTodayPlanTaskSettings(repository, {
    assignmentId: "assignment-a",
    taskId: "task-a",
    plannedStartTime: "14:30",
    estimatedMinutes: "75",
  });
  assert.equal(result.ok, true);
  assert.equal(repository.calls.length, 1);
  assert.equal(repository.calls[0].length, 1);
  assert.equal(repository.get("item_blocks", "task-a").planned_start_time, "14:30");
  assert.equal(repository.get("item_blocks", "task-a").estimated_minutes, 75);
  assert.equal(repository.get("item_blocks", "task-a").sort_order, 7);
});

test("今天事項設定驗證失敗時不寫入 Repository", () => {
  const repository = new FakeRepository([task("task-a")]);
  assert.throws(() => buildTodayPlanTaskSettingsMutation(repository, {
    assignmentId: "assignment-a",
    taskId: "task-a",
    plannedStartTime: "25:10",
    estimatedMinutes: 60,
  }), (error) => (
    error instanceof TodayPlanValidationError
    && error.field === "plannedStartTime"
  ));
  assert.equal(repository.calls.length, 0);
});

test("Repository transaction 失敗時保留原本時間、時長與排序", async () => {
  const original = task("task-a", {
    planned_start_time: "10:00",
    estimated_minutes: 45,
    plan_order: 2,
  });
  const repository = new FakeRepository([original], { fail: true });
  await assert.rejects(() => updateTodayPlanTaskSettings(repository, {
    assignmentId: "assignment-a",
    taskId: "task-a",
    plannedStartTime: "15:00",
    estimatedMinutes: 120,
  }), /transaction abort/);
  assert.deepEqual(repository.get("item_blocks", "task-a"), original);
});

test("上移以單一 transaction 寫入獨立 plan_order，不改作業內 sort_order", async () => {
  const repository = new FakeRepository([
    task("task-a", { thing_id: "assignment-a", sort_order: 4, plan_order: 0 }),
    task("task-b", { thing_id: "assignment-b", sort_order: 1, plan_order: 1 }),
    task("task-c", { thing_id: "assignment-a", sort_order: 8, plan_order: 2 }),
  ]);
  const result = await moveTodayPlanTask(repository, {
    taskIds: ["task-a", "task-b", "task-c"],
    taskId: "task-c",
    direction: "up",
  });
  assert.equal(result.moved, true);
  assert.equal(repository.calls.length, 1);
  assert.equal(repository.calls[0].length, 3);
  assert.deepEqual(
    ["task-a", "task-c", "task-b"].map((id) => repository.get("item_blocks", id).plan_order),
    [0, 1, 2],
  );
  assert.equal(repository.get("item_blocks", "task-a").sort_order, 4);
  assert.equal(repository.get("item_blocks", "task-b").sort_order, 1);
  assert.equal(repository.get("item_blocks", "task-c").sort_order, 8);
});

test("跨日期或重複事項排序會在 transaction 前拒絕", () => {
  const repository = new FakeRepository([
    task("task-a"),
    task("task-b", { scheduled_date: "2026-08-04" }),
  ]);
  assert.throws(() => buildTodayPlanMoveMutations(repository, {
    taskIds: ["task-a", "task-b"],
    taskId: "task-b",
    direction: "up",
  }), /同一天/);
  assert.throws(() => buildTodayPlanMoveMutations(repository, {
    taskIds: ["task-a", "task-a"],
    taskId: "task-a",
    direction: "down",
  }), /重複事項/);
  assert.equal(repository.calls.length, 0);
});
