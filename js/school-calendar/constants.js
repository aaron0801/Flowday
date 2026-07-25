export const SCHOOL_CALENDAR_SCHEMA_VERSION = 1;
export const SCHOOL_CALENDAR_DATA_VERSION = "stust-115-v1";
export const SCHOOL_CALENDAR_STORAGE_KEY = "flowday.school-calendar.v1";
export const SCHOOL_CALENDAR_DATA_PATH = "./data/school-calendars/stust-115.json";

export const SCHOOL_PROFILE = Object.freeze({
  schoolId: "stust",
  schoolName: "南臺科技大學",
  academicYear: "115",
  educationSystem: "日間部",
  identity: "大學部",
  department: "視覺傳達設計系",
  defaultAudiences: ["all", "daytime-undergraduate"],
});

export const SCHOOL_EVENT_CATEGORIES = Object.freeze([
  "course-selection",
  "registration",
  "class-start",
  "add-drop",
  "application-deadline",
  "examination",
  "holiday",
  "school-event",
  "graduation",
  "semester",
  "other",
]);

export const SCHOOL_EVENT_IMPORTANCE = Object.freeze([
  "critical",
  "high",
  "normal",
  "low",
]);

export const SCHOOL_EVENT_AUDIENCES = Object.freeze([
  "all",
  "daytime-undergraduate",
  "continuing-education",
  "graduate",
  "emba",
  "graduating-student",
]);

export const SCHOOL_EVENT_USER_STATUSES = Object.freeze([
  "pending",
  "handled",
]);

export const SCHOOL_REMINDER_STATUSES = Object.freeze([
  "scheduled",
  "shown",
  "acknowledged",
  "snoozed",
  "dismissed",
]);

export const DEFAULT_REMINDER_PRESETS = Object.freeze({
  critical: [14, 7, 3, 1, 0],
  high: [7, 3, 1, 0],
  normal: [3, 1],
  low: [1],
});

export const CATEGORY_LABELS = Object.freeze({
  "course-selection": "選課",
  registration: "註冊",
  "class-start": "開學",
  "add-drop": "加退選",
  "application-deadline": "申請期限",
  examination: "考試",
  holiday: "放假",
  "school-event": "校務活動",
  graduation: "畢業",
  semester: "學期",
  other: "其他",
});

export const IMPORTANCE_LABELS = Object.freeze({
  critical: "重要期限",
  high: "重要",
  normal: "一般",
  low: "參考",
});

export const AUDIENCE_LABELS = Object.freeze({
  all: "全校",
  "daytime-undergraduate": "日間部大學部",
  "continuing-education": "進修部",
  graduate: "研究所",
  emba: "EMBA",
  "graduating-student": "畢業班",
});

export const SOURCE_METADATA = Object.freeze({
  sourceUrl: "https://academic.stust.edu.tw/Sysid/academic/data/calendar/01.%E5%8D%97%E8%87%BA%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8115%E5%AD%B8%E5%B9%B4%E5%BA%A6%E8%A1%8C%E4%BA%8B%E6%9B%86.pdf",
  sourcePageUrl: "https://academic.stust.edu.tw/tc/node/calendar",
  sourceUpdatedAt: "2026-06-10",
  sourceRevision: SCHOOL_CALENDAR_DATA_VERSION,
  importedAt: "2026-07-25T00:00:00+08:00",
});
