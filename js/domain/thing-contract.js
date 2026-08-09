export const THING_CONTRACT_VERSION = 1;

export const THING_TYPES = Object.freeze([
  "assignment",
  "exam",
  "course-session",
  "school-event",
  "reminder",
  "personal-event",
  "project-stage",
  "draft",
  "inbox-item",
]);

export const THING_STATUSES = Object.freeze([
  "inbox",
  "not-started",
  "planned",
  "in-progress",
  "waiting",
  "completed",
  "cancelled",
  "archived",
]);

export const THING_PRIORITIES = Object.freeze([
  "critical",
  "high",
  "normal",
  "low",
]);

export const THING_SYNC_STATUSES = Object.freeze([
  "local",
  "pending",
  "syncing",
  "synced",
  "failed",
  "conflict",
]);

export const ITEM_BLOCK_TYPES = Object.freeze([
  "task",
  "deliverable",
  "requirement",
  "grading-criterion",
  "note",
  "reminder",
  "unknown",
  "review-topic",
  "packing-item",
]);

export const ASSIGNMENT_DETAIL_FIELDS = Object.freeze([
  "assignment_type",
  "suggested_start_date",
  "actual_start_date",
  "estimated_minutes",
  "actual_minutes",
  "submission_platform",
  "submission_url",
  "delivery_specification",
  "filename_rule",
  "penalty_rule",
  "is_group_assignment",
  "internal_due_date",
  "internal_due_time",
  "group_details",
]);

export const EXAM_DETAIL_FIELDS = Object.freeze([
  "scope",
  "question_types",
  "room",
  "seat",
  "open_book",
  "allowed_items",
  "review_progress",
  "grade",
  "makeup_information",
]);

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function asNullableText(value, maximum = 10_000) {
  if (value == null) return null;
  const normalized = String(value).trim();
  return normalized ? normalized.slice(0, maximum) : null;
}

function asRequiredText(value, field, maximum = 500) {
  const normalized = asNullableText(value, maximum);
  if (!normalized) throw new TypeError(`${field} is required`);
  return normalized;
}

function asNullableUuid(value, field) {
  const normalized = asNullableText(value, 64);
  if (normalized && !UUID_PATTERN.test(normalized)) {
    throw new TypeError(`${field} must be a UUID`);
  }
  return normalized;
}

function asAccountId(value) {
  const normalized = asNullableText(value, 128);
  if (!normalized || /[\u0000-\u001f|]/.test(normalized)) {
    throw new TypeError("user_id is invalid");
  }
  return normalized;
}

export function isValidLocalDate(value) {
  if (!ISO_DATE_PATTERN.test(String(value ?? ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year
    && date.getMonth() === month - 1
    && date.getDate() === day;
}

export function isValidLocalTime(value) {
  return LOCAL_TIME_PATTERN.test(String(value ?? ""));
}

function normalizeDate(value, field) {
  const normalized = asNullableText(value, 10);
  if (normalized && !isValidLocalDate(normalized)) {
    throw new TypeError(`${field} must use YYYY-MM-DD local date format`);
  }
  return normalized;
}

function normalizeTime(value, field) {
  const normalized = asNullableText(value, 8);
  if (normalized && !isValidLocalTime(normalized)) {
    throw new TypeError(`${field} must use HH:mm local time format`);
  }
  return normalized ? normalized.slice(0, 5) : null;
}

function localDateTimeKey(date, time, fallback) {
  if (!date) return null;
  return `${date}T${time || fallback}`;
}

function normalizeTimestamp(value, field) {
  const normalized = asNullableText(value, 40);
  if (normalized && Number.isNaN(Date.parse(normalized))) {
    throw new TypeError(`${field} must be an ISO timestamp`);
  }
  return normalized;
}

function assertMember(value, allowed, field, fallback) {
  const normalized = asNullableText(value, 64) ?? fallback;
  if (!allowed.includes(normalized)) {
    throw new TypeError(`${field} is not supported`);
  }
  return normalized;
}

function validateDateRelationships(thing) {
  if (thing.start_time && !thing.start_date) {
    throw new TypeError("start_time requires start_date");
  }
  if (thing.end_time && !thing.end_date) {
    throw new TypeError("end_time requires end_date");
  }
  if (thing.due_time && !thing.due_date) {
    throw new TypeError("due_time requires due_date");
  }
  if (thing.all_day && (thing.start_time || thing.end_time)) {
    throw new TypeError("all-day things cannot contain start_time or end_time");
  }
  const start = localDateTimeKey(thing.start_date, thing.start_time, "00:00");
  const end = localDateTimeKey(thing.end_date, thing.end_time, "23:59");
  if (start && end && end < start) {
    throw new TypeError("end date cannot be before start date");
  }
}

export function normalizeThingEntity(input, {
  accountId,
  now = new Date().toISOString(),
  generateId = () => crypto.randomUUID(),
} = {}) {
  const source = input && typeof input === "object" ? input : {};
  const userId = asAccountId(source.user_id ?? source.userId ?? accountId);
  if (accountId && userId !== accountId) {
    throw new TypeError("user_id must match the active account");
  }

  const thing = {
    id: asNullableUuid(source.id, "id") ?? generateId(),
    user_id: userId,
    title: asRequiredText(source.title, "title", 500),
    type: assertMember(source.type, THING_TYPES, "type", "inbox-item"),
    status: assertMember(source.status, THING_STATUSES, "status", "inbox"),
    start_date: normalizeDate(source.start_date ?? source.startDate, "start_date"),
    start_time: normalizeTime(source.start_time ?? source.startTime, "start_time"),
    end_date: normalizeDate(source.end_date ?? source.endDate, "end_date"),
    end_time: normalizeTime(source.end_time ?? source.endTime, "end_time"),
    all_day: Boolean(source.all_day ?? source.allDay),
    due_date: normalizeDate(source.due_date ?? source.dueDate, "due_date"),
    due_time: normalizeTime(source.due_time ?? source.dueTime, "due_time"),
    course_id: asNullableUuid(source.course_id ?? source.courseId, "course_id"),
    location: asNullableText(source.location, 500),
    notes: asNullableText(source.notes, 20_000),
    priority: assertMember(source.priority, THING_PRIORITIES, "priority", "normal"),
    source: asNullableText(source.source, 100) ?? "manual",
    source_text: asNullableText(source.source_text ?? source.sourceText, 20_000),
    source_image: asNullableText(source.source_image ?? source.sourceImage, 2_000),
    completed_at: normalizeTimestamp(
      source.completed_at ?? source.completedAt,
      "completed_at",
    ),
    created_at: normalizeTimestamp(source.created_at ?? source.createdAt, "created_at") ?? now,
    updated_at: normalizeTimestamp(source.updated_at ?? source.updatedAt, "updated_at") ?? now,
    deleted_at: normalizeTimestamp(source.deleted_at ?? source.deletedAt, "deleted_at"),
    sync_status: assertMember(
      source.sync_status ?? source.syncStatus,
      THING_SYNC_STATUSES,
      "sync_status",
      "local",
    ),
    version: Math.max(1, Number(source.version) || THING_CONTRACT_VERSION),
    revision: Math.max(0, Number(source.revision) || 0),
    client_mutation_id: asNullableUuid(
      source.client_mutation_id ?? source.clientMutationId,
      "client_mutation_id",
    ) ?? generateId(),
    last_modified_device_id: asNullableUuid(
      source.last_modified_device_id ?? source.lastModifiedDeviceId,
      "last_modified_device_id",
    ),
    pinned: Boolean(source.pinned),
    sort_order: Number.isFinite(Number(source.sort_order ?? source.sortOrder))
      ? Number(source.sort_order ?? source.sortOrder)
      : 0,
  };

  if (thing.status === "completed" && !thing.completed_at) {
    thing.completed_at = now;
  }
  if (thing.status !== "completed" && thing.completed_at) {
    throw new TypeError("completed_at requires completed status");
  }
  validateDateRelationships(thing);
  return thing;
}

export function validateThingEntity(input, options = {}) {
  try {
    return {
      valid: true,
      value: normalizeThingEntity(input, options),
      errors: [],
    };
  } catch (error) {
    return {
      valid: false,
      value: null,
      errors: [error instanceof Error ? error.message : String(error)],
    };
  }
}

function legacyPriority(priority) {
  return {
    高: "high",
    中: "normal",
    低: "low",
    high: "high",
    normal: "normal",
    low: "low",
  }[priority] ?? "normal";
}

export function legacyAssignmentToThing(assignment, {
  accountId,
  now = new Date().toISOString(),
} = {}) {
  const dueAt = String(assignment?.dueAt ?? "");
  const [dueDate = "", dueTime = ""] = dueAt.split("T");
  const status = assignment?.completedAt
    ? "completed"
    : assignment?.status === "進行中" || assignment?.manualInProgress
      ? "in-progress"
      : "not-started";

  return normalizeThingEntity({
    id: assignment?.id,
    user_id: assignment?.user_id ?? accountId,
    title: assignment?.title,
    type: "assignment",
    status,
    due_date: dueDate || null,
    due_time: dueDate && dueTime ? dueTime.slice(0, 5) : null,
    course_id: assignment?.courseId || null,
    notes: assignment?.notes || null,
    priority: legacyPriority(assignment?.priority),
    source: assignment?.originalAnnouncement ? "parser" : "legacy",
    source_text: assignment?.originalAnnouncement || null,
    completed_at: assignment?.completedAt || null,
    created_at: assignment?.createdAt || now,
    updated_at: assignment?.updatedAt || now,
    deleted_at: assignment?.deletedAt || null,
    revision: assignment?.revision || 0,
    client_mutation_id: assignment?.client_mutation_id,
    last_modified_device_id: assignment?.last_modified_device_id,
    pinned: assignment?.pinned,
    sort_order: assignment?.sortOrder,
  }, { accountId, now });
}

export function legacyAssignmentRowToThing(assignment, {
  accountId = assignment?.user_id,
  now = new Date().toISOString(),
} = {}) {
  return normalizeThingEntity({
    id: assignment?.id,
    user_id: accountId,
    title: assignment?.title,
    type: "assignment",
    status: assignment?.status ?? "not-started",
    due_date: assignment?.due_date,
    due_time: assignment?.has_time ? assignment?.due_time : null,
    course_id: assignment?.course_id,
    priority: assignment?.priority,
    source: assignment?.source_type || "legacy",
    source_text: assignment?.original_announcement || null,
    completed_at: assignment?.completed_at,
    created_at: assignment?.created_at || now,
    updated_at: assignment?.updated_at || now,
    deleted_at: assignment?.deleted_at,
    revision: assignment?.revision,
    client_mutation_id: assignment?.client_mutation_id,
    last_modified_device_id: assignment?.last_modified_device_id,
    pinned: assignment?.pinned,
    sort_order: assignment?.sort_order,
  }, { accountId, now });
}

export function thingToLegacyAssignment(thing) {
  const normalized = normalizeThingEntity(thing, {
    accountId: thing.user_id,
    now: thing.updated_at || new Date().toISOString(),
  });
  if (normalized.type !== "assignment") {
    throw new TypeError("Only assignment things can be converted to legacy assignments");
  }
  return {
    id: normalized.id,
    courseId: normalized.course_id ?? "",
    title: normalized.title,
    dueAt: normalized.due_date
      ? `${normalized.due_date}${normalized.due_time ? `T${normalized.due_time}` : ""}`
      : "",
    priority: {
      critical: "高",
      high: "高",
      normal: "中",
      low: "低",
    }[normalized.priority],
    completedAt: normalized.completed_at,
    manualInProgress: normalized.status === "in-progress",
    createdAt: normalized.created_at,
    updatedAt: normalized.updated_at,
    originalAnnouncement: normalized.source_text ?? "",
    pinned: normalized.pinned,
    sortOrder: normalized.sort_order,
    revision: normalized.revision,
    deletedAt: normalized.deleted_at,
  };
}
