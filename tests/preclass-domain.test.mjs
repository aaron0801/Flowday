import test from "node:test";
import assert from "node:assert/strict";

import {
  PRECLASS_SOURCE_TYPES,
  carryOverrideItemId,
  courseOccurrenceKey,
  courseOccurrenceThingId,
  coursePackingTemplateThingId,
  createCourseOccurrenceThing,
  createCoursePackingTemplateThing,
  createPackingOverride,
  normalizePackingItem,
  normalizePackingReminder,
  stablePreclassUuid,
} from "../js/courses/preclass-domain.js";
import {
  selectCarryItemsForOccurrence,
  selectCarryItemsForThing,
  selectNextCourseOccurrence,
  selectPreclassCard,
  selectUnfinishedCourseAssignments,
} from "../js/courses/preclass-selectors.js";

const USER = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";
const RULE = "33333333-3333-4333-8333-333333333333";
const ASSIGNMENT = "44444444-4444-4444-8444-444444444444";
const TASK = "55555555-5555-4555-8555-555555555555";
const EVENT = "66666666-6666-4666-8666-666666666666";
const LINK = "77777777-7777-4777-8777-777777777777";
const NOW = "2026-09-08T08:00:00.000Z";

function occurrence(extra = {}) {
  return {
    id: `course-occurrence:${RULE}:2026-09-09`,
    scheduleRuleId: RULE,
    courseId: COURSE,
    courseName: "視覺設計",
    courseColor: "blue",
    originalDate: "2026-09-09",
    date: "2026-09-09",
    startTime: "10:10",
    endTime: "12:00",
    location: "N001",
    onlineUrl: "https://example.test/class",
    status: "scheduled",
    cancelled: false,
    ...extra,
  };
}

test("stable preclass UUID 對同一來源可重現，且符合 UUID 格式", () => {
  const first = stablePreclassUuid("course", COURSE);
  const second = stablePreclassUuid("course", COURSE);
  const different = stablePreclassUuid("course", RULE);
  assert.equal(first, second);
  assert.notEqual(first, different);
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("堂次 stable key 使用原始日期，改期不會建立第二份 recurrence 狀態", () => {
  const original = occurrence();
  const moved = occurrence({
    date: "2026-09-11",
    startTime: "18:00",
    endTime: "20:00",
    status: "moved",
    exceptionType: "moved",
  });
  assert.equal(courseOccurrenceKey(original), `${RULE}|2026-09-09`);
  assert.equal(courseOccurrenceKey(moved), `${RULE}|2026-09-09`);
  assert.equal(courseOccurrenceThingId(original), courseOccurrenceThingId(moved));
});

test("課程模板與指定堂次容器沿用 canonical Thing，且不改寫課表 recurrence", () => {
  const course = { id: COURSE, name: "視覺設計" };
  const template = createCoursePackingTemplateThing(course, { accountId: USER, now: NOW });
  const session = createCourseOccurrenceThing(occurrence(), { accountId: USER, course, now: NOW });
  assert.equal(template.id, coursePackingTemplateThingId(COURSE));
  assert.equal(template.type, "course-session");
  assert.equal(template.source, PRECLASS_SOURCE_TYPES.courseTemplate);
  assert.equal(template.start_date, null);
  assert.equal(session.id, courseOccurrenceThingId(occurrence()));
  assert.equal(session.source, PRECLASS_SOURCE_TYPES.occurrence);
  assert.equal(session.start_date, "2026-09-09");
  assert.equal(session.legacy_payload.original_date, "2026-09-09");
  assert.equal(Object.hasOwn(session, "client_mutation_id"), false);
});

test("packing item 與 reminder 使用不同 canonical entity，不互相保存狀態", () => {
  const target = courseOccurrenceThingId(occurrence());
  const item = normalizePackingItem({ content: "  色票   與筆記本  " }, {
    accountId: USER,
    targetThingId: target,
  });
  const reminder = normalizePackingReminder({ offsetMinutes: 120 }, {
    accountId: USER,
    targetThingId: target,
  });
  assert.equal(item.block_type, "packing-item");
  assert.equal(item.content, "色票 與筆記本");
  assert.equal(Object.hasOwn(item, "offset_minutes"), false);
  assert.equal(reminder.trigger_type, "relative");
  assert.equal(reminder.offset_minutes, 120);
  assert.equal(Object.hasOwn(reminder, "completed"), false);
  assert.throws(() => normalizePackingReminder({ triggerType: "absolute" }, {
    accountId: USER,
    targetThingId: target,
  }), /valid time/);
});

test("課程模板 completion override 具有指定堂次 stable id", () => {
  const template = normalizePackingItem({ content: "色票" }, {
    accountId: USER,
    targetThingId: coursePackingTemplateThingId(COURSE),
    sourceType: PRECLASS_SOURCE_TYPES.templateItem,
  });
  const occurrenceTarget = courseOccurrenceThingId(occurrence());
  const override = createPackingOverride(template, occurrenceTarget, {
    accountId: USER,
    completed: true,
  });
  assert.equal(override.id, carryOverrideItemId(occurrenceTarget, template.id));
  assert.equal(override.thing_id, occurrenceTarget);
  assert.equal(override.completed, true);
  assert.equal(override.legacy_source_type, PRECLASS_SOURCE_TYPES.templateOverride);
  assert.equal(template.completed, false);
});

test("下一堂課略過停課，並在課程進行中保留目前堂次", () => {
  const cancelled = occurrence({
    id: "cancelled",
    date: "2026-09-08",
    originalDate: "2026-09-08",
    startTime: "08:00",
    endTime: "09:00",
    cancelled: true,
    status: "cancelled",
  });
  const current = occurrence({
    id: "current",
    date: "2026-09-08",
    originalDate: "2026-09-08",
    startTime: "10:00",
    endTime: "12:00",
  });
  const future = occurrence({ id: "future" });
  assert.equal(selectNextCourseOccurrence(
    [future, cancelled, current],
    { reference: new Date(2026, 8, 8, 10, 30) },
  ).id, "current");
  assert.equal(selectNextCourseOccurrence(
    [cancelled],
    { reference: new Date(2026, 8, 8, 7, 0) },
  ), null);
});

test("未完成課程作業只從 canonical things 與 item_blocks 推導", () => {
  const assignments = selectUnfinishedCourseAssignments({
    courseId: COURSE,
    things: [
      { id: ASSIGNMENT, type: "assignment", course_id: COURSE, title: "海報", status: "in-progress", due_date: "2026-09-10" },
      { id: "done", type: "assignment", course_id: COURSE, title: "已完成", status: "completed" },
      { id: "other", type: "assignment", course_id: RULE, title: "其他課", status: "not-started" },
    ],
    itemBlocks: [
      { id: TASK, thing_id: ASSIGNMENT, block_type: "task", content: "整理色票", completed: false, sort_order: 1 },
    ],
  });
  assert.equal(assignments.length, 1);
  assert.equal(assignments[0].id, ASSIGNMENT);
  assert.equal(assignments[0].nextTask.content, "整理色票");
});

test("指定堂次 selector 合併課程模板與 occurrence override，不污染模板", () => {
  const templateThingId = coursePackingTemplateThingId(COURSE);
  const occurrenceThingId = courseOccurrenceThingId(occurrence());
  const template = normalizePackingItem({ content: "色票", sort_order: 1 }, {
    accountId: USER,
    targetThingId: templateThingId,
    sourceType: PRECLASS_SOURCE_TYPES.templateItem,
  });
  const override = createPackingOverride(template, occurrenceThingId, {
    accountId: USER,
    completed: true,
  });
  const direct = normalizePackingItem({ content: "老師指定海報", sort_order: 2 }, {
    accountId: USER,
    targetThingId: occurrenceThingId,
  });
  const result = selectCarryItemsForOccurrence({
    occurrence: occurrence(),
    itemBlocks: [template, override, direct],
    thingReminders: [{
      id: EVENT,
      thing_id: occurrenceThingId,
      enabled: true,
      offset_minutes: 120,
    }],
    itemLinks: [{ id: LINK, thing_id: occurrenceThingId, label: "課程連結", url: "https://example.test" }],
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].content, "色票");
  assert.equal(result.items[0].completed, true);
  assert.equal(result.items[0].recurring, true);
  assert.equal(result.items[1].occurrenceSpecific, true);
  assert.equal(template.completed, false);
  assert.equal(result.reminders.length, 1);
  assert.equal(result.resources[0].label, "課程連結");

  const followingWeek = selectCarryItemsForOccurrence({
    occurrence: occurrence({
      id: `course-occurrence:${RULE}:2026-09-16`,
      originalDate: "2026-09-16",
      date: "2026-09-16",
    }),
    itemBlocks: [template, override],
  });
  assert.equal(followingWeek.items[0].completed, false);
});

test("一般事件可使用同一 packing item selector，空 id 則回傳純空集合", () => {
  const eventItem = normalizePackingItem({ content: "學生證" }, {
    accountId: USER,
    targetThingId: EVENT,
  });
  const selected = selectCarryItemsForThing({
    thingId: EVENT,
    itemBlocks: [eventItem],
  });
  assert.equal(selected.items.length, 1);
  assert.equal(selected.items[0].content, "學生證");
  assert.deepEqual(selectCarryItemsForThing({}).items, []);
});

test("課前卡片整合老師、教室、URL、未完成作業與攜帶物品；無課則為 null", () => {
  const template = normalizePackingItem({ content: "色票" }, {
    accountId: USER,
    targetThingId: coursePackingTemplateThingId(COURSE),
    sourceType: PRECLASS_SOURCE_TYPES.templateItem,
  });
  const result = selectPreclassCard({
    occurrences: [occurrence()],
    courses: [{ id: COURSE, name: "視覺設計", teacher: "陳老師", room: "N009" }],
    things: [{ id: ASSIGNMENT, type: "assignment", course_id: COURSE, title: "海報", status: "not-started" }],
    itemBlocks: [template],
    reference: new Date(2026, 8, 8, 8, 0),
  });
  assert.equal(result.courseName, "視覺設計");
  assert.equal(result.teacher, "陳老師");
  assert.equal(result.room, "N001");
  assert.equal(result.onlineUrl, "https://example.test/class");
  assert.equal(result.assignments.length, 1);
  assert.equal(result.carryItems.length, 1);
  assert.equal(selectPreclassCard({ occurrences: [] }), null);
});
