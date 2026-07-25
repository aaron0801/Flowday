import {
  SCHOOL_CALENDAR_DATA_VERSION,
  SCHOOL_CALENDAR_SCHEMA_VERSION,
  SCHOOL_EVENT_AUDIENCES,
  SCHOOL_EVENT_CATEGORIES,
  SCHOOL_EVENT_IMPORTANCE,
  SCHOOL_EVENT_USER_STATUSES,
} from "./constants.js";
import { schoolEventFingerprint } from "./fingerprint.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function rocYearToGregorian(year) {
  const value = Number(year);
  return Number.isInteger(value) && value > 0 ? value + 1911 : Number.NaN;
}

export function isValidIsoDate(value) {
  if (!ISO_DATE.test(String(value ?? ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year
    && date.getMonth() === month - 1
    && date.getDate() === day;
}

export function validateSchoolCalendarEvent(event = {}) {
  const errors = [];
  if (!event.id || typeof event.id !== "string") errors.push("id");
  if (!event.schoolId || typeof event.schoolId !== "string") errors.push("schoolId");
  if (!event.schoolName || typeof event.schoolName !== "string") errors.push("schoolName");
  if (!event.academicYear || typeof event.academicYear !== "string") errors.push("academicYear");
  if (!["115-1", "115-2"].includes(event.semester)) errors.push("semester");
  if (!event.title || typeof event.title !== "string") errors.push("title");
  if (!isValidIsoDate(event.startDate)) errors.push("startDate");
  if (!isValidIsoDate(event.endDate)) errors.push("endDate");
  if (
    isValidIsoDate(event.startDate)
    && isValidIsoDate(event.endDate)
    && event.startDate > event.endDate
  ) errors.push("dateRange");
  if (event.allDay !== true) errors.push("allDay");
  if (!SCHOOL_EVENT_CATEGORIES.includes(event.category)) errors.push("category");
  if (!SCHOOL_EVENT_IMPORTANCE.includes(event.importance)) errors.push("importance");
  if (
    !Array.isArray(event.audience)
    || !event.audience.length
    || event.audience.some((value) => !SCHOOL_EVENT_AUDIENCES.includes(value))
  ) errors.push("audience");
  if (!Array.isArray(event.reminderPreset)) errors.push("reminderPreset");
  if (!SCHOOL_EVENT_USER_STATUSES.includes(event.userStatus)) errors.push("userStatus");
  if (typeof event.isHidden !== "boolean") errors.push("isHidden");
  if (!event.sourceUrl || !event.sourceUpdatedAt || !event.sourceRevision) errors.push("source");
  if (!Number.isInteger(event.sourcePage) || event.sourcePage < 1) errors.push("sourcePage");
  if (!event.sourceText || !event.sourcePosition) errors.push("sourceTrace");
  if (!event.sourceFingerprint || event.sourceFingerprint !== schoolEventFingerprint(event)) {
    errors.push("sourceFingerprint");
  }
  return { ok: errors.length === 0, errors };
}

export function validateSchoolCalendarDataset(dataset = {}) {
  const errors = [];
  if (dataset.schemaVersion !== SCHOOL_CALENDAR_SCHEMA_VERSION) errors.push("schemaVersion");
  if (dataset.sourceRevision !== SCHOOL_CALENDAR_DATA_VERSION) errors.push("sourceRevision");
  if (dataset.schoolId !== "stust") errors.push("schoolId");
  if (dataset.academicYear !== "115") errors.push("academicYear");
  if (!Array.isArray(dataset.events)) errors.push("events");
  const eventErrors = (dataset.events ?? [])
    .map((event) => ({ id: event?.id, ...validateSchoolCalendarEvent(event) }))
    .filter((result) => !result.ok);
  const ids = new Set();
  const fingerprints = new Set();
  const duplicates = [];
  (dataset.events ?? []).forEach((event) => {
    if (ids.has(event.id) || fingerprints.has(event.sourceFingerprint)) duplicates.push(event.id);
    ids.add(event.id);
    fingerprints.add(event.sourceFingerprint);
  });
  if (duplicates.length) errors.push("duplicates");
  return {
    ok: errors.length === 0 && eventErrors.length === 0,
    errors,
    eventErrors,
    duplicates,
  };
}
