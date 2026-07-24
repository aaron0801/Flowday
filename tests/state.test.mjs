import test from "node:test";
import assert from "node:assert/strict";
import {
  completeTask,
  completeAssignment,
  createAssignment,
  createCourse,
  deleteAssignment,
  deleteCourse,
  getAssignment,
  getState,
  restoreDemoData,
  reopenAssignment,
  scheduleTask,
  selectCompletedAssignments,
  selectCourseStats,
  selectSortedCourses,
  selectTasksForDate,
  setNextTask,
  toggleCoursePin,
  toggleDelivery,
  undoTask,
} from "../js/state.js";

test.afterEach(() => {
  restoreDemoData();
});

test("安排到指定日期後由中央 selector 立即取得", () => {
  const assignment = getState().assignments[0];
  const task = assignment.subtasks.find((item) => !item.done);
  scheduleTask(assignment.id, task.id, "2030-01-02");
  const scheduled = selectTasksForDate("2030-01-02");
  assert.equal(scheduled.some((item) => item.id === task.id), true);
});

test("完成與復原任務會同步作業進度與課程統計", () => {
  const assignment = getState().assignments[0];
  const task = assignment.subtasks.find((item) => !item.done);
  const before = assignment.progress;
  completeTask(assignment.id, task.id);
  const completed = getAssignment(assignment.id);
  assert.ok(completed.progress > before);
  assert.equal(selectCourseStats(assignment.courseId).assignments[0].progress, completed.progress);
  undoTask(assignment.id, task.id);
  assert.equal(getAssignment(assignment.id).progress, before);
});

test("快速連續建立同一份作業不會重複提交", () => {
  const courseId = getState().courses[0].id;
  const values = {
    title: "防重複測試",
    courseId,
    dueDate: "2030-01-02",
    dueTime: "23:59",
  };
  const first = createAssignment(values);
  const second = createAssignment(values);
  assert.equal(first, second);
  assert.equal(getState().assignments.filter((item) => item.title === values.title).length, 1);
});

test("刪除作業會連帶移除子任務與交付項目", () => {
  const assignment = getState().assignments[0];
  const taskIds = new Set(assignment.subtasks.map((item) => item.id));
  deleteAssignment(assignment.id);
  assert.equal(getAssignment(assignment.id), null);
  assert.equal(getState().tasks.some((task) => taskIds.has(task.id)), false);
  assert.equal(getState().deliverables.some((item) => item.assignmentId === assignment.id), false);
});

test("仍有作業的課程無法刪除，空課程可以刪除", () => {
  const usedCourse = getState().courses[0];
  assert.equal(deleteCourse(usedCourse.id).ok, false);
  const emptyCourse = createCourse({ name: "測試空課程", teacher: "測試", color: "gray" });
  assert.equal(deleteCourse(emptyCourse).ok, true);
});

test("快速貼上建立後保留原文、Parser 版本、來源與下一步引用", () => {
  const courseId = getState().courses[0].id;
  const id = createAssignment({
    title: "Parser 中繼資料測試",
    courseId,
    dueDate: "2030-01-02",
    dueTime: "23:59",
    subtasks: [
      { id: "parsed-task-one", title: "完成模型" },
      { id: "parsed-task-two", title: "拍攝作品" },
    ],
    nextTaskId: "parsed-task-two",
    originalAnnouncement: "老師公告原文",
    parserVersion: "1.3.0",
    parsedAt: "2026-07-25T00:00:00.000Z",
    sourceSegments: [{ sourceText: "老師公告原文" }],
    parserWarnings: [{ code: "missing-course", message: "測試提醒" }],
  });
  const assignment = getAssignment(id);
  assert.equal(assignment.nextStepId, "parsed-task-two");
  assert.equal(assignment.originalAnnouncement, "老師公告原文");
  assert.equal(assignment.parserVersion, "1.3.0");
  assert.equal(assignment.sourceSegments.length, 1);
  assert.equal(assignment.parserWarnings[0].code, "missing-course");
});

test("沒有可勾選項目時進度為未設定", () => {
  const courseId = getState().courses[0].id;
  const id = createAssignment({
    title: "沒有項目的作業",
    courseId,
    dueDate: "2030-01-02",
    dueTime: "23:59",
  });
  const assignment = getAssignment(id);
  assert.equal(assignment.progress, null);
  assert.equal(assignment.status, "未開始");
});

test("下一步、安排或完成任一項都會把狀態推導為進行中", () => {
  const courseId = getState().courses[0].id;
  const create = (title) => createAssignment({
    title,
    courseId,
    dueDate: "2030-01-02",
    dueTime: "23:59",
    subtasks: [{ id: `${title}-task`, title: "執行步驟" }],
  });
  const nextId = create("設定下一步");
  setNextTask(nextId, "設定下一步-task");
  assert.equal(getAssignment(nextId).status, "進行中");

  const scheduledId = create("安排日期");
  scheduleTask(scheduledId, "安排日期-task", "2030-01-01");
  assert.equal(getAssignment(scheduledId).status, "進行中");

  const doneId = createAssignment({
    title: "完成交付",
    courseId,
    dueDate: "2030-01-02",
    deliverables: [{ id: "done-delivery", title: "PDF" }],
  });
  toggleDelivery(doneId, "done-delivery", true);
  assert.equal(getAssignment(doneId).status, "進行中");
});

test("100% 不會自動完成，只有明確完成後才進已完成頁", () => {
  const courseId = getState().courses[0].id;
  const id = createAssignment({
    title: "明確完成測試",
    courseId,
    dueDate: "2030-01-02",
    subtasks: [{ id: "finish-task", title: "完成唯一項目" }],
  });
  completeTask(id, "finish-task");
  assert.equal(getAssignment(id).actualProgress, 100);
  assert.equal(getAssignment(id).status, "進行中");
  assert.equal(selectCompletedAssignments().some((item) => item.id === id), false);
  completeAssignment(id);
  assert.equal(getAssignment(id).status, "已完成");
  assert.ok(getAssignment(id).completedAt);
  assert.equal(selectCompletedAssignments()[0].id, id);
  reopenAssignment(id);
  assert.equal(getAssignment(id).completedAt, null);
  assert.equal(getAssignment(id).status, "進行中");
  assert.equal(getAssignment(id).progress, 100);
});

test("課程置頂永遠先於目前排序且偏好立即更新", () => {
  const lastCourse = getState().courses.at(-1);
  toggleCoursePin(lastCourse.id);
  const sorted = selectSortedCourses("課程名稱");
  assert.equal(sorted[0].id, lastCourse.id);
  assert.equal(sorted[0].pinned, true);
  assert.ok(getState().preferences.pinnedCourseIds.includes(lastCourse.id));
});
