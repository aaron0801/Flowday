import { localDateKey, parseLocalDate } from "../utils/date.js";

export const COURSE_WEEK_PATTERNS = Object.freeze([
  "all",
  "odd",
  "even",
  "specific",
]);

export const COURSE_EXCEPTION_TYPES = Object.freeze([
  "cancelled",
  "moved",
  "room-change",
  "online",
]);

const WEEKDAY_ALIASES = Object.freeze({
  sunday: 0,
  sun: 0,
  日: 0,
  週日: 0,
  星期日: 0,
  monday: 1,
  mon: 1,
  一: 1,
  週一: 1,
  星期一: 1,
  tuesday: 2,
  tue: 2,
  二: 2,
  週二: 2,
  星期二: 2,
  wednesday: 3,
  wed: 3,
  三: 3,
  週三: 3,
  星期三: 3,
  thursday: 4,
  thu: 4,
  四: 4,
  週四: 4,
  星期四: 4,
  friday: 5,
  fri: 5,
  五: 5,
  週五: 5,
  星期五: 5,
  saturday: 6,
  sat: 6,
  六: 6,
  週六: 6,
  星期六: 6,
});

const WEEK_PATTERN_ALIASES = Object.freeze({
  all: "all",
  weekly: "all",
  every: "all",
  每週: "all",
  odd: "odd",
  "odd-week": "odd",
  單週: "odd",
  even: "even",
  "even-week": "even",
  雙週: "even",
  specific: "specific",
  weeks: "specific",
  指定週: "specific",
});

const EXCEPTION_ALIASES = Object.freeze({
  cancelled: "cancelled",
  canceled: "cancelled",
  cancel: "cancelled",
  停課: "cancelled",
  取消: "cancelled",
  moved: "moved",
  move: "moved",
  rescheduled: "moved",
  postpone: "moved",
  makeup: "moved",
  "make-up": "moved",
  補課: "moved",
  改期: "moved",
  "time-change": "moved",
  time_change: "moved",
  換時間: "moved",
  "room-change": "room-change",
  room_change: "room-change",
  換教室: "room-change",
  更換教室: "room-change",
  online: "online",
  線上: "online",
  改線上: "online",
});

const EXCEPTION_PRIORITY = Object.freeze({
  cancelled: 4,
  moved: 3,
  "room-change": 2,
  online: 1,
});

function text(value) {
  return String(value ?? "").trim();
}

function optionalText(value) {
  const normalized = text(value);
  return normalized || null;
}

function normalizeId(value, label) {
  const normalized = text(value);
  if (!normalized) throw new TypeError(`${label} is required`);
  return normalized;
}

export function normalizeLocalDateKey(value, { required = false, label = "date" } = {}) {
  if (value === null || value === undefined || value === "") {
    if (required) throw new TypeError(`${label} is required`);
    return null;
  }
  const candidate = value instanceof Date
    ? localDateKey(value)
    : text(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
    throw new TypeError(`${label} must use YYYY-MM-DD`);
  }
  const parsed = parseLocalDate(candidate);
  const [year, month, day] = candidate.split("-").map(Number);
  if (
    Number.isNaN(parsed.getTime())
    || parsed.getFullYear() !== year
    || parsed.getMonth() + 1 !== month
    || parsed.getDate() !== day
  ) {
    throw new RangeError(`${label} is not a valid local date`);
  }
  return candidate;
}

export function normalizeCourseTime(value, { required = false, label = "time" } = {}) {
  if (value === null || value === undefined || value === "") {
    if (required) throw new TypeError(`${label} is required`);
    return null;
  }
  const candidate = text(value).slice(0, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(candidate)) {
    throw new TypeError(`${label} must use HH:MM`);
  }
  return candidate;
}

export function normalizeCourseWeekday(value) {
  if (Number.isInteger(value) && value >= 0 && value <= 6) return value;
  const candidate = text(value).toLowerCase();
  if (/^[0-6]$/.test(candidate)) return Number(candidate);
  const weekday = WEEKDAY_ALIASES[candidate];
  if (!Number.isInteger(weekday)) throw new RangeError("weekday must be between 0 and 6");
  return weekday;
}

function normalizeWeekNumbers(values) {
  if (!Array.isArray(values)) return [];
  const normalized = values.map(Number).filter((value) => (
    Number.isInteger(value) && value > 0 && value <= 60
  ));
  return [...new Set(normalized)].sort((left, right) => left - right);
}

function normalizeWeekPattern(input) {
  const explicit = input.week_pattern ?? input.weekPattern;
  const inferred = explicit
    ?? (input.oddWeek === true ? "odd" : null)
    ?? (input.evenWeek === true ? "even" : null)
    ?? ((input.week_numbers ?? input.weekNumbers ?? input.weeks)?.length ? "specific" : "all");
  const pattern = WEEK_PATTERN_ALIASES[text(inferred).toLowerCase()];
  if (!COURSE_WEEK_PATTERNS.includes(pattern)) {
    throw new TypeError("week_pattern is unsupported");
  }
  return pattern;
}

function normalizeHttpUrl(value, label) {
  const candidate = text(value);
  if (!candidate) return null;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TypeError(`${label} must be a valid URL`);
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new TypeError(`${label} must be a safe HTTP(S) URL`);
  }
  return parsed.href;
}

function entityOwnership(input, existing, accountId) {
  const inputOwner = text(input.user_id ?? input.userId);
  const existingOwner = text(existing.user_id ?? existing.userId);
  const expected = text(accountId);
  const owner = expected || inputOwner || existingOwner;
  if (expected && ((inputOwner && inputOwner !== expected) || (existingOwner && existingOwner !== expected))) {
    throw new TypeError("Entity user_id must match the active account");
  }
  return owner || null;
}

export function normalizeCourseScheduleRule(input = {}, {
  accountId = "",
  existing = {},
  idFactory = null,
} = {}) {
  const id = text(input.id ?? existing.id) || idFactory?.();
  const courseId = normalizeId(
    input.course_id ?? input.courseId ?? existing.course_id ?? existing.courseId,
    "course_id",
  );
  const startTime = normalizeCourseTime(
    input.start_time ?? input.startTime ?? existing.start_time ?? existing.startTime,
    { required: true, label: "start_time" },
  );
  const endTime = normalizeCourseTime(
    input.end_time ?? input.endTime ?? existing.end_time ?? existing.endTime,
    { required: true, label: "end_time" },
  );
  if (endTime <= startTime) {
    throw new RangeError("end_time must be later than start_time");
  }
  const validFrom = normalizeLocalDateKey(
    input.valid_from ?? input.validFrom ?? existing.valid_from ?? existing.validFrom,
    { label: "valid_from" },
  );
  const validUntil = normalizeLocalDateKey(
    input.valid_until ?? input.validUntil ?? existing.valid_until ?? existing.validUntil,
    { label: "valid_until" },
  );
  if (validFrom && validUntil && validUntil < validFrom) {
    throw new RangeError("valid_until must not be earlier than valid_from");
  }
  const mergedPatternInput = { ...existing, ...input };
  const weekPattern = normalizeWeekPattern(mergedPatternInput);
  const weekNumbers = normalizeWeekNumbers(
    input.week_numbers
      ?? input.weekNumbers
      ?? input.weeks
      ?? existing.week_numbers
      ?? existing.weekNumbers,
  );
  if (weekPattern === "specific" && !weekNumbers.length) {
    throw new TypeError("specific week_pattern requires week_numbers");
  }
  const owner = entityOwnership(input, existing, accountId);
  return Object.freeze({
    ...structuredClone(existing),
    id: normalizeId(id, "schedule rule id"),
    ...(owner ? { user_id: owner } : {}),
    course_id: courseId,
    semester_id: optionalText(
      input.semester_id ?? input.semesterId ?? existing.semester_id ?? existing.semesterId,
    ),
    weekday: normalizeCourseWeekday(
      input.weekday ?? existing.weekday,
    ),
    start_time: startTime,
    end_time: endTime,
    week_pattern: weekPattern,
    week_numbers: weekPattern === "specific" ? weekNumbers : [],
    valid_from: validFrom,
    valid_until: validUntil,
    location: optionalText(input.location ?? input.room ?? existing.location ?? existing.room),
    online_url: normalizeHttpUrl(
      input.online_url ?? input.onlineUrl ?? existing.online_url ?? existing.onlineUrl,
      "online_url",
    ),
    deleted_at: null,
  });
}

function rawExceptionType(input, existing) {
  return text(
    input.exception_type
      ?? input.exceptionType
      ?? input.type
      ?? existing.exception_type
      ?? existing.exceptionType,
  ).toLowerCase();
}

function inputOrExisting(input, snakeKey, camelKey, existing, fallback = null) {
  if (Object.prototype.hasOwnProperty.call(input, snakeKey)) return input[snakeKey];
  if (Object.prototype.hasOwnProperty.call(input, camelKey)) return input[camelKey];
  return existing?.[snakeKey] ?? existing?.[camelKey] ?? fallback;
}

export function normalizeCourseOccurrenceException(input = {}, {
  accountId = "",
  existing = {},
  idFactory = null,
} = {}) {
  const id = text(input.id ?? existing.id) || idFactory?.();
  const rawType = rawExceptionType(input, existing);
  const exceptionType = EXCEPTION_ALIASES[rawType];
  if (!COURSE_EXCEPTION_TYPES.includes(exceptionType)) {
    throw new TypeError("exception_type is unsupported");
  }
  const existingType = EXCEPTION_ALIASES[rawExceptionType({}, existing)] ?? null;
  const shouldInheritReplacement = !existingType || existingType === exceptionType;
  const occurrenceDate = normalizeLocalDateKey(
    input.occurrence_date
      ?? input.occurrenceDate
      ?? existing.occurrence_date
      ?? existing.occurrenceDate,
    { required: true, label: "occurrence_date" },
  );
  const timeChange = ["time-change", "time_change", "換時間"].includes(rawType);
  const replacementDateInput = inputOrExisting(
    input,
    "replacement_date",
    "replacementDate",
    shouldInheritReplacement ? existing : {},
    timeChange ? occurrenceDate : null,
  );
  const replacementDate = normalizeLocalDateKey(replacementDateInput, {
    required: exceptionType === "moved",
    label: "replacement_date",
  });
  const replacementStart = normalizeCourseTime(
    inputOrExisting(
      input,
      "replacement_start_time",
      "replacementStartTime",
      shouldInheritReplacement ? existing : {},
    ),
    { label: "replacement_start_time" },
  );
  const replacementEnd = normalizeCourseTime(
    inputOrExisting(
      input,
      "replacement_end_time",
      "replacementEndTime",
      shouldInheritReplacement ? existing : {},
    ),
    { label: "replacement_end_time" },
  );
  if (Boolean(replacementStart) !== Boolean(replacementEnd)) {
    throw new TypeError("replacement start and end times must be provided together");
  }
  if (replacementStart && replacementEnd <= replacementStart) {
    throw new RangeError("replacement_end_time must be later than replacement_start_time");
  }
  const replacementLocation = optionalText(
    inputOrExisting(
      input,
      "replacement_location",
      "replacementLocation",
      shouldInheritReplacement ? existing : {},
    ),
  );
  if (exceptionType === "room-change" && !replacementLocation) {
    throw new TypeError("room-change requires replacement_location");
  }
  if (exceptionType === "cancelled" && (
    replacementDate || replacementStart || replacementEnd || replacementLocation
  )) {
    throw new TypeError("cancelled occurrence must not contain replacement values");
  }
  const owner = entityOwnership(input, existing, accountId);
  return Object.freeze({
    ...structuredClone(existing),
    id: normalizeId(id, "occurrence exception id"),
    ...(owner ? { user_id: owner } : {}),
    schedule_rule_id: normalizeId(
      input.schedule_rule_id
        ?? input.scheduleRuleId
        ?? existing.schedule_rule_id
        ?? existing.scheduleRuleId,
      "schedule_rule_id",
    ),
    occurrence_date: occurrenceDate,
    exception_type: exceptionType,
    replacement_date: exceptionType === "moved" ? replacementDate : null,
    replacement_start_time: exceptionType === "moved" ? replacementStart : null,
    replacement_end_time: exceptionType === "moved" ? replacementEnd : null,
    replacement_location:
      ["moved", "room-change", "online"].includes(exceptionType)
        ? replacementLocation
        : null,
    notes: optionalText(input.notes ?? existing.notes),
    deleted_at: null,
  });
}

function dateParts(dateKey) {
  return dateKey.split("-").map(Number);
}

function dateOrdinal(dateKey) {
  const [year, month, day] = dateParts(dateKey);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function addDateDays(dateKey, amount) {
  const date = parseLocalDate(dateKey);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + Number(amount));
  return localDateKey(date);
}

export function courseWeekNumber(dateKey, semesterStartDate) {
  const date = normalizeLocalDateKey(dateKey, { required: true, label: "date" });
  const start = normalizeLocalDateKey(semesterStartDate, {
    required: true,
    label: "semester start date",
  });
  const distance = dateOrdinal(date) - dateOrdinal(start);
  return distance < 0 ? null : Math.floor(distance / 7) + 1;
}

function normalizeSemester(input = {}) {
  const startDate = normalizeLocalDateKey(input.start_date ?? input.startDate, {
    required: true,
    label: "semester start_date",
  });
  const endDate = normalizeLocalDateKey(input.end_date ?? input.endDate, {
    label: "semester end_date",
  });
  if (endDate && endDate < startDate) {
    throw new RangeError("semester end_date must not be earlier than start_date");
  }
  return Object.freeze({
    ...structuredClone(input),
    id: normalizeId(input.id, "semester id"),
    start_date: startDate,
    end_date: endDate,
  });
}

function ruleBounds(rule, semester) {
  const lower = [rule.valid_from, semester?.start_date].filter(Boolean).sort().at(-1) ?? null;
  const upper = [rule.valid_until, semester?.end_date].filter(Boolean).sort()[0] ?? null;
  return { lower, upper };
}

export function scheduleRuleAppliesOnDate(ruleInput, dateInput, { semester = null } = {}) {
  const rule = normalizeCourseScheduleRule(ruleInput);
  const date = normalizeLocalDateKey(dateInput, { required: true, label: "occurrence date" });
  const normalizedSemester = semester ? normalizeSemester(semester) : null;
  if (rule.semester_id && normalizedSemester?.id !== rule.semester_id) return false;
  if (rule.semester_id && !normalizedSemester) return false;
  const bounds = ruleBounds(rule, normalizedSemester);
  if ((bounds.lower && date < bounds.lower) || (bounds.upper && date > bounds.upper)) return false;
  if (parseLocalDate(date).getDay() !== rule.weekday) return false;
  if (rule.week_pattern === "all") return true;
  if (!normalizedSemester?.start_date) return false;
  const weekNumber = courseWeekNumber(date, normalizedSemester.start_date);
  if (!weekNumber) return false;
  if (rule.week_pattern === "odd") return weekNumber % 2 === 1;
  if (rule.week_pattern === "even") return weekNumber % 2 === 0;
  return rule.week_numbers.includes(weekNumber);
}

function issue(code, message, entityType, entityId = "") {
  return Object.freeze({ code, message, entityType, entityId: text(entityId) });
}

function exceptionOrder(left, right) {
  return (
    (EXCEPTION_PRIORITY[right.exception_type] ?? 0)
      - (EXCEPTION_PRIORITY[left.exception_type] ?? 0)
    || Number(right.revision ?? 0) - Number(left.revision ?? 0)
    || text(right.updated_at).localeCompare(text(left.updated_at))
    || left.id.localeCompare(right.id)
  );
}

function normalizedEntities(values, normalizer, entityType, issues) {
  return values.flatMap((value) => {
    if (!value || value.deleted_at) return [];
    try {
      return [normalizer(value)];
    } catch (error) {
      issues.push(issue(
        `invalid-${entityType}`,
        error.message,
        entityType,
        value?.id,
      ));
      return [];
    }
  });
}

function occurrenceFrom(rule, date, {
  semester,
  course,
  exception = null,
} = {}) {
  const exceptionType = exception?.exception_type ?? null;
  const moved = exceptionType === "moved";
  const finalDate = moved ? exception.replacement_date : date;
  const startTime = moved && exception.replacement_start_time
    ? exception.replacement_start_time
    : rule.start_time;
  const endTime = moved && exception.replacement_end_time
    ? exception.replacement_end_time
    : rule.end_time;
  const location = ["moved", "room-change", "online"].includes(exceptionType)
    ? exception.replacement_location ?? rule.location
    : rule.location;
  const weekNumber = semester?.start_date
    ? courseWeekNumber(date, semester.start_date)
    : null;
  return Object.freeze({
    id: `course-occurrence:${rule.id}:${date}`,
    sourceId: rule.id,
    scheduleRuleId: rule.id,
    exceptionId: exception?.id ?? null,
    exceptionType,
    courseId: rule.course_id,
    courseName: text(course?.name),
    courseColor: text(course?.color),
    semesterId: rule.semester_id,
    originalDate: date,
    date: finalDate,
    startDate: finalDate,
    endDate: finalDate,
    weekday: parseLocalDate(finalDate).getDay(),
    startTime,
    endTime,
    location,
    onlineUrl: rule.online_url,
    weekPattern: rule.week_pattern,
    weekNumbers: Object.freeze([...(rule.week_numbers ?? [])]),
    weekNumber,
    status: exceptionType ?? "scheduled",
    cancelled: exceptionType === "cancelled",
    changed: Boolean(exceptionType),
    notes: exception?.notes ?? null,
  });
}

function firstMatchingDate(startDate, weekday) {
  const currentWeekday = parseLocalDate(startDate).getDay();
  return addDateDays(startDate, (weekday - currentWeekday + 7) % 7);
}

function inRange(value, startDate, endDate) {
  return value >= startDate && value <= endDate;
}

/**
 * 將正規化課程規則與臨時異動物化成一次性 occurrence。
 * 輸出只是純資料，不會寫入 state、Repository 或擅自補課程資料。
 */
export function materializeCourseOccurrences({
  rules = [],
  exceptions = [],
  semesters = [],
  courses = [],
  startDate,
  endDate = startDate,
  includeCancelled = true,
} = {}) {
  const rangeStart = normalizeLocalDateKey(startDate, {
    required: true,
    label: "range startDate",
  });
  const rangeEnd = normalizeLocalDateKey(endDate, {
    required: true,
    label: "range endDate",
  });
  if (rangeEnd < rangeStart) throw new RangeError("range endDate must not be earlier than startDate");

  const issues = [];
  const normalizedRules = normalizedEntities(
    rules,
    normalizeCourseScheduleRule,
    "course_schedule_rules",
    issues,
  );
  const normalizedExceptions = normalizedEntities(
    exceptions,
    normalizeCourseOccurrenceException,
    "course_occurrence_exceptions",
    issues,
  );
  const semesterMap = new Map();
  semesters.filter((row) => row && !row.deleted_at).forEach((row) => {
    try {
      const semester = normalizeSemester(row);
      semesterMap.set(semester.id, semester);
    } catch (error) {
      issues.push(issue("invalid-semester", error.message, "semesters", row?.id));
    }
  });
  const courseMap = new Map(
    courses.filter((row) => row && !row.deleted_at && text(row.id))
      .map((row) => [text(row.id), structuredClone(row)]),
  );
  const ruleMap = new Map(normalizedRules.map((rule) => [rule.id, rule]));
  const exceptionGroups = new Map();
  const exceptionsByRule = new Map();
  normalizedExceptions.forEach((exception) => {
    const rule = ruleMap.get(exception.schedule_rule_id);
    if (!rule) {
      issues.push(issue(
        "missing-schedule-rule",
        "課程臨時異動找不到對應的上課規則",
        "course_occurrence_exceptions",
        exception.id,
      ));
      return;
    }
    const semester = rule.semester_id ? semesterMap.get(rule.semester_id) : null;
    if (!scheduleRuleAppliesOnDate(rule, exception.occurrence_date, { semester })) {
      issues.push(issue(
        "exception-outside-rule",
        "課程臨時異動的原始日期不符合上課規則，已忽略以避免虛構課程",
        "course_occurrence_exceptions",
        exception.id,
      ));
      return;
    }
    const key = `${exception.schedule_rule_id}|${exception.occurrence_date}`;
    const group = exceptionGroups.get(key) ?? [];
    group.push(exception);
    exceptionGroups.set(key, group);
    const ruleExceptions = exceptionsByRule.get(exception.schedule_rule_id) ?? [];
    ruleExceptions.push(exception);
    exceptionsByRule.set(exception.schedule_rule_id, ruleExceptions);
  });
  exceptionGroups.forEach((group, key) => {
    group.sort(exceptionOrder);
    if (group.length > 1) {
      issues.push(issue(
        "duplicate-occurrence-exception",
        "同一堂課有多筆臨時異動，已依停課、改期、換教室、線上的優先順序套用",
        "course_occurrence_exceptions",
        key,
      ));
    }
  });

  const occurrences = [];
  normalizedRules.forEach((rule) => {
    const semester = rule.semester_id ? semesterMap.get(rule.semester_id) : null;
    if (rule.semester_id && !semester) {
      issues.push(issue(
        "missing-semester",
        "上課規則找不到對應學期，無法安全推導週次",
        "course_schedule_rules",
        rule.id,
      ));
      return;
    }
    if (rule.week_pattern !== "all" && !semester?.start_date) {
      issues.push(issue(
        "missing-week-anchor",
        "單雙週或指定週規則缺少學期開始日，已停止推導",
        "course_schedule_rules",
        rule.id,
      ));
      return;
    }
    const candidateDates = new Set();
    for (
      let date = firstMatchingDate(rangeStart, rule.weekday);
      date <= rangeEnd;
      date = addDateDays(date, 7)
    ) {
      candidateDates.add(date);
    }
    (exceptionsByRule.get(rule.id) ?? []).forEach((exception) => {
      if (
        inRange(exception.occurrence_date, rangeStart, rangeEnd)
        || (exception.replacement_date
          && inRange(exception.replacement_date, rangeStart, rangeEnd))
      ) {
        candidateDates.add(exception.occurrence_date);
      }
    });

    [...candidateDates].sort().forEach((date) => {
      if (!scheduleRuleAppliesOnDate(rule, date, { semester })) return;
      const exception = exceptionGroups.get(`${rule.id}|${date}`)?.[0] ?? null;
      const occurrence = occurrenceFrom(rule, date, {
        semester,
        course: courseMap.get(rule.course_id),
        exception,
      });
      if (occurrence.cancelled && !includeCancelled) return;
      if (!inRange(occurrence.date, rangeStart, rangeEnd)) return;
      occurrences.push(occurrence);
    });
  });

  occurrences.sort((left, right) => (
    left.date.localeCompare(right.date)
    || left.startTime.localeCompare(right.startTime)
    || left.courseName.localeCompare(right.courseName, "zh-Hant")
    || left.id.localeCompare(right.id)
  ));
  return Object.freeze({
    occurrences: Object.freeze(occurrences),
    issues: Object.freeze(issues),
  });
}

export function courseOccurrenceToTimetableEntry(occurrence = {}) {
  const title = text(occurrence.courseName ?? occurrence.title);
  if (!title) throw new TypeError("Course occurrence has no verified course name");
  return Object.freeze({
    id: normalizeId(occurrence.id, "course occurrence id"),
    sourceId: occurrence.scheduleRuleId,
    sourceType: "timetable",
    type: "course-session",
    title,
    courseId: occurrence.courseId,
    courseName: title,
    courseColor: text(occurrence.courseColor),
    startDate: normalizeLocalDateKey(occurrence.date ?? occurrence.startDate, {
      required: true,
    }),
    endDate: normalizeLocalDateKey(occurrence.date ?? occurrence.endDate, {
      required: true,
    }),
    startTime: normalizeCourseTime(occurrence.startTime, { required: true }),
    endTime: normalizeCourseTime(occurrence.endTime, { required: true }),
    room: optionalText(occurrence.location),
    cancelled: Boolean(occurrence.cancelled),
    status: occurrence.status,
    statusLabel: {
      scheduled: "正常上課",
      cancelled: "停課",
      moved: "補課／改期",
      "room-change": "教室異動",
      online: "線上上課",
    }[occurrence.status] ?? "課程安排",
    categoryLabel: "課程",
    weekday: occurrence.weekday,
    weekPattern: occurrence.weekPattern,
    weeks: Object.freeze([...(occurrence.weekNumbers ?? [])]),
    metadata: Object.freeze({
      recurringSourceId: occurrence.scheduleRuleId,
      occurrenceId: occurrence.id,
      originalDate: occurrence.originalDate,
      exceptionId: occurrence.exceptionId,
      exceptionType: occurrence.exceptionType,
      weekNumber: occurrence.weekNumber,
      weekPattern: occurrence.weekPattern,
      weekNumbers: Object.freeze([...(occurrence.weekNumbers ?? [])]),
      room: optionalText(occurrence.location),
    }),
  });
}
