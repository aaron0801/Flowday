import { executeTransactionPlan } from "../data/transaction-plans.js";
import {
  materializeCourseOccurrences,
  normalizeCourseOccurrenceException,
  normalizeCourseScheduleRule,
} from "./schedule-domain.js";

const RULE_FIELDS = Object.freeze([
  "course_id",
  "semester_id",
  "weekday",
  "start_time",
  "end_time",
  "week_pattern",
  "week_numbers",
  "valid_from",
  "valid_until",
  "location",
  "online_url",
]);

const EXCEPTION_FIELDS = Object.freeze([
  "schedule_rule_id",
  "occurrence_date",
  "exception_type",
  "replacement_date",
  "replacement_start_time",
  "replacement_end_time",
  "replacement_location",
  "notes",
]);

function assertRepository(repository) {
  if (
    !repository
    || !repository.accountId
    || typeof repository.get !== "function"
    || typeof repository.list !== "function"
    || typeof repository.mutateBatch !== "function"
  ) {
    throw new TypeError("An initialized Flowday repository is required");
  }
}

function valuesEqual(left, right, fields) {
  return fields.every((field) => JSON.stringify(left?.[field] ?? null) === JSON.stringify(right?.[field] ?? null));
}

function readyPlan(entityType, entity, targetId, action = "upsert") {
  return Object.freeze({
    status: "ready",
    targetThingId: targetId,
    operations: Object.freeze([Object.freeze({
      action,
      entityType,
      id: entity.id,
      value: Object.freeze(entity),
    })]),
  });
}

function deletePlan(operations, targetId) {
  return Object.freeze({
    status: "ready",
    targetThingId: targetId,
    operations: Object.freeze(operations.map((operation) => Object.freeze(operation))),
  });
}

function persistedValue(entity) {
  const value = structuredClone(entity);
  // 每次正式 mutation 必須由本機資料層產生新的 client mutation id；
  // 不沿用上一版 id，避免雲端將更新誤判成 duplicate。
  delete value.client_mutation_id;
  delete value._accountId;
  delete value._entityType;
  delete value._key;
  return value;
}

export function createCourseScheduleService(repository, {
  idFactory = () => crypto.randomUUID(),
} = {}) {
  assertRepository(repository);

  const ensureCourse = (courseId) => {
    const course = repository.get("courses", courseId);
    if (!course) throw new Error("課程不存在，無法儲存上課規則");
    if (course.user_id && course.user_id !== repository.accountId) {
      throw new Error("課程不屬於目前帳號");
    }
    return course;
  };

  const ensureSemester = (semesterId) => {
    if (!semesterId) return null;
    const semester = repository.get("semesters", semesterId);
    if (!semester) throw new Error("學期不存在，無法推導單雙週或指定週");
    if (semester.user_id && semester.user_id !== repository.accountId) {
      throw new Error("學期不屬於目前帳號");
    }
    return semester;
  };

  const saveRule = async (input) => {
    const requestedId = String(input?.id ?? "").trim();
    const existing = requestedId
      ? repository.get("course_schedule_rules", requestedId, { includeDeleted: true })
      : null;
    const value = normalizeCourseScheduleRule(input, {
      accountId: repository.accountId,
      existing: existing ?? {},
      idFactory,
    });
    ensureCourse(value.course_id);
    ensureSemester(value.semester_id);
    if (existing && !existing.deleted_at && valuesEqual(value, existing, RULE_FIELDS)) {
      return Object.freeze({ ok: true, duplicate: true, entity: structuredClone(existing) });
    }
    const result = await executeTransactionPlan(repository, readyPlan(
      "course_schedule_rules",
      persistedValue(value),
      value.id,
    ));
    return Object.freeze({
      ok: true,
      duplicate: false,
      entity: result.entities[0],
    });
  };

  const saveException = async (input) => {
    const requestedId = String(input?.id ?? "").trim();
    const requestedRuleId = String(
      input?.schedule_rule_id ?? input?.scheduleRuleId ?? "",
    ).trim();
    const requestedDate = String(
      input?.occurrence_date ?? input?.occurrenceDate ?? "",
    ).slice(0, 10);
    const logicalExisting = repository.list("course_occurrence_exceptions", {
      includeDeleted: true,
    }).find((row) => (
      !row.deleted_at
      && row.schedule_rule_id === requestedRuleId
      && row.occurrence_date === requestedDate
    ));
    const existing = (requestedId
      ? repository.get("course_occurrence_exceptions", requestedId, { includeDeleted: true })
      : null) ?? logicalExisting ?? null;
    const value = normalizeCourseOccurrenceException({
      ...input,
      id: (existing?.id ?? requestedId) || undefined,
    }, {
      accountId: repository.accountId,
      existing: existing ?? {},
      idFactory,
    });
    const rule = repository.get("course_schedule_rules", value.schedule_rule_id);
    if (!rule) throw new Error("上課規則不存在，無法儲存臨時異動");
    if (rule.user_id && rule.user_id !== repository.accountId) {
      throw new Error("上課規則不屬於目前帳號");
    }
    if (existing && !existing.deleted_at && valuesEqual(value, existing, EXCEPTION_FIELDS)) {
      return Object.freeze({ ok: true, duplicate: true, entity: structuredClone(existing) });
    }
    const result = await executeTransactionPlan(repository, readyPlan(
      "course_occurrence_exceptions",
      persistedValue(value),
      value.id,
    ));
    return Object.freeze({
      ok: true,
      duplicate: false,
      entity: result.entities[0],
    });
  };

  const removeException = async (exceptionId) => {
    const existing = repository.get("course_occurrence_exceptions", exceptionId);
    if (!existing) return Object.freeze({ ok: false, reason: "臨時異動不存在" });
    const result = await executeTransactionPlan(repository, readyPlan(
      "course_occurrence_exceptions",
      persistedValue(existing),
      existing.id,
      "delete",
    ));
    return Object.freeze({ ok: true, entity: result.entities[0] });
  };

  const removeRule = async (ruleId) => {
    const existing = repository.get("course_schedule_rules", ruleId);
    if (!existing) return Object.freeze({ ok: false, reason: "上課規則不存在" });
    const exceptions = repository.list("course_occurrence_exceptions")
      .filter((row) => row.schedule_rule_id === ruleId);
    const operations = [
      ...exceptions.map((row) => ({
        action: "delete",
        entityType: "course_occurrence_exceptions",
        id: row.id,
        value: persistedValue(row),
      })),
      {
        action: "delete",
        entityType: "course_schedule_rules",
        id: existing.id,
        value: persistedValue(existing),
      },
    ];
    const result = await executeTransactionPlan(repository, deletePlan(operations, ruleId));
    return Object.freeze({ ok: true, entities: result.entities });
  };

  const materialize = (options = {}) => materializeCourseOccurrences({
    rules: repository.list("course_schedule_rules"),
    exceptions: repository.list("course_occurrence_exceptions"),
    semesters: repository.list("semesters"),
    courses: repository.list("courses"),
    ...options,
  });

  return Object.freeze({
    listRules: () => repository.list("course_schedule_rules"),
    listExceptions: () => repository.list("course_occurrence_exceptions"),
    saveRule,
    saveException,
    removeRule,
    removeException,
    materialize,
  });
}
