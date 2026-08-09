import { normalizeThingEntity } from "../domain/thing-contract.js";
import { stablePlanId } from "./conversion-plan.js";

export const INBOX_SOURCE_LIMIT = 10_000;

export const INBOX_IMAGE_CAPABILITY = Object.freeze({
  supported: false,
  title: "圖片附件尚未啟用",
  message: "這個版本尚未具備可同步、可離線復原的圖片儲存層。請先貼上圖片中的文字或網址；Flowday 不會假裝已保存圖片。",
});

function text(value, maximum = INBOX_SOURCE_LIMIT) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, maximum);
}

function titleFromSource(value) {
  const firstLine = text(value).split("\n").find((line) => line.trim()) ?? "";
  return firstLine.replace(/^[-*•\s]+/u, "").trim().slice(0, 80) || "待整理內容";
}

function assertInboxThing(thing) {
  if (!thing || !["draft", "inbox-item"].includes(thing.type) || thing.deleted_at) {
    throw new TypeError("A live draft or inbox-item is required");
  }
  return thing;
}

function inboxIdFor(thingId) {
  return stablePlanId("flowday-inbox-item-v1", thingId);
}

function baseInboxItem(thing, inboxItem, { now }) {
  const id = inboxItem?.id || inboxIdFor(thing.id);
  const rawContent = text(inboxItem?.raw_content ?? thing.source_text);
  return {
    ...inboxItem,
    id,
    user_id: thing.user_id,
    thing_id: thing.id,
    input_type: inboxItem?.input_type || "text",
    raw_content: rawContent,
    parse_status: inboxItem?.parse_status || "pending",
    parse_result: inboxItem?.parse_result && typeof inboxItem.parse_result === "object"
      ? structuredClone(inboxItem.parse_result)
      : { originalRawContent: rawContent },
    matched_thing_id: inboxItem?.matched_thing_id ?? null,
    resolved_at: inboxItem?.resolved_at ?? null,
    created_at: inboxItem?.created_at || thing.created_at || now,
    updated_at: now,
    revision: Math.max(0, Number(inboxItem?.revision) || 0),
    deleted_at: null,
    client_mutation_id: stablePlanId("flowday-inbox-item-mutation-v1", id, now),
    last_modified_device_id: inboxItem?.last_modified_device_id ?? null,
  };
}

function operation(entityType, value, action = "upsert") {
  return Object.freeze({
    action,
    entityType,
    id: value.id,
    value: Object.freeze(value),
  });
}

function readyPlan(id, operations, extra = {}) {
  return Object.freeze({
    id,
    status: "ready",
    operations: Object.freeze(operations),
    ...extra,
  });
}

function editedThing(sourceThing, { title, rawContent, now }) {
  const raw = text(rawContent);
  if (!raw) throw new TypeError("Inbox source text is required");
  return normalizeThingEntity({
    ...sourceThing,
    title: text(title, 120) || titleFromSource(raw),
    type: "inbox-item",
    status: "inbox",
    source_text: raw,
    completed_at: null,
    deleted_at: null,
    updated_at: now,
    client_mutation_id: stablePlanId("flowday-inbox-edit-mutation-v1", sourceThing.id, raw, now),
  }, {
    accountId: sourceThing.user_id,
    now,
    generateId: () => sourceThing.id,
  });
}

export function buildInboxCreatePlan({
  rawContent,
  title = "",
  accountId,
  now = new Date().toISOString(),
} = {}) {
  const raw = text(rawContent);
  if (!accountId) throw new TypeError("Active account is required");
  if (!raw) throw new TypeError("Inbox source text is required");
  const thingId = stablePlanId("flowday-inbox-source-v1", accountId, raw, now);
  const thing = normalizeThingEntity({
    id: thingId,
    user_id: accountId,
    title: text(title, 120) || titleFromSource(raw),
    type: "inbox-item",
    status: "inbox",
    source: "inbox-manual",
    source_text: raw,
    client_mutation_id: stablePlanId("flowday-inbox-create-mutation-v1", thingId),
  }, {
    accountId,
    now,
    generateId: () => thingId,
  });
  const inboxItem = baseInboxItem(thing, null, { now });
  return readyPlan(
    stablePlanId("flowday-inbox-create-plan-v1", thing.id),
    [operation("things", thing), operation("inbox_items", inboxItem)],
    { targetThingId: thing.id },
  );
}

export function buildInboxUpdatePlan({
  sourceThing,
  inboxItem = null,
  rawContent,
  title = "",
  now = new Date().toISOString(),
} = {}) {
  assertInboxThing(sourceThing);
  const thing = editedThing(sourceThing, { title, rawContent, now });
  const previousRaw = text(inboxItem?.raw_content ?? sourceThing.source_text);
  const previousResult = inboxItem?.parse_result && typeof inboxItem.parse_result === "object"
    ? inboxItem.parse_result
    : {};
  const rawChanged = previousRaw !== thing.source_text;
  const item = {
    ...baseInboxItem(thing, inboxItem, { now }),
    raw_content: thing.source_text,
    parse_status: rawChanged ? "pending" : inboxItem?.parse_status || "pending",
    parse_result: rawChanged
      ? {
          originalRawContent: text(previousResult.originalRawContent ?? previousRaw),
          history: Array.isArray(previousResult.history)
            ? structuredClone(previousResult.history)
            : [],
        }
      : structuredClone(previousResult),
    matched_thing_id: null,
    resolved_at: null,
  };
  return readyPlan(
    stablePlanId("flowday-inbox-update-plan-v1", thing.id, now),
    [operation("things", thing), operation("inbox_items", item)],
    { targetThingId: thing.id },
  );
}

export function inboxParseSummary(preview, { parsedAt = new Date().toISOString() } = {}) {
  const editable = preview?.editable ?? {};
  return Object.freeze({
    parserVersion: String(preview?.parsed?.parserVersion ?? "unknown"),
    parsedAt,
    targetType: String(preview?.targetType ?? "assignment"),
    operation: String(preview?.operation ?? "create"),
    title: text(editable.title, 120),
    courseId: text(editable.courseId, 80) || null,
    courseCandidate: text(editable.courseCandidate, 120) || null,
    date: text(editable.date, 10) || null,
    time: text(editable.time, 5) || null,
    assignmentCount: Math.max(0, Number(preview?.parsed?.assignments?.length) || 0),
    confidence: String(preview?.parsed?.globalConfidence ?? "low"),
    warningCodes: Object.freeze((preview?.warnings ?? [])
      .map((warning) => text(warning?.code, 100))
      .filter(Boolean)
      .slice(0, 50)),
    warnings: Object.freeze((preview?.warnings ?? [])
      .map((warning) => text(warning?.message, 300))
      .filter(Boolean)
      .slice(0, 12)),
  });
}

export function buildInboxParsePlan({
  sourceThing,
  inboxItem = null,
  rawContent,
  title = "",
  preview,
  now = new Date().toISOString(),
} = {}) {
  assertInboxThing(sourceThing);
  if (!preview?.parsed) throw new TypeError("A parser preview is required");
  const thing = editedThing(sourceThing, { title, rawContent, now });
  const summary = inboxParseSummary(preview, { parsedAt: now });
  const previousResult = inboxItem?.parse_result && typeof inboxItem.parse_result === "object"
    ? inboxItem.parse_result
    : {};
  const previousHistory = Array.isArray(previousResult.history)
    ? structuredClone(previousResult.history)
    : previousResult.parserVersion
      ? [{
          parserVersion: previousResult.parserVersion,
          parsedAt: previousResult.parsedAt ?? null,
          targetType: previousResult.targetType ?? null,
          title: previousResult.title ?? null,
          date: previousResult.date ?? null,
          time: previousResult.time ?? null,
          confidence: previousResult.confidence ?? null,
          warningCodes: previousResult.warningCodes ?? [],
        }]
      : [];
  const item = {
    ...baseInboxItem(thing, inboxItem, { now }),
    raw_content: thing.source_text,
    parse_status: "review",
    parse_result: {
      ...summary,
      originalRawContent: text(
        previousResult.originalRawContent
        ?? inboxItem?.raw_content
        ?? sourceThing.source_text,
      ),
      history: [...previousHistory, summary],
    },
    matched_thing_id: null,
    resolved_at: null,
    client_mutation_id: stablePlanId("flowday-inbox-parse-mutation-v1", thing.id, now),
  };
  return readyPlan(
    stablePlanId("flowday-inbox-parse-plan-v1", thing.id, now),
    [operation("things", thing), operation("inbox_items", item)],
    { targetThingId: thing.id, parseResult: item.parse_result },
  );
}

export function buildInboxHandledPlan({
  sourceThing,
  inboxItem = null,
  now = new Date().toISOString(),
} = {}) {
  assertInboxThing(sourceThing);
  const thing = normalizeThingEntity({
    ...sourceThing,
    type: "inbox-item",
    status: "archived",
    completed_at: null,
    updated_at: now,
    client_mutation_id: stablePlanId("flowday-inbox-handled-thing-v1", sourceThing.id, now),
  }, {
    accountId: sourceThing.user_id,
    now,
    generateId: () => sourceThing.id,
  });
  const item = {
    ...baseInboxItem(sourceThing, inboxItem, { now }),
    parse_status: "resolved",
    matched_thing_id: null,
    resolved_at: now,
    client_mutation_id: stablePlanId("flowday-inbox-handled-item-v1", sourceThing.id, now),
  };
  return readyPlan(
    stablePlanId("flowday-inbox-handled-plan-v1", sourceThing.id, now),
    [operation("things", thing), operation("inbox_items", item)],
    { targetThingId: sourceThing.id },
  );
}

export function buildInboxDeletePlan({
  sourceThing,
  inboxItem = null,
  now = new Date().toISOString(),
} = {}) {
  assertInboxThing(sourceThing);
  const operations = [operation("things", {
    ...sourceThing,
    updated_at: now,
    client_mutation_id: stablePlanId("flowday-inbox-delete-thing-v1", sourceThing.id, now),
  }, "delete")];
  if (inboxItem?.id && !inboxItem.deleted_at) {
    operations.push(operation("inbox_items", {
      ...inboxItem,
      updated_at: now,
      client_mutation_id: stablePlanId("flowday-inbox-delete-item-v1", inboxItem.id, now),
    }, "delete"));
  }
  return readyPlan(
    stablePlanId("flowday-inbox-delete-plan-v1", sourceThing.id),
    operations,
    { targetThingId: sourceThing.id },
  );
}

function uniqueSections(...values) {
  const seen = new Set();
  return values
    .flatMap((value) => text(value).split(/\n{2,}/u))
    .map((value) => value.trim())
    .filter((value) => {
      const key = value.normalize("NFKC").toLocaleLowerCase("zh-Hant");
      if (!value || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join("\n\n")
    .slice(0, INBOX_SOURCE_LIMIT);
}

export function buildInboxMergePlan({
  primaryThing,
  primaryInboxItem = null,
  secondaryThing,
  secondaryInboxItem = null,
  now = new Date().toISOString(),
} = {}) {
  assertInboxThing(primaryThing);
  assertInboxThing(secondaryThing);
  if (primaryThing.id === secondaryThing.id) throw new TypeError("Inbox items must be different");
  if (primaryThing.user_id !== secondaryThing.user_id) {
    throw new TypeError("Inbox items must belong to the same account");
  }
  const rawContent = uniqueSections(
    primaryInboxItem?.raw_content ?? primaryThing.source_text,
    secondaryInboxItem?.raw_content ?? secondaryThing.source_text,
  );
  if (!rawContent) throw new TypeError("Merged inbox source text is required");
  const primary = editedThing(primaryThing, {
    title: primaryThing.title || secondaryThing.title,
    rawContent,
    now,
  });
  const mergedFrom = [
    ...(Array.isArray(primaryInboxItem?.parse_result?.mergedFrom)
      ? primaryInboxItem.parse_result.mergedFrom
      : []),
    secondaryThing.id,
  ].filter((id, index, values) => values.indexOf(id) === index);
  const primaryItem = {
    ...baseInboxItem(primary, primaryInboxItem, { now }),
    raw_content: rawContent,
    parse_status: "pending",
    parse_result: {
      originalRawContent: text(
        primaryInboxItem?.parse_result?.originalRawContent
        ?? primaryInboxItem?.raw_content
        ?? primaryThing.source_text,
      ),
      mergedFrom,
    },
    matched_thing_id: null,
    resolved_at: null,
    client_mutation_id: stablePlanId("flowday-inbox-merge-primary-v1", primary.id, secondaryThing.id, now),
  };
  const operations = [
    operation("things", primary),
    operation("inbox_items", primaryItem),
    operation("things", {
      ...secondaryThing,
      updated_at: now,
      client_mutation_id: stablePlanId("flowday-inbox-merge-delete-thing-v1", secondaryThing.id, now),
    }, "delete"),
  ];
  if (secondaryInboxItem?.id && !secondaryInboxItem.deleted_at) {
    operations.push(operation("inbox_items", {
      ...secondaryInboxItem,
      updated_at: now,
      client_mutation_id: stablePlanId("flowday-inbox-merge-delete-item-v1", secondaryInboxItem.id, now),
    }, "delete"));
  }
  return readyPlan(
    stablePlanId("flowday-inbox-merge-plan-v1", primary.id, secondaryThing.id, now),
    operations,
    { targetThingId: primary.id, mergedThingId: secondaryThing.id },
  );
}
