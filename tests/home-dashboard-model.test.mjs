import assert from "node:assert/strict";
import test from "node:test";
import { createAgendaItemViewModel } from "../js/agenda/model.js";
import { buildHomeDashboard } from "../js/home/dashboard-model.js";

const reference = new Date(2026, 6, 28, 9);

function item(id, overrides = {}) {
  return createAgendaItemViewModel({
    id,
    sourceId: id,
    sourceType: "thing",
    title: overrides.title ?? id,
    startDate: overrides.startDate ?? "2026-07-28",
    endDate: overrides.endDate,
    startTime: overrides.startTime ?? "",
    dateRole: overrides.dateRole ?? "event",
    category: overrides.type ?? "personal-event",
    categoryLabel: overrides.typeLabel ?? "行程",
    priority: overrides.priority ?? "normal",
    completed: overrides.completed ?? false,
    actionable: overrides.actionable ?? true,
    metadata: {
      thingType: overrides.type ?? "personal-event",
    },
  });
}

test("首頁摘要只根據真實 Agenda 資料，不顯示虛構數量", () => {
  const dashboard = buildHomeDashboard([
    item("class", { type: "course-session", startTime: "10:00" }),
    item("assignment", {
      type: "assignment",
      dateRole: "due",
      title: "品牌草圖",
      priority: "high",
    }),
  ], { reference });

  assert.equal(dashboard.summary.courseCount, 1);
  assert.equal(dashboard.summary.pendingTodayCount, 2);
  assert.match(dashboard.assistant, /今天有 1 堂課/);
  assert.match(dashboard.assistant, /品牌草圖/);
});

test("首頁最重要排序為逾期、今天截止、即將課程、明天截止", () => {
  const dashboard = buildHomeDashboard([
    item("tomorrow", {
      type: "assignment",
      dateRole: "due",
      startDate: "2026-07-29",
    }),
    item("today", {
      type: "assignment",
      dateRole: "due",
      startDate: "2026-07-28",
    }),
    item("overdue", {
      type: "assignment",
      dateRole: "due",
      startDate: "2026-07-27",
    }),
  ], { reference });

  assert.equal(dashboard.focus.sourceId, "overdue");
  assert.equal(dashboard.sections.overdue.length, 1);
});

test("空區塊不進入 visibleSections，也不建立大型空狀態", () => {
  const dashboard = buildHomeDashboard([], { reference });
  assert.deepEqual(dashboard.visibleSections, []);
  assert.equal(dashboard.assistant, "今天目前沒有必須處理的事項。");
});

test("校務提醒最多三項，且優先顯示 critical 與 high", () => {
  const dashboard = buildHomeDashboard([
    item("normal", { type: "school-event", priority: "normal" }),
    item("low", { type: "school-event", priority: "low" }),
    item("high", { type: "school-event", priority: "high" }),
    item("critical", { type: "school-event", priority: "critical" }),
  ], { reference });

  assert.equal(dashboard.sections.schoolReminders.length, 3);
  assert.deepEqual(
    dashboard.sections.schoolReminders.slice(0, 2).map((entry) => entry.sourceId),
    ["critical", "high"],
  );
});

test("已完成內容不會出現在首頁任何主要區塊", () => {
  const dashboard = buildHomeDashboard([
    item("done", {
      type: "assignment",
      dateRole: "due",
      completed: true,
    }),
  ], { reference });

  assert.equal(dashboard.focus, null);
  assert.equal(dashboard.sections.today.length, 0);
  assert.equal(dashboard.sections.upcoming.length, 0);
  assert.equal(dashboard.sections.overdue.length, 0);
});

test("跨日事項會計入每天忙碌度，而不是只算開始日", () => {
  const dashboard = buildHomeDashboard([
    item("monday-range", {
      startDate: "2026-07-27",
      endDate: "2026-07-29",
    }),
    item("wednesday-a", { startDate: "2026-07-29" }),
    item("wednesday-b", { startDate: "2026-07-29" }),
  ], { reference });

  assert.equal(dashboard.summary.busiestDate, "2026-07-29");
  assert.equal(dashboard.summary.busiestCount, 3);
});
