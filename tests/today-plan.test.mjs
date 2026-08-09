import assert from "node:assert/strict";
import test from "node:test";
import { createAgendaItemViewModel } from "../js/agenda/model.js";
import {
  createMoveToTomorrowPatch,
  createTodayPlanPatch,
  findFreeWindows,
  recommendForFreeWindow,
  selectTodayPlan,
  summarizeWorkload,
} from "../js/planning/today-plan.js";

const reference = new Date(2026, 6, 28, 9);

function item(id, overrides = {}) {
  return createAgendaItemViewModel({
    id,
    sourceId: id,
    sourceType: overrides.sourceType ?? "thing",
    title: id,
    startDate: overrides.startDate ?? "2026-07-28",
    startTime: overrides.startTime ?? "",
    endTime: overrides.endTime ?? "",
    dateRole: overrides.dateRole ?? "event",
    priority: overrides.priority ?? "normal",
    completed: overrides.completed ?? false,
    metadata: overrides.metadata ?? {},
  });
}

test("今天計畫只包含今天排定、今天截止與今天課程", () => {
  const result = selectTodayPlan([
    item("today"),
    item("tomorrow", { startDate: "2026-07-29" }),
    item("done", { completed: true }),
  ], { reference });
  assert.deepEqual(result.map((entry) => entry.sourceId), ["today"]);
});

test("加入今天只產生 canonical mutation patch，不修改來源資料", () => {
  const source = item("task", { sourceType: "assignment-task" });
  const patch = createTodayPlanPatch(source, {
    reference,
    plannedStartTime: "14:00",
    estimatedDuration: 45,
  });
  assert.equal(patch.entityType, "item_blocks");
  assert.equal(patch.changes.scheduled_date, "2026-07-28");
  assert.equal(patch.changes.estimated_minutes, 45);
  assert.equal(patch.changes.plan_order, 0);
  assert.equal("sort_order" in patch.changes, false);
  assert.equal(source.metadata.estimated_minutes, undefined);
});

test("延到明天使用本地日期且跨月底不偏移", () => {
  const patch = createMoveToTomorrowPatch(item("assignment"), {
    reference: new Date(2026, 6, 31, 23, 59),
  });
  assert.equal(patch.changes.start_date, "2026-08-01");
});

test("工作量分級不會把未知時長當成零分鐘的已完成工作", () => {
  const summary = summarizeWorkload([
    item("known", { metadata: { estimatedMinutes: 360 } }),
    item("unknown"),
  ]);
  assert.equal(summary.estimatedMinutes, 360);
  assert.equal(summary.unknownCount, 1);
  assert.equal(summary.load, "heavy");
});

test("空堂計算會合併重疊課程並提供可容納的作業", () => {
  const busy = [
    item("class-a", { startTime: "09:00", endTime: "10:00" }),
    item("class-b", { startTime: "09:30", endTime: "11:00" }),
    item("class-c", { startTime: "13:00", endTime: "15:00" }),
  ];
  const windows = findFreeWindows(busy, {
    dayStart: "08:00",
    dayEnd: "17:00",
    minimumMinutes: 60,
  });
  assert.deepEqual(windows, [
    { startTime: "08:00", endTime: "09:00", durationMinutes: 60 },
    { startTime: "11:00", endTime: "13:00", durationMinutes: 120 },
    { startTime: "15:00", endTime: "17:00", durationMinutes: 120 },
  ]);
  const candidates = [
    item("large", { priority: "high", metadata: { estimatedMinutes: 180 } }),
    item("fit", { priority: "high", metadata: { estimatedMinutes: 90 } }),
    item("small", { metadata: { estimatedMinutes: 30 } }),
  ];
  assert.deepEqual(
    recommendForFreeWindow(candidates, windows[1]).map((entry) => entry.sourceId),
    ["fit", "small"],
  );
});
