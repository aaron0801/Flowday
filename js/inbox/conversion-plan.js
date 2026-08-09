import { normalizeThingEntity } from "../domain/thing-contract.js";

const CONVERTIBLE_TYPES = new Set(["assignment", "exam", "reminder", "school-event"]);

function normalizeIdentityText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-Hant")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function hash32(value, seed) {
  let hash = seed >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
    hash ^= hash >>> 13;
  }
  return hash >>> 0;
}

/**
 * 產生符合 UUID 外形的穩定識別碼，僅用於本機 transaction plan。
 * 它不取代安全 token，也不承載私人原文。
 */
export function stablePlanId(namespace, ...parts) {
  const value = [namespace, ...parts]
    .map((part) => normalizeIdentityText(part))
    .join("\u001f");
  const words = [
    hash32(value, 2_166_136_261),
    hash32(value, 2_244_822_883),
    hash32(value, 3_266_489_917),
    hash32(value, 668_265_263),
  ];
  const hex = words.map((word) => word.toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function inboxConversionFingerprint({
  type,
  title,
  courseId = "",
  date = "",
}) {
  return stablePlanId("flowday-inbox-conversion-v1", type, title, courseId, date);
}

function targetDate(input, type) {
  if (type === "assignment") return input.due_date ?? input.dueDate ?? "";
  return input.start_date ?? input.startDate ?? input.due_date ?? input.dueDate ?? "";
}

function sourceContent(sourceThing, inboxItem) {
  return String(
    inboxItem?.raw_content
    ?? inboxItem?.rawContent
    ?? sourceThing?.source_text
    ?? sourceThing?.sourceText
    ?? "",
  ).slice(0, 20_000);
}

function duplicateFor(existingThings, candidate, fingerprint) {
  return (Array.isArray(existingThings) ? existingThings : []).find((thing) => {
    if (!thing || thing.deleted_at || thing.id === candidate.id) return false;
    if (thing.source === `inbox:${candidate.id}`) return true;
    return inboxConversionFingerprint({
      type: thing.type,
      title: thing.title,
      courseId: thing.course_id,
      date: targetDate(thing, thing.type),
    }) === fingerprint;
  }) ?? null;
}

function buildTargetThing(sourceThing, targetType, overrides, options) {
  const source = {
    ...sourceThing,
    ...overrides,
    id: sourceThing.id,
    user_id: sourceThing.user_id ?? options.accountId,
    type: targetType,
    status: overrides.status
      ?? (targetType === "assignment" ? "not-started" : "planned"),
    source: `inbox:${sourceThing.id}`,
    source_text: sourceContent(sourceThing, options.inboxItem),
    completed_at: null,
    updated_at: options.now,
    client_mutation_id: stablePlanId("flowday-conversion-mutation-v1", sourceThing.id, targetType),
  };
  if (targetType === "assignment") {
    source.due_date = overrides.due_date ?? overrides.dueDate ?? null;
    source.due_time = source.due_date
      ? overrides.due_time ?? overrides.dueTime ?? null
      : null;
    source.start_date = null;
    source.start_time = null;
  } else {
    source.start_date = overrides.start_date
      ?? overrides.startDate
      ?? overrides.due_date
      ?? overrides.dueDate
      ?? null;
    source.start_time = source.start_date
      ? overrides.start_time
        ?? overrides.startTime
        ?? overrides.due_time
        ?? overrides.dueTime
        ?? null
      : null;
    source.due_date = null;
    source.due_time = null;
  }
  source.all_day = Boolean(source.start_date && !source.start_time);
  return normalizeThingEntity(source, {
    accountId: options.accountId,
    now: options.now,
    generateId: () => sourceThing.id,
  });
}

function examDetailOperation(candidate, overrides, options) {
  const id = stablePlanId("flowday-exam-detail-v1", candidate.id);
  const questionTypes = Array.isArray(overrides.question_types ?? overrides.questionTypes)
    ? overrides.question_types ?? overrides.questionTypes
    : [];
  const allowedItems = Array.isArray(overrides.allowed_items ?? overrides.allowedItems)
    ? overrides.allowed_items ?? overrides.allowedItems
    : [];
  const reviewProgress = overrides.review_progress ?? overrides.reviewProgress;
  return Object.freeze({
    action: "upsert",
    entityType: "exam_details",
    id,
    value: Object.freeze({
      id,
      user_id: candidate.user_id,
      thing_id: candidate.id,
      scope: String(overrides.scope ?? "").trim() || null,
      question_types: Object.freeze([...questionTypes]),
      room: String(overrides.room ?? "").trim() || null,
      seat: String(overrides.seat ?? "").trim() || null,
      open_book: typeof (overrides.open_book ?? overrides.openBook) === "boolean"
        ? overrides.open_book ?? overrides.openBook
        : null,
      allowed_items: Object.freeze([...allowedItems]),
      review_progress: Number.isFinite(Number(reviewProgress))
        ? Math.min(100, Math.max(0, Number(reviewProgress)))
        : null,
      grade: null,
      makeup_information: null,
      created_at: options.now,
      updated_at: options.now,
      revision: 0,
      deleted_at: null,
      client_mutation_id: stablePlanId("flowday-exam-detail-mutation-v1", candidate.id),
      last_modified_device_id: null,
    }),
  });
}

/**
 * 將既有 draft／inbox Thing 轉成可原子執行的 transaction plan。
 * 本函式不寫入 Repository、IndexedDB 或雲端。
 */
export function buildInboxConversionPlan({
  sourceThing,
  inboxItem = null,
  targetType,
  overrides = {},
  existingThings = [],
  accountId = sourceThing?.user_id,
  now = new Date().toISOString(),
} = {}) {
  if (!sourceThing || !["draft", "inbox-item"].includes(sourceThing.type)) {
    throw new TypeError("sourceThing must be a draft or inbox-item");
  }
  if (!CONVERTIBLE_TYPES.has(targetType)) {
    throw new TypeError("targetType must be assignment, exam, reminder, or school-event");
  }

  const options = { accountId, now, inboxItem };
  const candidate = Object.freeze(
    buildTargetThing(sourceThing, targetType, overrides, options),
  );
  const fingerprint = inboxConversionFingerprint({
    type: candidate.type,
    title: candidate.title,
    courseId: candidate.course_id,
    date: targetDate(candidate, candidate.type),
  });
  const duplicate = duplicateFor(existingThings, candidate, fingerprint);
  const planId = stablePlanId("flowday-inbox-plan-v1", sourceThing.id, targetType, fingerprint);

  if (duplicate) {
    return Object.freeze({
      id: planId,
      status: "duplicate",
      fingerprint,
      duplicateThingId: duplicate.id,
      targetThingId: duplicate.id,
      operations: Object.freeze([]),
    });
  }

  const operations = [{
    action: "upsert",
    entityType: "things",
    id: candidate.id,
    value: candidate,
  }];
  if (targetType === "exam") {
    operations.push(examDetailOperation(candidate, overrides, options));
  }
  if (inboxItem?.id) {
    operations.push({
      action: "upsert",
      entityType: "inbox_items",
      id: inboxItem.id,
      value: Object.freeze({
        ...inboxItem,
        parse_status: "resolved",
        matched_thing_id: candidate.id,
        resolved_at: now,
        updated_at: now,
        client_mutation_id: stablePlanId(
          "flowday-inbox-resolve-mutation-v1",
          inboxItem.id,
          candidate.id,
        ),
      }),
    });
  }

  return Object.freeze({
    id: planId,
    status: "ready",
    fingerprint,
    duplicateThingId: null,
    targetThingId: candidate.id,
    operations: Object.freeze(operations.map((operation) => Object.freeze(operation))),
  });
}
