import { normalizeThingEntity } from "../domain/thing-contract.js";
import {
  buildInboxConversionPlan,
  stablePlanId,
} from "../inbox/conversion-plan.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function nullableUuid(value) {
  const normalized = String(value ?? "").trim();
  return UUID_PATTERN.test(normalized) ? normalized : null;
}
function editableValues(preview, editable = {}) {
  return {
    title: String(editable.title ?? preview?.editable?.title ?? "").trim().slice(0, 500),
    courseId: nullableUuid(editable.courseId ?? preview?.editable?.courseId),
    date: String(editable.date ?? preview?.editable?.date ?? "").trim() || null,
    time: String(editable.time ?? preview?.editable?.time ?? "").trim() || null,
    estimatedMinutes: Number.isFinite(Number(editable.estimatedMinutes ?? preview?.editable?.estimatedMinutes))
      ? Math.min(24 * 60, Math.max(1, Number(editable.estimatedMinutes ?? preview?.editable?.estimatedMinutes)))
      : null,
    priority: ["critical", "high", "normal", "low"].includes(
      editable.priority ?? preview?.editable?.priority,
    ) ? editable.priority ?? preview.editable.priority : "normal",
    notes: String(editable.notes ?? preview?.editable?.notes ?? "").trim().slice(0, 20_000),
  };
}

function sourceThing(preview, values, {
  accountId,
  now,
  asInbox,
}) {
  const rawText = String(preview?.parsed?.rawText ?? preview?.draftThing?.source_text ?? "").slice(0, 5_000);
  return normalizeThingEntity({
    ...preview.draftThing,
    user_id: accountId,
    title: values.title || "待整理內容",
    type: asInbox ? "inbox-item" : "draft",
    status: "inbox",
    course_id: values.courseId,
    priority: values.priority,
    notes: values.notes || null,
    source: "quick-add",
    source_text: rawText || null,
    due_date: null,
    due_time: null,
    start_date: null,
    start_time: null,
    all_day: false,
    completed_at: null,
    updated_at: now,
  }, {
    accountId,
    now,
    generateId: () => preview.id,
  });
}

function inboxOperations(preview, values, options) {
  const thing = sourceThing(preview, values, { ...options, asInbox: true });
  const inboxId = stablePlanId("flowday-quick-add-inbox-v1", thing.id);
  return [{
    action: "upsert",
    entityType: "things",
    id: thing.id,
    value: thing,
  }, {
    action: "upsert",
    entityType: "inbox_items",
    id: inboxId,
    value: {
      id: inboxId,
      user_id: options.accountId,
      thing_id: thing.id,
      input_type: "text",
      raw_content: String(preview.parsed?.rawText ?? "").slice(0, 5_000),
      parse_status: preview.parsed?.assignments?.length ? "review" : "pending",
      parse_result: {
        targetType: preview.targetType,
        warningCodes: (preview.warnings ?? []).map((warning) => warning.code),
      },
      matched_thing_id: null,
      resolved_at: null,
      created_at: options.now,
      updated_at: options.now,
      revision: 0,
      deleted_at: null,
      client_mutation_id: stablePlanId("flowday-quick-add-inbox-mutation-v1", inboxId),
      last_modified_device_id: null,
    },
  }];
}

/**
 * 將 Quick Add 預覽轉成純 transaction plan；不直接寫入 Repository。
 */
export function buildQuickAddCommitPlan({
  preview,
  editable = {},
  disposition = "create",
  existingThings = [],
  accountId = preview?.draftThing?.user_id,
  now = new Date().toISOString(),
} = {}) {
  if (!preview?.id || !accountId) throw new TypeError("Quick Add preview and account are required");
  const values = editableValues(preview, editable);
  if (!values.title && disposition === "create") {
    return Object.freeze({ status: "invalid", reason: "title-required", operations: Object.freeze([]) });
  }

  if (disposition === "inbox" || preview.operation !== "create") {
    const operations = inboxOperations(preview, values, { accountId, now });
    return Object.freeze({
      status: "inbox",
      targetThingId: preview.id,
      operations: Object.freeze(operations.map((operation) => Object.freeze(operation))),
    });
  }

  if (["exam", "reminder"].includes(preview.targetType) && !values.date) {
    return Object.freeze({ status: "invalid", reason: "date-required", operations: Object.freeze([]) });
  }

  const source = sourceThing(preview, values, { accountId, now, asInbox: false });
  const overrides = {
    title: values.title,
    course_id: values.courseId,
    priority: values.priority,
    notes: values.notes || null,
    due_date: preview.targetType === "assignment" ? values.date : null,
    due_time: preview.targetType === "assignment" && values.date ? values.time : null,
    start_date: preview.targetType !== "assignment" ? values.date : null,
    start_time: preview.targetType !== "assignment" && values.date ? values.time : null,
  };
  const conversion = buildInboxConversionPlan({
    sourceThing: source,
    targetType: preview.targetType,
    overrides,
    existingThings,
    accountId,
    now,
  });
  if (conversion.status !== "ready") return conversion;

  const operations = [...conversion.operations];
  if (preview.targetType === "assignment" && values.estimatedMinutes) {
    operations.push(Object.freeze({
      action: "upsert",
      entityType: "assignment_details",
      id: source.id,
      value: Object.freeze({
        id: source.id,
        user_id: accountId,
        thing_id: source.id,
        estimated_minutes: values.estimatedMinutes,
        created_at: now,
        updated_at: now,
        revision: 0,
        deleted_at: null,
        client_mutation_id: stablePlanId("flowday-quick-add-detail-mutation-v1", source.id),
        last_modified_device_id: null,
      }),
    }));
  }

  return Object.freeze({
    ...conversion,
    status: "ready",
    operations: Object.freeze(operations),
  });
}
