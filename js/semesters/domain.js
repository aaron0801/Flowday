const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const SEMESTER_STATUSES = Object.freeze(["current", "draft", "archived"]);

export const SEMESTER_SCHEMA_CAPABILITIES = Object.freeze({
  persistentCurrentFlag: "is_active",
  persistentArchiveFlag: "archived_at",
  persistentDraftFlag: null,
  draftBehavior: "inactive-without-archive-timestamp",
});

function text(value, maximum = 500) {
  return String(value ?? "").trim().slice(0, maximum);
}

function nullableText(value, maximum = 500) {
  const normalized = text(value, maximum);
  return normalized || null;
}

function normalizeUuid(value, field, { required = true } = {}) {
  const normalized = text(value, 64);
  if (!normalized && !required) return null;
  if (!UUID_PATTERN.test(normalized)) {
    throw new TypeError(`${field} must be a UUID`);
  }
  return normalized;
}

export function isValidSemesterDate(value) {
  const candidate = String(value ?? "");
  if (!ISO_DATE_PATTERN.test(candidate)) return false;
  const [year, month, day] = candidate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() + 1 === month
    && date.getUTCDate() === day;
}

export function normalizeSemesterDate(value, field) {
  const normalized = text(value, 10);
  if (!isValidSemesterDate(normalized)) {
    throw new TypeError(`${field} must use a valid YYYY-MM-DD local date`);
  }
  return normalized;
}

function normalizeTimestamp(value, field) {
  const normalized = nullableText(value, 40);
  if (normalized && Number.isNaN(Date.parse(normalized))) {
    throw new TypeError(`${field} must be an ISO timestamp`);
  }
  return normalized;
}

export function normalizeSemesterEntity(input = {}, {
  accountId,
  existing = {},
  now = new Date().toISOString(),
  idFactory = () => crypto.randomUUID(),
} = {}) {
  const owner = text(input.user_id ?? input.userId ?? existing.user_id ?? accountId, 128);
  if (!owner || (accountId && owner !== accountId)) {
    throw new TypeError("Semester user_id must match the active account");
  }
  const id = normalizeUuid(input.id ?? existing.id ?? idFactory(), "semester id");
  const name = text(input.name ?? existing.name, 120);
  if (!name) throw new TypeError("Semester name is required");
  const startDate = normalizeSemesterDate(
    input.start_date ?? input.startDate ?? existing.start_date,
    "semester start_date",
  );
  const endDate = normalizeSemesterDate(
    input.end_date ?? input.endDate ?? existing.end_date,
    "semester end_date",
  );
  if (endDate < startDate) {
    throw new RangeError("Semester end_date cannot be before start_date");
  }
  const isActive = Boolean(input.is_active ?? input.isActive ?? existing.is_active);
  const archivedAtInput = input.archived_at !== undefined
    ? input.archived_at
    : input.archivedAt !== undefined
      ? input.archivedAt
      : existing.archived_at;
  return Object.freeze({
    id,
    user_id: owner,
    name,
    academic_year: nullableText(
      input.academic_year ?? input.academicYear ?? existing.academic_year,
      32,
    ),
    term: nullableText(input.term ?? existing.term, 32),
    start_date: startDate,
    end_date: endDate,
    is_active: isActive,
    archived_at: isActive
      ? null
      : normalizeTimestamp(archivedAtInput, "semester archived_at"),
    created_at: normalizeTimestamp(
      input.created_at ?? input.createdAt ?? existing.created_at,
      "semester created_at",
    ) ?? now,
    updated_at: normalizeTimestamp(
      input.updated_at ?? input.updatedAt,
      "semester updated_at",
    ) ?? now,
    revision: Math.max(0, Number(input.revision ?? existing.revision) || 0),
    deleted_at: normalizeTimestamp(
      input.deleted_at ?? input.deletedAt,
      "semester deleted_at",
    ),
    client_mutation_id: normalizeUuid(
      input.client_mutation_id ?? input.clientMutationId,
      "semester client_mutation_id",
      { required: false },
    ),
    last_modified_device_id: normalizeUuid(
      input.last_modified_device_id ?? input.lastModifiedDeviceId
        ?? existing.last_modified_device_id,
      "semester last_modified_device_id",
      { required: false },
    ),
  });
}

export function semesterStatus(semester) {
  if (!semester || semester.deleted_at) return null;
  if (semester.is_active) return "current";
  return semester.archived_at ? "archived" : "draft";
}

export function semesterContainsDate(semester, date) {
  if (!semester || semester.deleted_at || !isValidSemesterDate(date)) return false;
  return date >= semester.start_date && date <= semester.end_date;
}

export function dayOffset(fromDate, targetDate) {
  const from = normalizeSemesterDate(fromDate, "source date");
  const target = normalizeSemesterDate(targetDate, "target date");
  const toUtc = (value) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(target) - toUtc(from)) / 86_400_000);
}

export function addSemesterDays(date, offset) {
  const normalized = normalizeSemesterDate(date, "date");
  if (!Number.isInteger(offset)) throw new TypeError("Day offset must be an integer");
  const [year, month, day] = normalized.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1, day + offset));
  return [
    target.getUTCFullYear(),
    String(target.getUTCMonth() + 1).padStart(2, "0"),
    String(target.getUTCDate()).padStart(2, "0"),
  ].join("-");
}
