import test from "node:test";
import assert from "node:assert/strict";

import {
  buildEveningSummary,
  buildMorningSummary,
  buildWeeklySummary,
} from "../js/reminders/summaries.js";

const REFERENCE = new Date(2026, 7, 3, 8, 0, 0, 0); // Monday, local time.

function item(id, extra = {}) {
  return {
    id,
    title: extra.title ?? id,
    startDate: extra.startDate ?? "2026-08-03",
    startTime: extra.startTime ?? "09:00",
    category: extra.category ?? "personal-event",
    dateRole: extra.dateRole ?? "event",
    priority: extra.priority ?? "normal",
    completed: extra.completed ?? false,
    completedAt: extra.completedAt ?? null,
  };
}

test("早晨摘要只使用真實資料計算今日、逾期、課程與期限", () => {
  const summary = buildMorningSummary([
    item("class", { category: "course-session" }),
    item("deadline", { category: "assignment", dateRole: "due", startTime: "23:59" }),
    item("overdue", { category: "assignment", dateRole: "due", startDate: "2026-08-02" }),
    item("done", { completed: true }),
  ], { reference: REFERENCE });
  assert.deepEqual(summary.counts, {
    today: 2,
    overdue: 1,
    classes: 1,
    deadlines: 1,
  });
  assert.match(summary.headline, /另有 1 項已逾期/);
  assert.deepEqual(summary.sections.timeline.map((row) => row.id), ["class", "deadline"]);
});

test("晚間摘要分開今日完成、今日未完成與明日預覽", () => {
  const summary = buildEveningSummary([
    item("done-today", { completed: true, completedAt: "2026-08-03" }),
    item("done-before", { completed: true, completedAt: "2026-08-02" }),
    item("unfinished"),
    item("tomorrow", { startDate: "2026-08-04" }),
  ], { reference: new Date(2026, 7, 3, 20, 0) });
  assert.deepEqual(summary.counts, {
    completedToday: 1,
    unfinished: 1,
    tomorrow: 1,
  });
  assert.equal(summary.sections.completedToday[0].id, "done-today");
});

test("每週摘要使用本地週一到週日並辨識期限、考試、課程與校務", () => {
  const summary = buildWeeklySummary([
    item("assignment", { category: "assignment", dateRole: "due" }),
    item("exam", { category: "exam", startDate: "2026-08-05" }),
    item("class", { category: "timetable", startDate: "2026-08-05" }),
    item("school", { category: "school-event", startDate: "2026-08-06" }),
    item("outside", { startDate: "2026-08-10" }),
  ], { reference: REFERENCE });
  assert.equal(summary.startDate, "2026-08-03");
  assert.equal(summary.endDate, "2026-08-09");
  assert.deepEqual(summary.counts, {
    total: 4,
    pending: 4,
    completed: 0,
    deadlines: 2,
    exams: 1,
    classes: 1,
    schoolEvents: 1,
  });
  assert.equal(summary.busiestDay.date, "2026-08-05");
  assert.equal(summary.busiestDay.pending, 2);
});

test("空摘要不建立虛構工作量或提醒", () => {
  const morning = buildMorningSummary([], { reference: REFERENCE });
  const evening = buildEveningSummary([], { reference: REFERENCE });
  const weekly = buildWeeklySummary([], { reference: REFERENCE });
  assert.equal(morning.counts.today, 0);
  assert.equal(evening.counts.tomorrow, 0);
  assert.equal(weekly.counts.total, 0);
  assert.match(weekly.headline, /沒有待處理事項/);
});
