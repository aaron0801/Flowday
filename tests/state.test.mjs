import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAssignmentAdvancedFilters,
  clearAllData,
  completeTask,
  completeAssignment,
  consumeAssignmentFilterRestoreNotice,
  createAssignment,
  createCourse,
  deleteAssignment,
  deleteCourse,
  getAssignment,
  getState,
  hydrateDurableState,
  prepareAssignmentListForRoute,
  resetAssignmentListFilters,
  restoreDemoData,
  reopenAssignment,
  scheduleTask,
  selectAssignmentList,
  selectCompletedAssignments,
  selectCourseStats,
  selectSortedCourses,
  selectTasksForDate,
  setNextTask,
  setAssignmentAdvancedFilters,
  setAssignmentSearchQuery,
  setAssignmentSort,
  setAssignmentStatusFilter,
  setAssignmentViewMode,
  setCourseViewMode,
  toggleCoursePin,
  toggleDelivery,
  undoTask,
  updatePreferences,
} from "../js/state.js";

test.afterEach(() => {
  updatePreferences({
    assignmentSort: "最快到期",
    assignmentViewMode: "detailed",
    courseSort: "最需要處理",
    courseViewMode: "detailed",
    preserveAssignmentFilters: false,
    pinnedCourseIds: [],
  });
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
  assert.equal(assignment.displayStatus, "未開始");
});

test("0% 且沒有開始證據時維持未開始", () => {
  const courseId = getState().courses[0].id;
  const id = createAssignment({
    title: "真正未開始",
    courseId,
    dueDate: "2030-01-02",
    subtasks: [{ id: "not-started-task", title: "尚未開始" }],
  });
  const assignment = getAssignment(id);
  assert.equal(assignment.progress, 0);
  assert.equal(assignment.status, "未開始");
  assert.equal(assignment.displayStatus, "未開始");
  assert.equal(assignment.progressLabel, "");
  assert.equal(assignment.spokenProgress, "");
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
  assert.equal(getAssignment(id).displayStatus, "待確認完成");
  assert.equal(getAssignment(id).progressLabel, "100%");
  assert.equal(selectCompletedAssignments().some((item) => item.id === id), false);
  completeAssignment(id);
  assert.equal(getAssignment(id).status, "已完成");
  assert.ok(getAssignment(id).completedAt);
  assert.equal(selectCompletedAssignments()[0].id, id);
  reopenAssignment(id);
  assert.equal(getAssignment(id).completedAt, null);
  assert.equal(getAssignment(id).status, "進行中");
  assert.equal(getAssignment(id).progress, 100);
  assert.equal(getAssignment(id).displayStatus, "待確認完成");
});

test("逾期只是時間標記，不會取代真正狀態", () => {
  const courseId = getState().courses[0].id;
  const id = createAssignment({
    title: "逾期未開始",
    courseId,
    dueDate: "2020-01-02",
    subtasks: [{ id: "overdue-task", title: "尚未開始" }],
  });
  const assignment = getAssignment(id);
  assert.equal(assignment.status, "未開始");
  assert.equal(assignment.displayStatus, "未開始");
  assert.equal(assignment.isOverdue, true);
});

test("無截止日期會明確標記且不破壞作業與課程排序", () => {
  const courseId = getState().courses[0].id;
  const id = createAssignment({
    title: "尚未排定日期",
    courseId,
    dueAt: "",
    subtasks: [{ id: "undated-task", title: "確認日期" }],
  });
  const assignment = getAssignment(id);
  assert.equal(assignment.hasDueDate, false);
  assert.equal(Number.isFinite(assignment.dueDistance), false);
  assert.equal(selectAssignmentList().assignments.at(-1).id, id);
  assert.doesNotThrow(() => selectSortedCourses("最近到期"));
});

test("最快到期會把無日期放最後，優先度排序則先看高優先", () => {
  const courseId = getState().courses[0].id;
  const id = createAssignment({
    title: "高優先無日期",
    courseId,
    dueAt: "",
    priority: "高",
  });
  assert.equal(selectAssignmentList().assignments.at(-1).id, id);
  setAssignmentSort("優先度");
  assert.equal(selectAssignmentList().assignments[0].priority, "高");
  assert.equal(
    selectAssignmentList().assignments.findIndex((assignment) => assignment.id === id)
      < selectAssignmentList().assignments.findIndex((assignment) => assignment.priority === "中"),
    true,
  );
});

test("搜尋、主狀態與進階篩選可以獨立清除", () => {
  setAssignmentStatusFilter("未開始");
  setAssignmentAdvancedFilters({ highPriorityOnly: true });
  setAssignmentSearchQuery("模型");
  setAssignmentSearchQuery("");
  let selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "未開始");
  assert.equal(selected.advancedFilterCount, 1);
  assert.equal(selected.searchQuery, "");

  setAssignmentSearchQuery("模型");
  clearAssignmentAdvancedFilters();
  selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "未開始");
  assert.equal(selected.searchQuery, "模型");
  assert.equal(selected.advancedFilterCount, 0);

  setAssignmentAdvancedFilters({ overdueOnly: true });
  setAssignmentStatusFilter("全部");
  selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "全部");
  assert.equal(selected.searchQuery, "模型");
  assert.equal(selected.advancedFilterCount, 1);
});

test("遠端資料投影會保留目前頁面的暫存篩選與搜尋狀態", () => {
  setAssignmentStatusFilter("進行中");
  setAssignmentAdvancedFilters({ highPriorityOnly: true });
  setAssignmentSearchQuery("模型");
  hydrateDurableState({
    courses: [],
    assignments: [],
    tasks: [],
    deliverables: [],
    requirements: [],
    gradingCriteria: [],
    resources: [],
    preferences: getState().preferences,
  }, {
    preserveUi: true,
    sourceAction: "remote",
  });

  const selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "進行中");
  assert.equal(selected.advancedFilterCount, 1);
  assert.equal(selected.searchQuery, "模型");
});

test("全部重設不會改變排序偏好", () => {
  setAssignmentStatusFilter("進行中");
  setAssignmentAdvancedFilters({ overdueOnly: true, highPriorityOnly: true });
  setAssignmentSearchQuery("報告");
  resetAssignmentListFilters();
  const selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "全部");
  assert.equal(selected.searchQuery, "");
  assert.equal(selected.advancedFilterCount, 0);
  assert.equal(selected.sortMode, "最快到期");
});

test("作業與課程顯示模式分開保存且不改變篩選或排序", () => {
  setAssignmentStatusFilter("進行中");
  setAssignmentAdvancedFilters({ highPriorityOnly: true });
  setAssignmentSearchQuery("模型");
  updatePreferences({ assignmentSort: "優先度", courseSort: "最近到期" });

  assert.equal(setAssignmentViewMode("compact"), true);
  let selected = selectAssignmentList();
  assert.equal(selected.viewMode, "compact");
  assert.equal(selected.statusFilter, "進行中");
  assert.equal(selected.advancedFilterCount, 1);
  assert.equal(selected.searchQuery, "模型");
  assert.equal(selected.sortMode, "最快到期");
  assert.equal(getState().preferences.courseViewMode, "detailed");

  assert.equal(setCourseViewMode("compact"), true);
  assert.equal(getState().preferences.assignmentViewMode, "compact");
  assert.equal(getState().preferences.courseViewMode, "compact");
  assert.equal(getState().preferences.courseSort, "最近到期");
  assert.equal(setAssignmentViewMode("unknown"), false);
  assert.equal(setCourseViewMode("unknown"), false);
});

test("進階篩選數量不包含搜尋與主狀態", () => {
  const courseId = getState().courses[0].id;
  setAssignmentStatusFilter("進行中");
  setAssignmentSearchQuery("模型");
  setAssignmentAdvancedFilters({
    courseId,
    overdueOnly: true,
    highPriorityOnly: true,
  });
  const selected = selectAssignmentList();
  assert.equal(selected.advancedFilterCount, 3);
  assert.equal(selected.activeAdvancedFilters.length, 3);
});

test("關閉跨頁保留時，離開作業區會清除三種暫存狀態", () => {
  updatePreferences({ preserveAssignmentFilters: false });
  setAssignmentStatusFilter("進行中");
  setAssignmentAdvancedFilters({ highPriorityOnly: true });
  setAssignmentSearchQuery("模型");
  prepareAssignmentListForRoute("assignments", "home");
  const selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "全部");
  assert.equal(selected.advancedFilterCount, 0);
  assert.equal(selected.searchQuery, "");
  assert.equal(consumeAssignmentFilterRestoreNotice(), false);
});

test("開啟跨頁保留時保留狀態與進階條件，但不保留搜尋", () => {
  updatePreferences({ preserveAssignmentFilters: true });
  setAssignmentStatusFilter("進行中");
  setAssignmentAdvancedFilters({ highPriorityOnly: true });
  setAssignmentSearchQuery("模型");
  prepareAssignmentListForRoute("assignments", "courses");
  const selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "進行中");
  assert.equal(selected.advancedFilterCount, 1);
  assert.equal(selected.searchQuery, "");
  assert.equal(consumeAssignmentFilterRestoreNotice(), true);
  assert.equal(consumeAssignmentFilterRestoreNotice(), false);
});

test("進入作業詳情不會清除列表條件", () => {
  setAssignmentStatusFilter("未開始");
  setAssignmentAdvancedFilters({ highPriorityOnly: true });
  prepareAssignmentListForRoute("assignments", "assignment-detail");
  const selected = selectAssignmentList();
  assert.equal(selected.statusFilter, "未開始");
  assert.equal(selected.advancedFilterCount, 1);
});

test("空狀態會依主狀態、搜尋、進階條件與真正無資料分類", () => {
  assert.equal(selectCompletedAssignments().length, 0);
  setAssignmentStatusFilter("未開始");
  assert.equal(selectAssignmentList().emptyReason, "not-started");

  setAssignmentStatusFilter("全部");
  setAssignmentSearchQuery("一定找不到的作業");
  assert.equal(selectAssignmentList().emptyReason, "search");

  setAssignmentSearchQuery("");
  setAssignmentAdvancedFilters({ courseId: "missing-course" });
  assert.equal(selectAssignmentList().emptyReason, "advanced");

  setAssignmentSearchQuery("仍然找不到");
  assert.equal(selectAssignmentList().emptyReason, "search-and-advanced");

  clearAllData();
  assert.equal(selectAssignmentList().emptyReason, "no-assignments");
});

test("課程置頂永遠先於目前排序且偏好立即更新", () => {
  const lastCourse = getState().courses.at(-1);
  toggleCoursePin(lastCourse.id);
  const sorted = selectSortedCourses("課程名稱");
  assert.equal(sorted[0].id, lastCourse.id);
  assert.equal(sorted[0].pinned, true);
  assert.ok(getState().preferences.pinnedCourseIds.includes(lastCourse.id));
});
