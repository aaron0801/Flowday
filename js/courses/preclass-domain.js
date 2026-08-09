import { normalizeThingEntity } from "../domain/thing-contract.js";
import {
  normalizeCourseTime,
  normalizeLocalDateKey,
} from "./schedule-domain.js";

export const PRECLASS_SOURCE_TYPES = Object.freeze({
  courseTemplate: "preclass-course-template",
  occurrence: "preclass-course-occurrence",
  templateItem: "preclass-packing-template",
  occurrenceItem: "preclass-packing-occurrence",
  eventItem: "preclass-packing-event",
  templateOverride: "preclass-packing-override",
});

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value, maximum = 2_000) {
  return String(value ?? "").trim().slice(0, maximum);
}

function requiredText(value, label, maximum = 2_000) {
  const normalized = text(value, maximum);
  if (!normalized) throw new TypeError(`${label} is required`);
  return normalized;
}

function assertUuid(value, label) {
  const normalized = requiredText(value, label, 64);
  if (!UUID_PATTERN.test(normalized)) throw new TypeError(`${label} must be a UUID`);
  return normalized.toLowerCase();
}

function fnv1a(value, seed) {
  let hash = seed >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
    hash ^= hash >>> 13;
  }
  return hash >>> 0;
}

/**
 * 產生可重現的 RFC 4122 外形 UUID，僅用作本機／雲端 stable entity id。
 * 這不是安全雜湊，也不可用於憑證或任何密碼學用途。
 */
export function stablePreclassUuid(namespace, value) {
  const input = `${requiredText(namespace, "namespace", 200)}\u0000${requiredText(value, "value", 4_000)}`;
  const words = [
    fnv1a(input, 0x811c9dc5),
    fnv1a(input, 0x9e3779b9),
    fnv1a(input, 0x85ebca6b),
    fnv1a(input, 0xc2b2ae35),
  ];
  const bytes = words.flatMap((word) => [
    (word >>> 24) & 0xff,
    (word >>> 16) & 0xff,
    (word >>> 8) & 0xff,
    word & 0xff,
  ]);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function courseOccurrenceKey(occurrence = {}) {
  const ruleId = requiredText(
    occurrence.scheduleRuleId ?? occurrence.schedule_rule_id ?? occurrence.sourceId,
    "schedule rule id",
    128,
  );
  const originalDate = normalizeLocalDateKey(
    occurrence.originalDate
      ?? occurrence.original_date
      ?? occurrence.date
      ?? occurrence.startDate,
    { required: true, label: "occurrence original date" },
  );
  return `${ruleId}|${originalDate}`;
}

export function coursePackingTemplateThingId(courseId) {
  return stablePreclassUuid("flowday:preclass:course-template:v1", assertUuid(courseId, "course id"));
}

export function courseOccurrenceThingId(occurrence) {
  return stablePreclassUuid("flowday:preclass:course-occurrence:v1", courseOccurrenceKey(occurrence));
}

export function carryOverrideItemId(occurrenceThingId, templateItemId) {
  return stablePreclassUuid(
    "flowday:preclass:carry-override:v1",
    `${assertUuid(occurrenceThingId, "occurrence thing id")}|${assertUuid(templateItemId, "template item id")}`,
  );
}

export function normalizeCarryItemContent(value) {
  return requiredText(value, "packing item content", 500).replace(/\s+/g, " ");
}

function cleanMutationFields(value) {
  const result = structuredClone(value);
  delete result.client_mutation_id;
  delete result._accountId;
  delete result._entityType;
  delete result._key;
  return result;
}

function normalizedContainerThing(input, {
  accountId,
  id,
  source,
  legacySourceType,
  legacyPayload,
  now,
} = {}) {
  const thing = normalizeThingEntity({
    ...input,
    id,
    user_id: accountId,
    type: "course-session",
    status: "planned",
    source,
    client_mutation_id: stablePreclassUuid("flowday:preclass:initial-mutation:v1", id),
  }, {
    accountId,
    now,
    generateId: () => id,
  });
  return Object.freeze(cleanMutationFields({
    ...thing,
    legacy_source_type: legacySourceType,
    legacy_source_id: id,
    legacy_payload: structuredClone(legacyPayload),
  }));
}

export function createCoursePackingTemplateThing(course = {}, {
  accountId,
  now = new Date().toISOString(),
} = {}) {
  const courseId = assertUuid(course.id, "course id");
  const id = coursePackingTemplateThingId(courseId);
  return normalizedContainerThing({
    title: `${requiredText(course.name, "course name", 500)}攜帶清單`,
    course_id: courseId,
  }, {
    accountId,
    id,
    source: PRECLASS_SOURCE_TYPES.courseTemplate,
    legacySourceType: PRECLASS_SOURCE_TYPES.courseTemplate,
    legacyPayload: { course_id: courseId },
    now,
  });
}

export function createCourseOccurrenceThing(occurrence = {}, {
  accountId,
  course = {},
  now = new Date().toISOString(),
} = {}) {
  const courseId = assertUuid(
    occurrence.courseId ?? occurrence.course_id ?? course.id,
    "course id",
  );
  const id = courseOccurrenceThingId(occurrence);
  const date = normalizeLocalDateKey(occurrence.date ?? occurrence.startDate, {
    required: true,
    label: "occurrence date",
  });
  const startTime = normalizeCourseTime(occurrence.startTime ?? occurrence.start_time, {
    required: true,
    label: "occurrence start time",
  });
  const endTime = normalizeCourseTime(occurrence.endTime ?? occurrence.end_time, {
    required: true,
    label: "occurrence end time",
  });
  return normalizedContainerThing({
    title: requiredText(occurrence.courseName ?? course.name, "course name", 500),
    course_id: courseId,
    start_date: date,
    start_time: startTime,
    end_date: date,
    end_time: endTime,
    location: text(occurrence.location ?? occurrence.room, 500) || null,
    notes: text(occurrence.notes, 2_000) || null,
  }, {
    accountId,
    id,
    source: PRECLASS_SOURCE_TYPES.occurrence,
    legacySourceType: PRECLASS_SOURCE_TYPES.occurrence,
    legacyPayload: {
      occurrence_key: courseOccurrenceKey(occurrence),
      schedule_rule_id: requiredText(
        occurrence.scheduleRuleId ?? occurrence.schedule_rule_id ?? occurrence.sourceId,
        "schedule rule id",
        128,
      ),
      original_date: normalizeLocalDateKey(
        occurrence.originalDate ?? occurrence.original_date ?? date,
        { required: true, label: "occurrence original date" },
      ),
      exception_id: text(occurrence.exceptionId ?? occurrence.exception_id, 128) || null,
      exception_type: text(occurrence.exceptionType ?? occurrence.exception_type, 80) || null,
    },
    now,
  });
}

export function normalizePackingItem(input = {}, {
  accountId,
  targetThingId,
  sourceType = PRECLASS_SOURCE_TYPES.occurrenceItem,
  id = input.id,
  completed = input.completed,
  sortOrder = input.sort_order ?? input.sortOrder,
} = {}) {
  const thingId = assertUuid(targetThingId ?? input.thing_id ?? input.thingId, "target thing id");
  const content = normalizeCarryItemContent(input.content ?? input.title ?? input.value);
  const itemId = id
    ? assertUuid(id, "packing item id")
    : stablePreclassUuid("flowday:preclass:carry-item:v1", `${thingId}|${content.toLocaleLowerCase("zh-Hant")}`);
  return Object.freeze({
    id: itemId,
    user_id: requiredText(accountId ?? input.user_id, "account id", 128),
    thing_id: thingId,
    stage_id: null,
    block_type: "packing-item",
    content,
    completed: Boolean(completed),
    scheduled_date: null,
    due_date: null,
    due_time: null,
    estimated_minutes: null,
    actual_minutes: null,
    assignee: null,
    dependency_ids: [],
    sort_order: Number.isFinite(Number(sortOrder)) ? Math.trunc(Number(sortOrder)) : 0,
    confidence: null,
    source_text: text(input.source_text ?? input.sourceText, 2_000) || null,
    legacy_source_type: sourceType,
    legacy_source_id: itemId,
    deleted_at: null,
  });
}

export function createPackingOverride(templateItem = {}, occurrenceThingId, {
  accountId,
  completed,
} = {}) {
  const templateId = assertUuid(templateItem.id, "template item id");
  const targetId = assertUuid(occurrenceThingId, "occurrence thing id");
  return normalizePackingItem({
    content: templateItem.content,
    source_text: templateItem.source_text,
    completed,
    sort_order: templateItem.sort_order,
  }, {
    accountId,
    targetThingId: targetId,
    sourceType: PRECLASS_SOURCE_TYPES.templateOverride,
    id: carryOverrideItemId(targetId, templateId),
    completed,
  });
}

export function normalizePackingReminder(input = {}, {
  accountId,
  targetThingId,
} = {}) {
  const thingId = assertUuid(targetThingId ?? input.thing_id ?? input.thingId, "target thing id");
  const triggerType = input.trigger_type ?? input.triggerType ?? "relative";
  if (!['relative', 'absolute'].includes(triggerType)) {
    throw new TypeError("packing reminder trigger type is unsupported");
  }
  const offsetMinutes = triggerType === "relative" ? Number(input.offset_minutes ?? input.offsetMinutes) : null;
  if (triggerType === "relative" && (!Number.isInteger(offsetMinutes) || offsetMinutes < 0 || offsetMinutes > 525_600)) {
    throw new TypeError("relative packing reminder requires a valid offset");
  }
  const rawScheduledFor = input.scheduled_for ?? input.scheduledFor;
  const scheduledFor = triggerType === "absolute" && rawScheduledFor
    ? new Date(rawScheduledFor)
    : null;
  if (triggerType === "absolute" && (!scheduledFor || Number.isNaN(scheduledFor.getTime()))) {
    throw new TypeError("absolute packing reminder requires a valid time");
  }
  const identity = triggerType === "relative"
    ? `relative:${offsetMinutes}`
    : `absolute:${scheduledFor.toISOString()}`;
  const id = input.id
    ? assertUuid(input.id, "packing reminder id")
    : stablePreclassUuid("flowday:preclass:packing-reminder:v1", `${thingId}|${identity}`);
  return Object.freeze({
    id,
    user_id: requiredText(accountId ?? input.user_id, "account id", 128),
    thing_id: thingId,
    trigger_type: triggerType,
    offset_minutes: offsetMinutes,
    scheduled_for: scheduledFor?.toISOString() ?? null,
    enabled: input.enabled !== false,
    acknowledged_at: input.acknowledged_at ?? null,
    snoozed_until: input.snoozed_until ?? null,
    deleted_at: null,
  });
}
