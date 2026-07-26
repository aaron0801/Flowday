import test from "node:test";
import assert from "node:assert/strict";

import {
  FORM_LIMITS,
  validateAssignmentValues,
  validateCourseValues,
} from "../js/diagnostics/validation.js";

const courses = [{ id: "course-1", name: "家具設計" }];

test("作業欄位會阻擋空白名稱、不存在課程與過去日期", () => {
  const result = validateAssignmentValues({
    title: " ",
    courseId: "missing",
    dueDate: "2026-07-24",
    dueTime: "23:59",
  }, { courses, today: "2026-07-25" });
  assert.equal(result.valid, false);
  assert.equal(result.errors.title, "請輸入作業名稱");
  assert.equal(result.errors.courseId, "選擇的課程已不存在");
  assert.equal(result.errors.dueDate, "截止日期早於目前日期");
});

test("作業日期時間格式與長文字上限會被檢查", () => {
  const result = validateAssignmentValues({
    title: "作業",
    courseId: "course-1",
    dueDate: "2026-02-31",
    dueTime: "25:90",
    description: "字".repeat(FORM_LIMITS.description + 1),
    notes: "字".repeat(FORM_LIMITS.notes + 1),
  }, { courses, today: "2026-01-01" });
  assert.equal(result.errors.dueDate, "截止日期格式無效");
  assert.equal(result.errors.dueTime, "截止時間格式無效");
  assert.match(result.errors.description, /不可超過/);
  assert.match(result.errors.notes, /不可超過/);
});

test("相同課程與標題只警告，不直接阻擋", () => {
  const result = validateAssignmentValues({
    title: "期末模型",
    courseId: "course-1",
    dueDate: "2026-07-30",
    dueTime: "23:59",
  }, {
    courses,
    today: "2026-07-25",
    assignments: [{ id: "a1", title: "期末模型", courseId: "course-1" }],
  });
  assert.equal(result.valid, true);
  assert.match(result.warnings.title, /重複/);
});

test("截止日期可留空，但截止時間不可脫離日期存在", () => {
  const withoutDeadline = validateAssignmentValues({
    title: "稍後安排的作業",
    courseId: "course-1",
    dueDate: "",
    dueTime: "",
  }, { courses, today: "2026-07-25" });
  assert.equal(withoutDeadline.valid, true);

  const orphanTime = validateAssignmentValues({
    title: "錯誤時間",
    courseId: "course-1",
    dueDate: "",
    dueTime: "23:59",
  }, { courses, today: "2026-07-25" });
  assert.equal(orphanTime.errors.dueTime, "請先選擇截止日期");
});

test("課程驗證會檢查名稱、老師長度與重複名稱", () => {
  const invalid = validateCourseValues({
    name: "新課程",
    teacher: "師".repeat(FORM_LIMITS.teacher + 1),
  }, [{ id: "c1", name: "新課程" }]);
  assert.match(invalid.errors.teacher, /不可超過/);
  assert.match(invalid.warnings.name, /重複/);
});
