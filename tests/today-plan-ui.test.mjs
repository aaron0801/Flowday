import test from "node:test";
import assert from "node:assert/strict";
import { createAgendaItemViewModel } from "../js/agenda/model.js";
import { isKnownHash } from "../js/route-definitions.js";
import {
  renderTodayPlan,
  todayPlanMarkup,
  todayPlanViewModel,
} from "../js/views/today-plan.js";

const reference = new Date(2026, 6, 29, 12);

test("今天計畫分開固定時間與彈性事項並計算可用空檔", () => {
  const model = todayPlanViewModel({
    reference,
    items: [createAgendaItemViewModel({
      id: "task-today",
      sourceId: "task-today",
      sourceType: "assignment-task",
      title: "完成草圖",
      startDate: "2026-07-29",
      route: "/assignments/assignment-a",
      metadata: {
        assignmentId: "assignment-a",
        estimatedMinutes: 60,
        planOrder: 0,
      },
    })],
    timetableEntries: [{
      id: "course-a",
      title: "基礎設計",
      weekday: 3,
      startTime: "10:00",
      endTime: "12:00",
    }],
    assignments: [],
  });
  assert.equal(model.fixedItems.length, 1);
  assert.equal(model.flexibleItems.length, 1);
  assert.equal(model.workload.estimatedMinutes, 60);
  assert.equal(model.freeWindows.some((window) => window.startTime === "08:00"), true);
  const markup = todayPlanMarkup(model);
  assert.match(markup, /完成草圖/);
  assert.match(markup, /data-plan-tomorrow/);
  assert.match(markup, /data-plan-settings="assignment-task:task-today"/);
  assert.match(markup, /預計開始時間/);
  assert.match(markup, /預估時長（分鐘）/);
  assert.match(markup, /aria-label="將 完成草圖 上移"/);
  assert.doesNotMatch(markup, /專注計時|#\/focus/);
  const renderer = String(renderTodayPlan);
  assert.match(renderer, /updateTodayPlanTaskSettings/);
  assert.match(renderer, /moveTodayPlanTask/);
  assert.match(renderer, /aria-busy/);
});

test("空檔建議只使用可容納且尚未安排的正式子任務參照", () => {
  const model = todayPlanViewModel({
    reference,
    items: [],
    timetableEntries: [{
      id: "course-a",
      title: "英文",
      weekday: 3,
      startTime: "08:00",
      endTime: "20:00",
    }],
    assignments: [{
      id: "assignment-a",
      title: "英文簡報",
      priority: "高",
      subtasks: [{
        id: "task-a",
        title: "練習口說",
        done: false,
        scheduledDate: null,
        estimatedMinutes: 30,
      }],
    }],
  });
  assert.equal(model.recommendations.length, 1);
  assert.equal(model.recommendations[0].item.sourceId, "task-a");
  assert.match(todayPlanMarkup(model), /data-plan-add="assignment-task:task-a"/);
});

test("完全沒有今天事項時不會誤報仍有未估時工作", () => {
  const model = todayPlanViewModel({ reference, items: [], timetableEntries: [], assignments: [] });
  const markup = todayPlanMarkup(model);
  assert.match(markup, /0 項・今天尚未安排/);
  assert.match(markup, /可從作業加入今天/);
  assert.doesNotMatch(markup, /仍有未估時事項/);
});

test("今天計畫 route 實際註冊", () => {
  assert.equal(isKnownHash("#/today-plan"), true);
});
