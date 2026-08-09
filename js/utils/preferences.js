import { reportIssue } from "../diagnostics/diagnostics.js";
import { normalizeSavedSmartViews } from "../command-center/smart-views.js";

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
const FONT_SIZES = new Set(["standard", "large", "extra-large"]);
const DATE_FORMATS = new Set(["month-day", "year-month-day", "iso"]);
const WEEK_STARTS = new Set(["monday", "sunday"]);
const COURSE_COLOR_MODES = new Set(["standard", "high-contrast", "monochrome"]);
const HOME_MODULE_KEYS = Object.freeze([
  "brief",
  "preclass",
  "focus",
  "today",
  "tomorrow",
  "schoolReminders",
  "overdue",
  "upcoming",
  "weekImportant",
]);
const DEFAULT_HOME_MODULES = Object.freeze(Object.fromEntries(
  HOME_MODULE_KEYS.map((key) => [key, true]),
));

function normalizeName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 20);
}

function normalizeTimeZone(value) {
  const candidate = String(value ?? "system").trim() || "system";
  if (candidate === "system") return candidate;
  try {
    new Intl.DateTimeFormat("zh-TW", { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return "system";
  }
}

function normalizeDefaultDeadline(value) {
  const candidate = String(value ?? "23:59").trim();
  return candidate === "" || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(candidate)
    ? candidate
    : "23:59";
}

function normalizeClockTime(value, fallback) {
  const candidate = String(value ?? fallback).trim();
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(candidate) ? candidate : fallback;
}

function normalizeSummaryNotifications(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const weekday = Number(source.weeklyWeekday);
  return {
    morningEnabled: source.morningEnabled !== false,
    morningTime: normalizeClockTime(source.morningTime, "08:00"),
    eveningEnabled: source.eveningEnabled !== false,
    eveningTime: normalizeClockTime(source.eveningTime, "20:00"),
    weeklyEnabled: source.weeklyEnabled !== false,
    weeklyWeekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : 1,
    weeklyTime: normalizeClockTime(source.weeklyTime, "08:00"),
  };
}

function normalizeHomeModules(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(HOME_MODULE_KEYS.map((key) => [key, source[key] !== false]));
}

function normalizeParserPersonalRules(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.flatMap((entry) => {
    const trigger = String(entry?.trigger ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
    const instruction = String(entry?.instruction ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
    const fingerprint = `${trigger.toLocaleLowerCase("zh-Hant")}\u0000${instruction.toLocaleLowerCase("zh-Hant")}`;
    if (!trigger || !instruction || seen.has(fingerprint)) return [];
    seen.add(fingerprint);
    return [{ trigger, instruction }];
  }).slice(0, 20);
}

function normalizeCourseAliases(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.flatMap((entry) => {
    const alias = String(entry?.alias ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    const courseId = String(entry?.courseId ?? "").trim().slice(0, 100);
    const fingerprint = alias.toLocaleLowerCase("zh-Hant");
    if (!alias || !courseId || seen.has(fingerprint)) return [];
    seen.add(fingerprint);
    return [{ alias, courseId }];
  }).slice(0, 50);
}

export function normalizePreferences(value = {}) {
  return {
    displayName: normalizeName(value.displayName),
    greetingEnabled: value.greetingEnabled !== false,
    theme: THEMES.has(value.theme) ? value.theme : "auto",
    fontSize: FONT_SIZES.has(value.fontSize) ? value.fontSize : "standard",
    reduceMotion: value.reduceMotion === true,
    timeZone: normalizeTimeZone(value.timeZone),
    dateFormat: DATE_FORMATS.has(value.dateFormat) ? value.dateFormat : "month-day",
    weekStart: WEEK_STARTS.has(value.weekStart) ? value.weekStart : "monday",
    defaultDeadline: normalizeDefaultDeadline(value.defaultDeadline),
    summaryNotifications: normalizeSummaryNotifications(value.summaryNotifications),
    homeModules: normalizeHomeModules(value.homeModules),
    courseColorMode: COURSE_COLOR_MODES.has(value.courseColorMode)
      ? value.courseColorMode
      : "standard",
    parserPersonalRules: normalizeParserPersonalRules(value.parserPersonalRules),
    courseAliases: normalizeCourseAliases(value.courseAliases),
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
    savedSmartViews: [...normalizeSavedSmartViews(value.savedSmartViews)],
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
export const preferenceHomeModuleKeys = HOME_MODULE_KEYS;
export const defaultHomeModules = DEFAULT_HOME_MODULES;
