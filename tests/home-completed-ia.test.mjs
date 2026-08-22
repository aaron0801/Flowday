import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

globalThis.window ??= { location: { hash: "#/" } };

const {
  completedAssignmentsResultsMarkup,
  completedAssignmentsViewModel,
} = await import("../js/views/completed-assignments.js");

const courses = [
  { id: "course-design", name: "家具設計", color: "blue" },
  { id: "course-english", name: "英文", color: "green" },
];

const assignments = [
  {
    id: "older",
    courseId: "course-design",
    title: "期末模型",
    completedAt: "2026-07-20T12:00:00",
    dueAt: "2026-07-21T23:59:00",
  },
  {
    id: "newer",
    courseId: "course-english",
    title: "飲料分類簡報",
    completedAt: "2026-07-25T12:00:00",
    dueAt: "2026-07-24T23:59:00",
  },
];

test("已完成作業可依完成日期穩定排序", () => {
  const newest = completedAssignmentsViewModel({ assignments, courses });
  assert.deepEqual(newest.visible.map((item) => item.id), ["newer", "older"]);

  const oldest = completedAssignmentsViewModel({
    assignments,
    courses,
    sortMode: "oldest",
  });
  assert.deepEqual(oldest.visible.map((item) => item.id), ["older", "newer"]);
});

test("搜尋與課程篩選互相獨立，且支援以課程名稱搜尋", () => {
  const byCourseName = completedAssignmentsViewModel({
    assignments,
    courses,
    searchQuery: " 家具設計 ",
  });
  assert.deepEqual(byCourseName.visible.map((item) => item.id), ["older"]);
  assert.equal(byCourseName.hasFilter, true);

  const byCourseFilter = completedAssignmentsViewModel({
    assignments,
    courses,
    courseId: "course-english",
  });
  assert.deepEqual(byCourseFilter.visible.map((item) => item.id), ["newer"]);
  assert.equal(byCourseFilter.courseLabel, "英文");
});

test("已完成作業結果安全轉義使用者文字並保留三個既有操作", () => {
  const model = completedAssignmentsViewModel({
    assignments: [{
      ...assignments[0],
      title: "<script>bad()</script>",
    }],
    courses,
  });
  const markup = completedAssignmentsResultsMarkup(model, courses);
  assert.doesNotMatch(markup, /<script>/);
  assert.match(markup, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(markup, /data-completed-view/);
  assert.match(markup, /data-completed-reopen/);
  assert.match(markup, /data-completed-delete/);
});

test("首頁直接提供搜尋快速切換入口，Focus 與今天空狀態使用精簡提示", async () => {
  const source = await readFile(new URL("../js/views/home.js", import.meta.url), "utf8");
  assert.match(source, /openCommandCenter/);
  assert.match(source, /data-action="open-command-center"/);
  assert.match(source, /搜尋或快速切換/);
  assert.match(source, /function renderCompactPrompt/);
  assert.match(source, /action: "view-today-plan"/);
});

test("已完成搜尋保留同一輸入節點並處理中文 IME", async () => {
  const source = await readFile(
    new URL("../js/views/completed-assignments.js", import.meta.url),
    "utf8",
  );
  assert.match(source, /compositionstart/);
  assert.match(source, /compositionupdate/);
  assert.match(source, /compositionend/);
  assert.match(source, /setHTML\(results, completedAssignmentsResultsMarkup/);
  assert.doesNotMatch(source, /input\.addEventListener\("input"[\s\S]{0,400}renderCompletedAssignments/);
});

test("首頁入口與已完成篩選控制符合 iPhone 44px 觸控範圍", async () => {
  const css = await readFile(new URL("../css/pages.css", import.meta.url), "utf8");
  assert.match(css, /\.home-command-entry[\s\S]*min-height: var\(--touch-target\)/);
  assert.match(css, /\.home-compact-prompt[\s\S]*min-height: var\(--touch-target\)/);
  assert.match(css, /\.home-quick-actions a,[\s\S]*min-height: var\(--touch-target\)/);
  assert.match(css, /\.completed-control-button[\s\S]*min-height: var\(--touch-target\)/);
  assert.match(css, /\.completed-search-control input[\s\S]*font-size: max\(1rem, 16px\)/);
});

test("首頁以統一 Agenda 呈現今日行程並提供不重複的快速操作", async () => {
  const source = await readFile(new URL("../js/views/home.js", import.meta.url), "utf8");
  assert.match(source, /const allTodayAgenda = dashboard\.sections\.today/);
  assert.match(source, /data-action="view-today-agenda"/);
  assert.match(source, /updateAgendaRouteState\("week"/);
  assert.match(source, /<h3>今日行程<\/h3>/);
  assert.match(source, /data-action="quick-add"/);
  assert.doesNotMatch(source, /href="#\/quick-paste"/);
  assert.match(source, /href="#\/inbox"/);
  assert.match(source, /href="#\/today-plan"/);
  assert.match(source, /本週最忙/);
});
