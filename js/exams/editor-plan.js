import { normalizeThingEntity } from "../domain/thing-contract.js";
import { stablePlanId } from "../inbox/conversion-plan.js";

const EDITABLE_BLOCK_TYPES = Object.freeze(["review-topic", "packing-item"]);

function optionalText(value, maximum = 2_000) {
  const normalized = String(value ?? "").trim();
  return normalized ? normalized.slice(0, maximum) : null;
}

function requiredText(value, label, maximum = 500) {
  const normalized = optionalText(value, maximum);
  if (!normalized) throw new TypeError(`${label}不可空白`);
  return normalized;
}

function stringList(value, maximumItems = 40) {
  const source = Array.isArray(value)
    ? value
    : String(value ?? "").split(/[、,，;；\n]+/u);
  return [...new Set(source
    .map((item) => optionalText(item, 240))
    .filter(Boolean))]
    .slice(0, maximumItems);
}

function normalizeBlockInput(value, blockType, index) {
  const source = value && typeof value === "object" ? value : { content: value };
  return {
    id: optionalText(source.id, 64),
    block_type: blockType,
    content: requiredText(source.content ?? source.title, "項目內容", 500),
    completed: Boolean(source.completed),
    scheduled_date: optionalText(source.scheduled_date ?? source.scheduledDate, 10),
    estimated_minutes: Number.isFinite(Number(source.estimated_minutes ?? source.estimatedMinutes))
      ? Math.max(0, Math.round(Number(source.estimated_minutes ?? source.estimatedMinutes)))
      : null,
    actual_minutes: Number.isFinite(Number(source.actual_minutes ?? source.actualMinutes))
      ? Math.max(0, Math.round(Number(source.actual_minutes ?? source.actualMinutes)))
      : null,
    sort_order: index,
    confidence: ["high", "medium", "low"].includes(source.confidence)
      ? source.confidence
      : "high",
    source_text: optionalText(source.source_text ?? source.sourceText, 10_000),
  };
}

function entityBase(existing, {
  id,
  accountId,
  now,
  mutationId,
}) {
  return {
    id,
    user_id: accountId,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    revision: Math.max(0, Number(existing?.revision) || 0),
    deleted_at: null,
    client_mutation_id: mutationId,
    last_modified_device_id: existing?.last_modified_device_id ?? null,
  };
}

function detailEntity(values, existing, thingId, options) {
  const id = existing?.id ?? stablePlanId("flowday-exam-detail-v1", thingId);
  const progress = values.reviewProgress;
  return {
    ...entityBase(existing, {
      id,
      accountId: options.accountId,
      now: options.now,
      mutationId: options.generateId(),
    }),
    thing_id: thingId,
    scope: optionalText(values.scope, 10_000),
    question_types: stringList(values.questionTypes),
    room: optionalText(values.room, 500),
    seat: optionalText(values.seat, 200),
    open_book: values.openBook === true || values.openBook === "true"
      ? true
      : values.openBook === false || values.openBook === "false"
        ? false
        : null,
    allowed_items: stringList(values.packingItems?.map((item) => item?.content ?? item)),
    review_progress: Number.isFinite(Number(progress))
      ? Math.min(100, Math.max(0, Math.round(Number(progress))))
      : null,
    grade: optionalText(values.grade, 200),
    makeup_information: optionalText(values.makeupInformation, 5_000),
  };
}

function blockOperations(values, existingRecord, thingId, options) {
  const existingBlocks = (existingRecord?.blocks ?? [])
    .filter((block) => EDITABLE_BLOCK_TYPES.includes(block.block_type));
  const existingById = new Map(existingBlocks.map((block) => [block.id, block]));
  const retainedIds = new Set();
  const operations = [];

  const groups = [
    ["review-topic", values.reviewTopics ?? []],
    ["packing-item", values.packingItems ?? []],
  ];
  groups.forEach(([blockType, items]) => {
    (Array.isArray(items) ? items : []).forEach((item, index) => {
      const normalized = normalizeBlockInput(item, blockType, index);
      const existing = normalized.id ? existingById.get(normalized.id) : null;
      const id = existing?.id ?? options.generateId();
      retainedIds.add(id);
      operations.push({
        action: "upsert",
        entityType: "item_blocks",
        id,
        value: {
          ...entityBase(existing, {
            id,
            accountId: options.accountId,
            now: options.now,
            mutationId: options.generateId(),
          }),
          thing_id: thingId,
          block_type: blockType,
          content: normalized.content,
          completed: normalized.completed,
          scheduled_date: normalized.scheduled_date,
          estimated_minutes: normalized.estimated_minutes,
          actual_minutes: normalized.actual_minutes,
          sort_order: index,
          confidence: normalized.confidence,
          source_text: normalized.source_text,
          legacy_source_type: existing?.legacy_source_type ?? null,
          legacy_source_id: existing?.legacy_source_id ?? null,
        },
      });
    });
  });

  existingBlocks.forEach((existing) => {
    if (retainedIds.has(existing.id)) return;
    operations.push({
      action: "delete",
      entityType: "item_blocks",
      id: existing.id,
      value: {
        ...existing,
        updated_at: options.now,
        client_mutation_id: options.generateId(),
      },
    });
  });
  return operations;
}

export function buildExamEditorPlan({
  values = {},
  existingRecord = null,
  accountId,
  now = new Date().toISOString(),
  generateId = () => crypto.randomUUID(),
} = {}) {
  if (!accountId) throw new TypeError("目前沒有可寫入的帳號資料空間");
  const existing = existingRecord?.exam ?? null;
  const thingId = existing?.id ?? generateId();
  const startDate = optionalText(values.date ?? values.startDate, 10);
  if (!startDate) throw new TypeError("請設定考試日期");
  const startTime = optionalText(values.time ?? values.startTime, 5);
  const thing = normalizeThingEntity({
    ...existing,
    id: thingId,
    user_id: accountId,
    title: requiredText(values.title, "考試名稱"),
    type: "exam",
    status: existing?.status ?? "planned",
    start_date: startDate,
    start_time: startTime,
    end_date: startDate,
    end_time: startTime,
    all_day: !startTime,
    due_date: null,
    due_time: null,
    course_id: optionalText(values.courseId, 64),
    location: optionalText(values.room, 500),
    notes: optionalText(values.notes, 20_000),
    priority: values.priority ?? existing?.priority ?? "high",
    source: existing?.source ?? "manual",
    updated_at: now,
    client_mutation_id: generateId(),
  }, {
    accountId,
    now,
    generateId: () => thingId,
  });
  const options = { accountId, now, generateId };
  const detail = detailEntity(values, existingRecord?.detail ?? null, thingId, options);
  const operations = [
    { action: "upsert", entityType: "things", id: thingId, value: thing },
    { action: "upsert", entityType: "exam_details", id: detail.id, value: detail },
    ...blockOperations(values, existingRecord, thingId, options),
  ];
  return Object.freeze({
    status: "ready",
    targetThingId: thingId,
    operations: Object.freeze(operations.map((operation) => Object.freeze(operation))),
  });
}

export function examEditorValues(record = null) {
  const exam = record?.exam ?? {};
  const detail = record?.detail ?? {};
  return Object.freeze({
    title: exam.title ?? "",
    courseId: exam.course_id ?? "",
    date: exam.start_date ?? "",
    time: exam.start_time ?? "",
    priority: exam.priority ?? "high",
    notes: exam.notes ?? "",
    scope: detail.scope ?? "",
    questionTypes: Object.freeze([...(detail.question_types ?? [])]),
    room: detail.room ?? exam.location ?? "",
    seat: detail.seat ?? "",
    openBook: detail.open_book ?? null,
    reviewProgress: detail.review_progress ?? null,
    grade: detail.grade ?? "",
    makeupInformation: detail.makeup_information ?? "",
    reviewTopics: Object.freeze((record?.reviewTopics ?? []).map((item) => ({ ...item }))),
    packingItems: Object.freeze((record?.packingItems ?? []).map((item) => ({ ...item }))),
  });
}
