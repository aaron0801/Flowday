import { stablePlanId } from "../inbox/conversion-plan.js";
import { normalizeCourseScheduleRule } from "../courses/schedule-domain.js";
import {
  addSemesterDays,
  dayOffset,
  normalizeSemesterEntity,
} from "./domain.js";

const COURSE_FIELDS = Object.freeze([
  "name",
  "teacher",
  "color",
  "room",
  "credits",
  "platform_name",
  "platform_url",
  "common_links",
  "packing_items",
  "notes",
  "sort_order",
]);

const RULE_FIELDS = Object.freeze([
  "weekday",
  "start_time",
  "end_time",
  "week_pattern",
  "week_numbers",
  "location",
  "online_url",
]);

function text(value) {
  return String(value ?? "").trim();
}

function assertOperationId(operationId) {
  const normalized = text(operationId);
  if (!normalized) throw new TypeError("operationId is required for semester copy deduplication");
  return normalized.slice(0, 200);
}

function cloneFields(source, fields) {
  return Object.fromEntries(fields.map((field) => [field, structuredClone(source?.[field] ?? null)]));
}

function mutationId(operationId, entityType, entityId) {
  return stablePlanId("flowday-semester-copy-mutation-v1", operationId, entityType, entityId);
}

function operation(entityType, value) {
  return Object.freeze({
    action: "upsert",
    entityType,
    id: value.id,
    value: Object.freeze(value),
  });
}

function shiftedBound(value, sourceSemester, targetSemester) {
  if (!value) return null;
  const shifted = addSemesterDays(
    targetSemester.start_date,
    dayOffset(sourceSemester.start_date, String(value).slice(0, 10)),
  );
  if (shifted < targetSemester.start_date) return targetSemester.start_date;
  if (shifted > targetSemester.end_date) return targetSemester.end_date;
  return shifted;
}

export function buildSemesterCopyPlan({
  sourceSemester,
  targetSemester,
  courses = [],
  scheduleRules = [],
  accountId,
  operationId,
  now = new Date().toISOString(),
} = {}) {
  const dedupeId = assertOperationId(operationId);
  const source = normalizeSemesterEntity(sourceSemester, { accountId, now });
  if (source.deleted_at) throw new Error("已刪除的學期不可複製");
  const targetId = text(targetSemester?.id)
    || stablePlanId("flowday-semester-copy-target-v1", accountId, dedupeId, source.id);
  const target = normalizeSemesterEntity({
    ...targetSemester,
    id: targetId,
    user_id: accountId,
    is_active: false,
    archived_at: null,
    deleted_at: null,
    client_mutation_id: mutationId(dedupeId, "semesters", targetId),
    created_at: now,
    updated_at: now,
    revision: 0,
  }, { accountId, now });
  if (target.id === source.id) throw new Error("新學期不可覆蓋來源學期");

  const sourceCourses = courses.filter((course) => (
    course
    && !course.deleted_at
    && course.semester_id === source.id
  ));
  sourceCourses.forEach((course) => {
    if (course.user_id && course.user_id !== accountId) {
      throw new Error("來源課程不屬於目前帳號");
    }
    if (!text(course.id) || !text(course.name)) {
      throw new Error("來源課程缺少必要識別或名稱");
    }
  });
  const courseIdMap = new Map();
  const copiedCourses = sourceCourses.map((course) => {
    const id = stablePlanId(
      "flowday-semester-copy-course-v1",
      accountId,
      dedupeId,
      course.id,
    );
    courseIdMap.set(course.id, id);
    return Object.freeze({
      id,
      user_id: accountId,
      ...cloneFields(course, COURSE_FIELDS),
      semester_id: target.id,
      schedule: [],
      pinned: false,
      archived_at: null,
      created_at: now,
      updated_at: now,
      revision: 0,
      deleted_at: null,
      client_mutation_id: mutationId(dedupeId, "courses", id),
      last_modified_device_id: null,
    });
  });

  const sourceRules = scheduleRules
    .filter((rule) => (
      rule
      && !rule.deleted_at
      && rule.semester_id === source.id
      && courseIdMap.has(rule.course_id)
    ));
  sourceRules.forEach((rule) => {
    if (rule.user_id && rule.user_id !== accountId) {
      throw new Error("來源課表不屬於目前帳號");
    }
  });
  const copiedRules = sourceRules
    .map((rawRule) => {
      const rule = normalizeCourseScheduleRule(rawRule, { accountId });
      const id = stablePlanId(
        "flowday-semester-copy-rule-v1",
        accountId,
        dedupeId,
        rule.id,
      );
      return Object.freeze({
        id,
        user_id: accountId,
        course_id: courseIdMap.get(rule.course_id),
        semester_id: target.id,
        ...cloneFields(rule, RULE_FIELDS),
        valid_from: shiftedBound(rule.valid_from, source, target),
        valid_until: shiftedBound(rule.valid_until, source, target),
        created_at: now,
        updated_at: now,
        revision: 0,
        deleted_at: null,
        client_mutation_id: mutationId(dedupeId, "course_schedule_rules", id),
        last_modified_device_id: null,
      });
    });

  return Object.freeze({
    id: stablePlanId("flowday-semester-copy-plan-v1", accountId, dedupeId),
    status: "ready",
    targetThingId: target.id,
    sourceSemesterId: source.id,
    targetSemesterId: target.id,
    draft: true,
    copiedCourseCount: copiedCourses.length,
    copiedScheduleRuleCount: copiedRules.length,
    // 正式作業、完成狀態及臨時異動刻意不在交易內。
    excludedEntityTypes: Object.freeze([
      "things",
      "assignments",
      "assignment_details",
      "assignment_blocks",
      "item_blocks",
      "course_occurrence_exceptions",
    ]),
    operations: Object.freeze([
      operation("semesters", target),
      ...copiedCourses.map((course) => operation("courses", course)),
      ...copiedRules.map((rule) => operation("course_schedule_rules", rule)),
    ]),
  });
}
