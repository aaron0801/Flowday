import { executeTransactionPlan } from "../data/transaction-plans.js";
import { localDateKey, parseLocalDate } from "../utils/date.js";
import { createCourseScheduleService } from "./schedule-service.js";
import {
  PRECLASS_SOURCE_TYPES,
  courseOccurrenceThingId,
  coursePackingTemplateThingId,
  createCourseOccurrenceThing,
  createCoursePackingTemplateThing,
  createPackingOverride,
  normalizePackingItem,
  normalizePackingReminder,
} from "./preclass-domain.js";
import {
  selectCarryItemsForOccurrence,
  selectCarryItemsForThing,
  selectPreclassCard,
} from "./preclass-selectors.js";

function assertRepository(repository) {
  if (
    !repository?.accountId
    || typeof repository.get !== "function"
    || typeof repository.list !== "function"
    || typeof repository.mutateBatch !== "function"
  ) {
    throw new TypeError("課前準備服務需要已初始化的 Flowday repository");
  }
}

function cleanEntity(entity) {
  const value = structuredClone(entity);
  delete value.client_mutation_id;
  delete value._accountId;
  delete value._entityType;
  delete value._key;
  return value;
}

function operation(entityType, value, action = "upsert") {
  return Object.freeze({
    action,
    entityType,
    id: value.id,
    value: Object.freeze(cleanEntity(value)),
  });
}

function plan(operations, targetThingId) {
  return Object.freeze({
    status: "ready",
    targetThingId,
    operations: Object.freeze(operations),
  });
}

function sameFields(left, right, fields) {
  return fields.every((field) => JSON.stringify(left?.[field] ?? null) === JSON.stringify(right?.[field] ?? null));
}

function addDays(dateKey, amount) {
  const date = parseLocalDate(dateKey);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + amount);
  return localDateKey(date);
}

export function createPreclassService(repository, {
  now = () => new Date(),
} = {}) {
  assertRepository(repository);
  const schedules = createCourseScheduleService(repository);

  function course(courseId) {
    const value = repository.get("courses", courseId);
    if (!value) throw new Error("課程不存在，無法建立課前準備");
    if (value.user_id && value.user_id !== repository.accountId) {
      throw new Error("課程不屬於目前帳號");
    }
    return value;
  }

  function thing(thingId) {
    const value = repository.get("things", thingId);
    if (!value) throw new Error("關聯事件不存在，無法建立攜帶物品");
    if (value.user_id && value.user_id !== repository.accountId) {
      throw new Error("關聯事件不屬於目前帳號");
    }
    return value;
  }

  function occurrenceContainer(occurrence) {
    const targetId = courseOccurrenceThingId(occurrence);
    const existing = repository.get("things", targetId, { includeDeleted: true });
    if (existing && !existing.deleted_at) return { targetId, existing, createOperation: null };
    const relatedCourse = course(occurrence.courseId ?? occurrence.course_id);
    const entity = createCourseOccurrenceThing(occurrence, {
      accountId: repository.accountId,
      course: relatedCourse,
      now: now().toISOString(),
    });
    return {
      targetId,
      existing,
      createOperation: operation("things", { ...existing, ...entity, deleted_at: null }),
    };
  }

  function courseTemplateContainer(courseId) {
    const targetId = coursePackingTemplateThingId(courseId);
    const existing = repository.get("things", targetId, { includeDeleted: true });
    if (existing && !existing.deleted_at) return { targetId, existing, createOperation: null };
    const entity = createCoursePackingTemplateThing(course(courseId), {
      accountId: repository.accountId,
      now: now().toISOString(),
    });
    return {
      targetId,
      existing,
      createOperation: operation("things", { ...existing, ...entity, deleted_at: null }),
    };
  }

  function directThingContainer(thingId) {
    const existing = thing(thingId);
    return { targetId: existing.id, existing, createOperation: null };
  }

  function resolvedScope(input) {
    return input.scope ?? (input.occurrence ? "occurrence" : input.courseId ? "course" : "thing");
  }

  function targetFor(input) {
    const scope = resolvedScope(input);
    if (scope === "course") return courseTemplateContainer(input.courseId);
    if (scope === "occurrence") return occurrenceContainer(input.occurrence);
    if (scope === "thing") return directThingContainer(input.thingId);
    throw new TypeError("不支援的攜帶物品範圍");
  }

  async function saveCarryItem(input = {}) {
    const scope = resolvedScope(input);
    const target = targetFor(input);
    const requestedId = String(input.id ?? "").trim();
    const existing = requestedId
      ? repository.get("item_blocks", requestedId, { includeDeleted: true })
      : null;
    if (existing && existing.thing_id !== target.targetId) {
      throw new Error("攜帶物品不可移到其他課程或事件");
    }
    const sourceType = scope === "course"
      ? PRECLASS_SOURCE_TYPES.templateItem
      : scope === "occurrence"
        ? PRECLASS_SOURCE_TYPES.occurrenceItem
        : PRECLASS_SOURCE_TYPES.eventItem;
    const entity = normalizePackingItem({ ...existing, ...input }, {
      accountId: repository.accountId,
      targetThingId: target.targetId,
      sourceType: existing?.legacy_source_type ?? sourceType,
      id: existing?.id ?? input.id,
      completed: existing?.completed ?? false,
    });
    const logicalExisting = existing ?? repository.get("item_blocks", entity.id, {
      includeDeleted: true,
    });
    if (logicalExisting && !logicalExisting.deleted_at && sameFields(entity, logicalExisting, [
      "thing_id",
      "block_type",
      "content",
      "completed",
      "sort_order",
      "source_text",
      "legacy_source_type",
    ])) {
      return Object.freeze({ ok: true, duplicate: true, entity: logicalExisting });
    }
    const persistedEntity = logicalExisting
      ? { ...logicalExisting, ...entity, deleted_at: null }
      : entity;
    const operations = [
      target.createOperation,
      operation("item_blocks", persistedEntity),
    ].filter(Boolean);
    const result = await executeTransactionPlan(repository, plan(operations, target.targetId));
    return Object.freeze({
      ok: true,
      duplicate: false,
      targetThingId: target.targetId,
      entity: result.entities.at(-1),
      entities: result.entities,
    });
  }

  async function setCarryCompleted({ itemId, occurrence = null, completed }) {
    const source = repository.get("item_blocks", itemId);
    if (!source || source.block_type !== "packing-item") {
      return Object.freeze({ ok: false, reason: "攜帶物品不存在" });
    }
    const parent = repository.get("things", source.thing_id);
    if (!parent) return Object.freeze({ ok: false, reason: "攜帶物品的關聯資料不存在" });
    if (
      parent.source === PRECLASS_SOURCE_TYPES.courseTemplate
      || parent.legacy_source_type === PRECLASS_SOURCE_TYPES.courseTemplate
    ) {
      if (!occurrence) throw new TypeError("課程固定物品必須指定要完成的上課日期");
      const target = occurrenceContainer(occurrence);
      const override = createPackingOverride(source, target.targetId, {
        accountId: repository.accountId,
        completed,
      });
      const existingOverride = repository.get("item_blocks", override.id, { includeDeleted: true });
      if (existingOverride && !existingOverride.deleted_at && Boolean(existingOverride.completed) === Boolean(completed)) {
        return Object.freeze({ ok: true, duplicate: true, entity: existingOverride });
      }
      const result = await executeTransactionPlan(repository, plan([
        target.createOperation,
        operation("item_blocks", { ...existingOverride, ...override }),
      ].filter(Boolean), target.targetId));
      return Object.freeze({
        ok: true,
        duplicate: false,
        targetThingId: target.targetId,
        entity: result.entities.at(-1),
        entities: result.entities,
      });
    }
    if (Boolean(source.completed) === Boolean(completed)) {
      return Object.freeze({ ok: true, duplicate: true, entity: source });
    }
    const result = await executeTransactionPlan(repository, plan([
      operation("item_blocks", { ...source, completed: Boolean(completed) }),
    ], source.thing_id));
    return Object.freeze({ ok: true, duplicate: false, entity: result.entities[0] });
  }

  async function removeCarryItem(itemId) {
    const existing = repository.get("item_blocks", itemId);
    if (!existing || existing.block_type !== "packing-item") {
      return Object.freeze({ ok: false, reason: "攜帶物品不存在" });
    }
    const result = await executeTransactionPlan(repository, plan([
      operation("item_blocks", existing, "delete"),
    ], existing.thing_id));
    return Object.freeze({ ok: true, entity: result.entities[0] });
  }

  async function savePackingReminder(input = {}) {
    if (input.scope === "course") {
      throw new TypeError("固定課程提醒必須選擇實際上課日期，避免影響所有 recurrence");
    }
    const target = targetFor(input);
    const entity = normalizePackingReminder(input, {
      accountId: repository.accountId,
      targetThingId: target.targetId,
    });
    const existing = repository.get("thing_reminders", entity.id, { includeDeleted: true });
    if (existing && !existing.deleted_at && sameFields(entity, existing, [
      "thing_id",
      "trigger_type",
      "offset_minutes",
      "scheduled_for",
      "enabled",
      "acknowledged_at",
      "snoozed_until",
    ])) {
      return Object.freeze({ ok: true, duplicate: true, entity: existing });
    }
    const result = await executeTransactionPlan(repository, plan([
      target.createOperation,
      operation("thing_reminders", { ...existing, ...entity }),
    ].filter(Boolean), target.targetId));
    return Object.freeze({
      ok: true,
      duplicate: false,
      targetThingId: target.targetId,
      entity: result.entities.at(-1),
      entities: result.entities,
    });
  }

  async function removePackingReminder(reminderId) {
    const existing = repository.get("thing_reminders", reminderId);
    if (!existing) return Object.freeze({ ok: false, reason: "提醒不存在" });
    const result = await executeTransactionPlan(repository, plan([
      operation("thing_reminders", existing, "delete"),
    ], existing.thing_id));
    return Object.freeze({ ok: true, entity: result.entities[0] });
  }

  function occurrenceCarry(occurrence) {
    return selectCarryItemsForOccurrence({
      occurrence,
      itemBlocks: repository.list("item_blocks"),
      thingReminders: repository.list("thing_reminders"),
      itemLinks: repository.list("item_links"),
    });
  }

  function thingCarry(thingId) {
    return selectCarryItemsForThing({
      thingId,
      itemBlocks: repository.list("item_blocks"),
      thingReminders: repository.list("thing_reminders"),
      itemLinks: repository.list("item_links"),
    });
  }

  function preclassCard({
    reference = now(),
    lookaheadDays = 60,
  } = {}) {
    const clock = reference instanceof Date ? reference : new Date(reference);
    if (Number.isNaN(clock.getTime())) throw new TypeError("課前卡片參考時間無效");
    const startDate = localDateKey(clock);
    const endDate = addDays(startDate, Math.max(1, Math.min(366, Number(lookaheadDays) || 60)));
    const materialized = schedules.materialize({
      startDate,
      endDate,
      includeCancelled: false,
    });
    return selectPreclassCard({
      occurrences: materialized.occurrences,
      courses: repository.list("courses"),
      things: repository.list("things"),
      itemBlocks: repository.list("item_blocks"),
      thingReminders: repository.list("thing_reminders"),
      itemLinks: repository.list("item_links"),
      reference: clock,
    });
  }

  return Object.freeze({
    preclassCard,
    occurrenceCarry,
    thingCarry,
    saveCarryItem,
    saveCourseCarryItem: (input) => saveCarryItem({ ...input, scope: "course" }),
    saveOccurrenceCarryItem: (input) => saveCarryItem({ ...input, scope: "occurrence" }),
    saveThingCarryItem: (input) => saveCarryItem({ ...input, scope: "thing" }),
    setCarryCompleted,
    completeCarryItem: (input) => setCarryCompleted({ ...input, completed: true }),
    reopenCarryItem: (input) => setCarryCompleted({ ...input, completed: false }),
    removeCarryItem,
    savePackingReminder,
    removePackingReminder,
  });
}
