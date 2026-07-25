import { reportIssue } from "../diagnostics/diagnostics.js";

const STORAGE_KEY = "flowday.preferences.v1";
const THEMES = new Set(["auto", "light", "dark"]);
const COURSE_SORTS = new Set([
  "最需要處理",
  "最近到期",
  "未完成最多",
  "高優先度最多",
  "進度最落後",
  "課程名稱",
]);
const ASSIGNMENT_SORTS = new Set(["最快到期", "最近建立", "優先度", "完成進度"]);
const VIEW_MODES = new Set(["detailed", "compact"]);
const DIAGNOSTIC_RETENTION_DAYS = new Set([7, 30, 90]);

function normalizeName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 20);
}

export function normalizePreferences(value = {}) {
  return {
    displayName: normalizeName(value.displayName),
    greetingEnabled: value.greetingEnabled !== false,
    theme: THEMES.has(value.theme) ? value.theme : "auto",
    assignmentSort: ASSIGNMENT_SORTS.has(value.assignmentSort)
      ? value.assignmentSort
      : "最快到期",
    assignmentViewMode: VIEW_MODES.has(value.assignmentViewMode)
      ? value.assignmentViewMode
      : "detailed",
    courseSort: COURSE_SORTS.has(value.courseSort) ? value.courseSort : "最需要處理",
    courseViewMode: VIEW_MODES.has(value.courseViewMode)
      ? value.courseViewMode
      : "detailed",
    preserveAssignmentFilters: value.preserveAssignmentFilters === true,
    showOperationErrors: value.showOperationErrors !== false,
    diagnosticRetentionDays: DIAGNOSTIC_RETENTION_DAYS.has(Number(value.diagnosticRetentionDays))
      ? Number(value.diagnosticRetentionDays)
      : 30,
    pinnedCourseIds: Array.isArray(value.pinnedCourseIds)
      ? [...new Set(value.pinnedCourseIds.filter((id) => typeof id === "string"))].slice(0, 50)
      : [],
  };
}

export function loadPreferences() {
  if (typeof window === "undefined") return {};
  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    if (!serialized) return {};
    const stored = JSON.parse(serialized);
    return normalizePreferences(stored);
  } catch (error) {
    reportIssue({
      type: "preferences-read-failed",
      error,
      technicalSummary: error?.message,
    });
    return {};
  }
}

export function savePreferences(value) {
  const normalized = normalizePreferences(value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch (error) {
      reportIssue({
        type: "preferences-write-failed",
        error,
        technicalSummary: error?.message,
      });
    }
  }
  return normalized;
}

export const preferencesStorageKey = STORAGE_KEY;
