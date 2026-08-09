import { localDateKey } from "../utils/date.js";
import {
  PRECLASS_SOURCE_TYPES,
  carryOverrideItemId,
  courseOccurrenceThingId,
  coursePackingTemplateThingId,
} from "./preclass-domain.js";

function text(value) {
  return String(value ?? "").trim();
}

function clockKey(reference) {
  const date = reference instanceof Date ? reference : new Date(reference);
  if (Number.isNaN(date.getTime())) throw new TypeError("reference time is invalid");
  return `${localDateKey(date)}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function occurrenceDateTime(occurrence, role = "start") {
  const date = text(occurrence.date ?? occurrence.startDate).slice(0, 10);
  const time = text(
    role === "end"
      ? occurrence.endTime ?? occurrence.end_time ?? occurrence.startTime ?? occurrence.start_time
      : occurrence.startTime ?? occurrence.start_time,
  ).slice(0, 5);
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? `${date}T${/^\d{2}:\d{2}$/.test(time) ? time : role === "end" ? "23:59" : "00:00"}`
    : "";
}

export function selectNextCourseOccurrence(occurrences = [], {
  reference = new Date(),
  includeCurrent = true,
} = {}) {
  const nowKey = clockKey(reference);
  const candidates = occurrences.filter((occurrence) => {
    if (!occurrence || occurrence.deleted_at || occurrence.cancelled || occurrence.status === "cancelled") {
      return false;
    }
    const start = occurrenceDateTime(occurrence, "start");
    const end = occurrenceDateTime(occurrence, "end");
    if (!start || !end) return false;
    return includeCurrent ? end >= nowKey : start >= nowKey;
  });
  candidates.sort((left, right) => (
    occurrenceDateTime(left, "start").localeCompare(occurrenceDateTime(right, "start"))
    || text(left.courseName).localeCompare(text(right.courseName), "zh-Hant")
    || text(left.id).localeCompare(text(right.id))
  ));
  return candidates.length ? Object.freeze(structuredClone(candidates[0])) : null;
}

export function selectUnfinishedCourseAssignments({
  things = [],
  itemBlocks = [],
  courseId,
} = {}) {
  const blocksByThing = new Map();
  itemBlocks.filter((block) => (
    block && !block.deleted_at && block.block_type === "task" && !block.completed
  )).forEach((block) => {
    const list = blocksByThing.get(block.thing_id) ?? [];
    list.push(block);
    blocksByThing.set(block.thing_id, list);
  });
  return Object.freeze(things.filter((thing) => (
    thing
    && !thing.deleted_at
    && thing.type === "assignment"
    && thing.course_id === courseId
    && !["completed", "cancelled", "archived"].includes(thing.status)
  )).sort((left, right) => (
    text(left.due_date || "9999-12-31").localeCompare(text(right.due_date || "9999-12-31"))
    || text(left.due_time || "23:59").localeCompare(text(right.due_time || "23:59"))
    || text(left.title).localeCompare(text(right.title), "zh-Hant")
    || text(left.id).localeCompare(text(right.id))
  )).map((thing) => {
    const tasks = [...(blocksByThing.get(thing.id) ?? [])].sort((left, right) => (
      Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      || text(left.id).localeCompare(text(right.id))
    ));
    return Object.freeze({
      id: thing.id,
      title: thing.title,
      status: thing.status,
      priority: thing.priority,
      dueDate: thing.due_date ?? null,
      dueTime: thing.due_time ?? null,
      nextTask: tasks[0]
        ? Object.freeze({ id: tasks[0].id, content: tasks[0].content })
        : null,
      remainingTaskCount: tasks.length,
    });
  }));
}

function activePackingBlocks(itemBlocks, thingId) {
  return itemBlocks.filter((block) => (
    block
    && !block.deleted_at
    && block.thing_id === thingId
    && block.block_type === "packing-item"
  ));
}

function activeReminders(thingReminders, thingIds) {
  const ids = new Set(thingIds.filter(Boolean));
  return Object.freeze(thingReminders.filter((row) => (
    row && !row.deleted_at && ids.has(row.thing_id)
  )).sort((left, right) => (
    Number(right.enabled) - Number(left.enabled)
    || text(left.scheduled_for).localeCompare(text(right.scheduled_for))
    || Number(left.offset_minutes ?? 0) - Number(right.offset_minutes ?? 0)
    || text(left.id).localeCompare(text(right.id))
  )).map((row) => Object.freeze(structuredClone(row))));
}

function activeResources(itemLinks, thingIds) {
  const ids = new Set(thingIds.filter(Boolean));
  return Object.freeze(itemLinks.filter((row) => (
    row && !row.deleted_at && ids.has(row.thing_id)
  )).sort((left, right) => (
    Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
    || text(left.id).localeCompare(text(right.id))
  )).map((row) => Object.freeze({
    id: row.id,
    label: row.label ?? "相關連結",
    url: row.url,
  })));
}

export function selectCarryItemsForOccurrence({
  occurrence,
  itemBlocks = [],
  thingReminders = [],
  itemLinks = [],
} = {}) {
  if (!occurrence) {
    return Object.freeze({
      occurrenceThingId: null,
      courseTemplateThingId: null,
      items: Object.freeze([]),
      reminders: Object.freeze([]),
      resources: Object.freeze([]),
    });
  }
  const occurrenceTargetId = courseOccurrenceThingId(occurrence);
  const templateTargetId = coursePackingTemplateThingId(occurrence.courseId ?? occurrence.course_id);
  const templates = activePackingBlocks(itemBlocks, templateTargetId)
    .filter((block) => block.legacy_source_type !== PRECLASS_SOURCE_TYPES.templateOverride);
  const occurrenceBlocks = activePackingBlocks(itemBlocks, occurrenceTargetId);
  const expectedOverrides = new Map(templates.map((template) => [
    carryOverrideItemId(occurrenceTargetId, template.id),
    template,
  ]));
  const overrideMap = new Map(occurrenceBlocks.filter((block) => (
    block.legacy_source_type === PRECLASS_SOURCE_TYPES.templateOverride
      || expectedOverrides.has(block.id)
  )).map((block) => [block.id, block]));
  const templateItems = templates.map((template) => {
    const overrideId = carryOverrideItemId(occurrenceTargetId, template.id);
    const override = overrideMap.get(overrideId);
    return Object.freeze({
      id: template.id,
      sourceItemId: template.id,
      stateItemId: override?.id ?? null,
      targetThingId: occurrenceTargetId,
      content: template.content,
      completed: Boolean(override?.completed),
      recurring: true,
      occurrenceSpecific: false,
      sortOrder: Number(template.sort_order ?? 0),
    });
  });
  const directItems = occurrenceBlocks.filter((block) => !overrideMap.has(block.id)).map((block) => Object.freeze({
    id: block.id,
    sourceItemId: block.id,
    stateItemId: block.id,
    targetThingId: occurrenceTargetId,
    content: block.content,
    completed: Boolean(block.completed),
    recurring: false,
    occurrenceSpecific: true,
    sortOrder: Number(block.sort_order ?? 0),
  }));
  const items = [...templateItems, ...directItems].sort((left, right) => (
    left.sortOrder - right.sortOrder
    || Number(left.occurrenceSpecific) - Number(right.occurrenceSpecific)
    || text(left.content).localeCompare(text(right.content), "zh-Hant")
    || text(left.id).localeCompare(text(right.id))
  ));
  return Object.freeze({
    occurrenceThingId: occurrenceTargetId,
    courseTemplateThingId: templateTargetId,
    items: Object.freeze(items),
    reminders: activeReminders(thingReminders, [templateTargetId, occurrenceTargetId]),
    resources: activeResources(itemLinks, [templateTargetId, occurrenceTargetId]),
  });
}

export function selectCarryItemsForThing({
  thingId,
  itemBlocks = [],
  thingReminders = [],
  itemLinks = [],
} = {}) {
  if (!text(thingId)) {
    return Object.freeze({
      thingId: null,
      items: Object.freeze([]),
      reminders: Object.freeze([]),
      resources: Object.freeze([]),
    });
  }
  const items = activePackingBlocks(itemBlocks, thingId).sort((left, right) => (
    Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
    || text(left.content).localeCompare(text(right.content), "zh-Hant")
    || text(left.id).localeCompare(text(right.id))
  )).map((block) => Object.freeze({
    id: block.id,
    sourceItemId: block.id,
    stateItemId: block.id,
    targetThingId: thingId,
    content: block.content,
    completed: Boolean(block.completed),
    recurring: false,
    occurrenceSpecific: true,
    sortOrder: Number(block.sort_order ?? 0),
  }));
  return Object.freeze({
    thingId,
    items: Object.freeze(items),
    reminders: activeReminders(thingReminders, [thingId]),
    resources: activeResources(itemLinks, [thingId]),
  });
}

export function selectPreclassCard({
  occurrences = [],
  courses = [],
  things = [],
  itemBlocks = [],
  thingReminders = [],
  itemLinks = [],
  reference = new Date(),
} = {}) {
  const occurrence = selectNextCourseOccurrence(occurrences, { reference });
  if (!occurrence) return null;
  const courseId = occurrence.courseId ?? occurrence.course_id;
  const course = courses.find((row) => row && !row.deleted_at && row.id === courseId) ?? null;
  const carry = selectCarryItemsForOccurrence({
    occurrence,
    itemBlocks,
    thingReminders,
    itemLinks,
  });
  const assignments = selectUnfinishedCourseAssignments({ things, itemBlocks, courseId });
  return Object.freeze({
    id: `preclass:${occurrence.id ?? carry.occurrenceThingId}`,
    occurrence: Object.freeze(structuredClone(occurrence)),
    courseId,
    courseName: occurrence.courseName ?? course?.name ?? "",
    courseColor: occurrence.courseColor ?? course?.color ?? "",
    teacher: course?.teacher ?? course?.teacher_name ?? "",
    date: occurrence.date ?? occurrence.startDate,
    startTime: occurrence.startTime ?? occurrence.start_time,
    endTime: occurrence.endTime ?? occurrence.end_time,
    room: occurrence.location ?? occurrence.room ?? course?.room ?? "",
    onlineUrl: occurrence.onlineUrl ?? occurrence.online_url ?? course?.online_url ?? "",
    changed: Boolean(occurrence.changed),
    changeType: occurrence.exceptionType ?? occurrence.exception_type ?? null,
    assignments,
    carryItems: carry.items,
    reminders: carry.reminders,
    resources: carry.resources,
    occurrenceThingId: carry.occurrenceThingId,
    courseTemplateThingId: carry.courseTemplateThingId,
  });
}
