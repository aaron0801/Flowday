import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAllData,
  createAssignment,
  createCourse,
  restoreDemoData,
  selectAssignmentList,
  selectSortedCourses,
  setAssignmentAdvancedFilters,
  setAssignmentSearchQuery,
  setAssignmentViewMode,
  setCourseViewMode,
} from "../js/state.js";

test("100 份作業與 30 門課程的篩選、排序與模式偏好保持流暢", (context) => {
  clearAllData();
  const courseIds = Array.from({ length: 30 }, (_, index) =>
    createCourse({
      name: `效能課程 ${String(index + 1).padStart(2, "0")}`,
      teacher: `老師 ${index + 1}`,
      color: ["blue", "green", "purple", "orange", "pink"][index % 5],
    }),
  );
  Array.from({ length: 100 }, (_, index) =>
    createAssignment({
      title: `效能作業 ${String(index + 1).padStart(3, "0")}`,
      courseId: courseIds[index % courseIds.length],
      dueDate: `2030-${String((index % 12) + 1).padStart(2, "0")}-${String((index % 27) + 1).padStart(2, "0")}`,
      priority: ["高", "中", "低"][index % 3],
      subtasks: [{ id: `performance-task-${index}`, title: `完成步驟 ${index + 1}` }],
    }),
  );

  const startedAt = performance.now();
  for (let index = 0; index < 20; index += 1) {
    setAssignmentSearchQuery(index % 2 ? "效能" : "");
    setAssignmentAdvancedFilters({ highPriorityOnly: index % 3 === 0 });
    setAssignmentViewMode(index % 2 ? "compact" : "detailed");
    setCourseViewMode(index % 2 ? "detailed" : "compact");
    selectAssignmentList();
    selectSortedCourses(index % 2 ? "最需要處理" : "最近到期");
  }
  const duration = performance.now() - startedAt;
  setAssignmentSearchQuery("");
  setAssignmentAdvancedFilters({ highPriorityOnly: false });
  assert.equal(selectAssignmentList().totalCount, 100);
  assert.equal(selectSortedCourses().length, 30);
  assert.ok(duration < 500, `20 次完整 selector 循環耗時 ${duration.toFixed(1)}ms`);
  context.diagnostic(`20 次完整 selector 循環耗時 ${duration.toFixed(1)}ms`);
  restoreDemoData();
});
