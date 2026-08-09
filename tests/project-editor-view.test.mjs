import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { normalizeProjectStructure } from "../js/projects/project-domain.js";
import { matchRoute, REQUIRED_ROUTE_NAMES } from "../js/route-definitions.js";

globalThis.window ??= {
  location: { hash: "#/", href: "http://localhost/#/" },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.history ??= { state: null };
const { projectEditorMarkup } = await import("../js/views/project-editor.js");

const accountId = "11111111-1111-4111-8111-111111111111";
const assignmentId = "10000000-0000-4000-8000-000000000001";
const stageId = "20000000-0000-4000-8000-000000000001";
const taskId = "30000000-0000-4000-8000-000000000001";

function structure() {
  return normalizeProjectStructure({
    projectThing: {
      id: assignmentId,
      user_id: accountId,
      title: "品牌設計專案",
      type: "assignment",
      status: "in-progress",
      priority: "high",
    },
    stages: [{ id: stageId, title: "資料蒐集", dueDate: "2026-08-10" }],
    tasks: [{
      id: taskId,
      title: "整理案例<script>",
      stageId,
      scheduledDate: "2026-08-02",
      dueDate: "2026-08-05",
      dueTime: "23:59",
      estimatedMinutes: 60,
      assignee: "小海",
    }],
  }, { accountId, now: "2026-08-01T00:00:00.000Z" });
}

test("專案規劃 route 為作業子頁且列入必要 route", () => {
  const route = matchRoute(`#/assignments/${assignmentId}/project`);
  assert.equal(route.name, "project-editor");
  assert.equal(route.id, assignmentId);
  assert.equal(REQUIRED_ROUTE_NAMES.includes("project-editor"), true);
});

test("專案編輯器顯示階段、日期、截止、估時、負責人與依賴", () => {
  const normalized = structure();
  const markup = projectEditorMarkup({
    assignment: { id: assignmentId, title: "品牌設計專案" },
    structure: normalized,
    draft: {
      stages: normalized.stages.map((stage) => ({
        id: stage.thing.id,
        title: stage.thing.title,
        dueDate: stage.thing.due_date ?? "",
        estimatedMinutes: stage.detail.estimated_minutes ?? "",
        dependencyIds: [...stage.detail.dependency_ids],
      })),
      tasks: normalized.tasks.map((task) => ({
        id: task.id,
        title: task.content,
        completed: task.completed,
        stageId: task.stage_id,
        scheduledDate: task.scheduled_date,
        dueDate: task.due_date,
        dueTime: task.due_time,
        estimatedMinutes: task.estimated_minutes,
        actualMinutes: task.actual_minutes ?? "",
        assignee: task.assignee,
        dependencyIds: [...task.dependency_ids],
      })),
    },
  });
  assert.match(markup, /專案階段/);
  assert.match(markup, /安排日期/);
  assert.match(markup, /截止日期/);
  assert.match(markup, /預估分鐘/);
  assert.match(markup, /負責人/);
  assert.match(markup, /前置子任務/);
  assert.doesNotMatch(markup, /<script>/);
});

test("專案畫面沿用 token 並在手機回退單欄日期輸入", async () => {
  const css = await readFile(new URL("../css/pages.css", import.meta.url), "utf8");
  assert.match(css, /\.project-date-grid/);
  assert.match(css, /var\(--touch-target\)/);
  assert.match(css, /max-width: 31rem/);
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\)/);
});
