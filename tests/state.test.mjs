import test from "node:test";
import assert from "node:assert/strict";
import {
  completeTask,
  createAssignment,
  createCourse,
  deleteAssignment,
  deleteCourse,
  getAssignment,
  getState,
  restoreDemoData,
  scheduleTask,
  selectCourseStats,
  selectTasksForDate,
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
