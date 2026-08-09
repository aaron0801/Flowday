import assert from "node:assert/strict";
import test from "node:test";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

import { ENVIRONMENTS } from "../js/config/environments.js";

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    clear: () => storage.clear(),
    getItem: (key) => storage.get(String(key)) ?? null,
    removeItem: (key) => storage.delete(String(key)),
    setItem: (key, value) => storage.set(String(key), String(value)),
  },
});

const {
  createAssignment,
  unscheduleTask,
  updateTodayPlanTaskSettings,
} = await import("../js/data/durable-actions.js");
const {
  initializeFlowdayRuntime,
} = await import("../js/platform/runtime.js");
const { getAssignment } = await import("../js/state.js");

test("今天計畫設定經真實 IndexedDB transaction 後由 canonical projection 立即更新", async () => {
  const runtime = await initializeFlowdayRuntime({
    config: {
      ...ENVIRONMENTS.local,
      appId: `flowday-today-plan-${crypto.randomUUID()}`,
    },
  });
  const assignmentId = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    title: "今天計畫測試",
    subtasks: [{
      id: taskId,
      title: "排版",
      scheduledDate: "2026-08-03",
      done: false,
    }],
    deliverables: [],
  });

  await updateTodayPlanTaskSettings(assignmentId, taskId, {
    plannedStartTime: "13:20",
    estimatedMinutes: "80",
  });
  const canonical = runtime.repository.get("item_blocks", taskId);
  assert.equal(canonical.planned_start_time, "13:20");
  assert.equal(canonical.estimated_minutes, 80);
  assert.equal(getAssignment(assignmentId).subtasks[0].plannedStartTime, "13:20");
  assert.equal(getAssignment(assignmentId).subtasks[0].estimatedMinutes, 80);

  await unscheduleTask(assignmentId, taskId);
  const removed = runtime.repository.get("item_blocks", taskId);
  assert.equal(removed.scheduled_date, null);
  assert.equal(removed.planned_start_time, null);
  assert.equal(removed.plan_order, null);
});
