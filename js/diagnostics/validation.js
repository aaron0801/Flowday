import { localDateKey } from "../utils/date.js";
import { reportIssue } from "./diagnostics.js";

export const FORM_LIMITS = Object.freeze({
  assignmentTitle: 120,
  description: 2000,
  notes: 3000,
  courseName: 60,
  teacher: 80,
});

function validTime(value) {
  if (!value) return true;
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value));
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function validateAssignmentValues(values = {}, {
  courses = [],
  assignments = [],
  assignmentId = null,
  today = localDateKey(),
} = {}) {
  const title = String(values.title ?? "").trim();
  const courseId = String(values.courseId ?? "");
  const dueDate = String(values.dueDate ?? "");
  const dueTime = String(values.dueTime ?? "");
  const description = String(values.description ?? "");
  const notes = String(values.notes ?? "");
  const errors = {};
  const warnings = {};

  if (!title) errors.title = "請輸入作業名稱";
  else if (title.length > FORM_LIMITS.assignmentTitle) {
    errors.title = `作業名稱不可超過 ${FORM_LIMITS.assignmentTitle} 個字`;
  }
  if (!courseId) errors.courseId = courses.length ? "請選擇課程" : "請先建立一門課程";
  else if (!courses.some((course) => course.id === courseId)) errors.courseId = "選擇的課程已不存在";

  if (dueDate && !validDate(dueDate)) errors.dueDate = "截止日期格式無效";
  else if (dueDate && dueDate < today) errors.dueDate = "截止日期早於目前日期";
  if (!validTime(dueTime)) errors.dueTime = "截止時間格式無效";
  else if (dueTime && !dueDate) errors.dueTime = "請先選擇截止日期";
  if (description.length > FORM_LIMITS.description) {
    errors.description = `說明不可超過 ${FORM_LIMITS.description} 個字`;
  }
  if (notes.length > FORM_LIMITS.notes) {
    errors.notes = `備註不可超過 ${FORM_LIMITS.notes} 個字`;
  }

  const duplicate = assignments.find((assignment) =>
    assignment.id !== assignmentId
    && assignment.courseId === courseId
    && assignment.title.trim().toLocaleLowerCase("zh-Hant") === title.toLocaleLowerCase("zh-Hant"),
  );
  if (duplicate) warnings.title = "同一課程已有相同名稱的作業，請確認是否重複";
  return { valid: Object.keys(errors).length === 0, errors, warnings };
}

export function validateCourseValues(values = {}, courses = [], courseId = null) {
  const name = String(values.name ?? "").trim();
  const teacher = String(values.teacher ?? "").trim();
  const errors = {};
  const warnings = {};
  if (!name) errors.name = "請輸入課程名稱";
  else if (name.length > FORM_LIMITS.courseName) {
    errors.name = `課程名稱不可超過 ${FORM_LIMITS.courseName} 個字`;
  }
  if (teacher.length > FORM_LIMITS.teacher) {
    errors.teacher = `老師名稱不可超過 ${FORM_LIMITS.teacher} 個字`;
  }
  if (courses.some((course) =>
    course.id !== courseId
    && course.name.trim().toLocaleLowerCase("zh-Hant") === name.toLocaleLowerCase("zh-Hant"),
  )) {
    warnings.name = "已有相同名稱的課程，請確認是否重複";
  }
  return { valid: Object.keys(errors).length === 0, errors, warnings };
}

export function reportFormValidation({
  result,
  title,
  location,
  blockedAction,
  recommendation = "修正標示欄位後再試一次；目前輸入會保留。",
}) {
  const first = Object.values(result?.errors ?? {})[0];
  if (!first) return null;
  return reportIssue({
    type: "form-validation",
    title,
    location,
    blockedAction,
    reason: first,
    recommendation,
    severity: "警告",
    technicalSummary: "Form validation blocked submission",
  });
}
