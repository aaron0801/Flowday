import { normalizeThingEntity } from "../domain/thing-contract.js";
import { stablePlanId } from "../inbox/conversion-plan.js";
import { buildReminderOccurrences } from "../reminders/domain.js";

export const ASSIGNMENT_ACTION_PLAN_VERSION = 1;

export const ASSIGNMENT_ACTIONS = Object.freeze([
  "pin",
  "unpin",
  "toggle-pin",
  "favorite",
  "unfavorite",
  "toggle-favorite",
  "mark-draft",
  "publish-draft",
  "add-today",
  "postpone",
  "complete",
  "reopen",
  "set-priority",
  "copy",
  "trash",
  "restore",
]);

const ACTION_SET = new Set(ASSIGNMENT_ACTIONS);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const TERMINAL_STATUSES = new Set(["completed", "cancelled", "archived"]);
const CHILD_COLLECTIONS = Object.freeze([
  ["assignment_details", "detail"],
  ["item_blocks", "blocks"],
  ["item_links", "links"],
  ["thing_reminders", "reminders"],
]);

const HISTORY_LABELS = Object.freeze({
  pin: "置頂作業",
  unpin: "取消置頂",
  "toggle-pin": "切換置頂",
  favorite: "收藏作業",
  unfavorite: "取消收藏",
  "toggle-favorite": "切換收藏",
  "mark-draft": "存為草稿",
  "publish-draft": "發布草稿",
  "add-today": "加入今天",
  postpone: "延後截止",
  complete: "完成作業",
  reopen: "恢復作業",
  "set-priority": "調整優先度",
  copy: "複製作業",
  trash: "移至回收桶",
  restore: "從回收桶復原",
});

export class AssignmentActionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "AssignmentActionError";
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

function asText(value, maximum = 500) {
  return String(value ?? "").trim().slice(0, maximum);
}

function isRealLocalDate(value) {
  const candidate = String(value ?? "");
  if (!ISO_DATE.test(candidate)) return false;
  const [year, month, day] = candidate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() + 1 === month
    && date.getUTCDate() === day;
}

function requiredDate(value, label = "日期") {
  const candidate = String(value ?? "");
  if (!isRealLocalDate(candidate)) {
    throw new AssignmentActionError("invalid-date", `${label}格式不正確`);
  }
  return candidate;
}

function optionalTime(value) {
  if (value == null || value === "") return null;
  const candidate = String(value).slice(0, 5);
  if (!LOCAL_TIME.test(candidate)) {
    throw new AssignmentActionError("invalid-time", "截止時間格式不正確");
  }
  return candidate;
}

function safeClone(value) {
  return value == null ? value : structuredClone(value);
}

function recordCollections(record) {
  return CHILD_COLLECTIONS.flatMap(([entityType, key]) => {
    const value = record?.[key];
    const rows = Array.isArray(value) ? value : value ? [value] : [];
    return rows.map((row) => ({ entityType, row }));
  });
}

function assertOwnedRow(row, accountId, label) {
  if (!row || typeof row !== "object") {
    throw new AssignmentActionError("entity-missing", `${label}不存在`);
  }
  if (row.user_id !== accountId) {
    throw new AssignmentActionError("account-mismatch", `${label}不屬於目前帳號`);
  }
}

function assertRecord(record, accountId, { allowDeleted = false } = {}) {
  assertOwnedRow(record?.thing, accountId, "作業");
  if (record.thing.type !== "assignment") {
    throw new AssignmentActionError("wrong-entity-type", "指定項目不是作業");
  }
  if (!allowDeleted && record.thing.deleted_at) {
    throw new AssignmentActionError("entity-deleted", "作業已在回收桶中");
  }
  if (allowDeleted && !record.thing.deleted_at) {
    throw new AssignmentActionError("entity-not-deleted", "作業不在回收桶中");
  }
  recordCollections(record).forEach(({ row, entityType }) => {
    assertOwnedRow(row, accountId, entityType);
    if (entityType === "assignment_details" && row.thing_id !== record.thing.id) {
      throw new AssignmentActionError("invalid-relation", "作業專屬資料關聯不正確");
    }
    if (entityType !== "assignment_details" && row.thing_id !== record.thing.id) {
      throw new AssignmentActionError("invalid-relation", "作業項目關聯不正確");
    }
  });
  (record.notifications ?? []).forEach((row) => {
    assertOwnedRow(row, accountId, "notification_inbox");
    if (row.entity_id !== record.thing.id
      || !["things", "assignments"].includes(row.entity_type)) {
      throw new AssignmentActionError("invalid-relation", "作業通知關聯不正確");
    }
  });
  return record;
}

function mutationId(action, operationId, entityType, entityId, suffix = "") {
  return stablePlanId(
    "flowday-assignment-action-mutation-v1",
    action,
    operationId,
    entityType,
    entityId,
    suffix,
  );
}

function operation(action, entityType, value, operationId, actionType = "upsert", suffix = "") {
  const nextValue = {
    ...safeClone(value),
    client_mutation_id: mutationId(action, operationId, entityType, value.id, suffix),
  };
  return Object.freeze({
    action: actionType,
    entityType,
    id: nextValue.id,
    value: Object.freeze(nextValue),
  });
}

function actionMetadata(thing) {
  const payload = thing?.legacy_payload && typeof thing.legacy_payload === "object"
    ? safeClone(thing.legacy_payload)
    : {};
  const actions = payload.assignment_actions && typeof payload.assignment_actions === "object"
    ? safeClone(payload.assignment_actions)
    : {};
  return { payload, actions };
}

function historyChangedFields(before, after) {
  const allowed = [
    "title",
    "status",
    "start_date",
    "start_time",
    "due_date",
    "due_time",
    "priority",
    "pinned",
    "deleted_at",
  ];
  return allowed.filter((field) => before?.[field] !== after?.[field]);
}

export function buildAssignmentHistoryPayload({
  before,
  after,
  action,
  operationId,
  now,
  affectedChildren = 0,
  remindersUpdated = 0,
} = {}) {
  if (!ACTION_SET.has(action)) {
    throw new AssignmentActionError("unsupported-action", "不支援的作業操作");
  }
  const entityId = after?.id ?? before?.id;
  return Object.freeze({
    schemaVersion: 1,
    entityType: "things",
    entityId,
    operation: action,
    label: HISTORY_LABELS[action],
    changedFields: Object.freeze(historyChangedFields(before, after)),
    changeSummary: Object.freeze({
      previousDueDate: before?.due_date ?? null,
      nextDueDate: after?.due_date ?? null,
      affectedChildren: Math.max(0, Number(affectedChildren) || 0),
      remindersUpdated: Math.max(0, Number(remindersUpdated) || 0),
    }),
    clientMutationId: mutationId(action, operationId, "things", entityId, "history"),
    createdAt: now,
  });
}

function withActionStamp(thing, action, operationId, now, updates = {}) {
  const { payload, actions } = actionMetadata(thing);
  const previousHistory = Array.isArray(actions.action_history)
    ? actions.action_history
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => ({
        id: asText(entry.id, 200),
        type: asText(entry.type, 80),
        label: asText(entry.label, 120),
        at: asText(entry.at, 80),
      }))
      .slice(-29)
    : [];
  const historyEntry = {
    id: mutationId(action, operationId, "things", thing.id, "history-entry"),
    type: action,
    label: HISTORY_LABELS[action],
    at: now,
  };
  const nextActions = {
    ...actions,
    ...safeClone(updates),
    action_history: [...previousHistory, historyEntry],
    last_action: {
      type: action,
      at: now,
      operation_id: operationId,
    },
  };
  return {
    ...thing,
    legacy_payload: {
      ...payload,
      assignment_actions: nextActions,
    },
  };
}

function normalizedUpdatedThing(record, action, operationId, now, changes, metadata = {}) {
  const stamped = withActionStamp(record.thing, action, operationId, now, metadata);
  const normalized = normalizeThingEntity({
    ...stamped,
    ...changes,
    updated_at: now,
    client_mutation_id: mutationId(action, operationId, "things", record.thing.id),
  }, {
    accountId: record.thing.user_id,
    now,
    generateId: () => record.thing.id,
  });
  return {
    ...stamped,
    ...normalized,
    legacy_payload: stamped.legacy_payload,
  };
}

function completedEvidence(record) {
  return (record.blocks ?? []).some((block) => block.completed)
    || Boolean(record.thing.legacy_payload?.next_action);
}

function dueEpoch(date, time) {
  if (!isRealLocalDate(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = String(time || "23:59").split(":").map(Number);
  return Date.UTC(year, month - 1, day, hour, minute, 0, 0);
}

function activeThingReminders(record) {
  return (record.reminders ?? []).filter((reminder) => (
    !reminder.deleted_at && reminder.enabled !== false
  ));
}

function activeNotificationRows(record) {
  return (record.notifications ?? []).filter((row) => (
    !row.deleted_at && !row.dismissed_at && !row.acknowledged_at
  ));
}

function reminderResumeState(record, now) {
  return {
    captured_at: now,
    reminders: activeThingReminders(record).map((reminder) => ({
      id: reminder.id,
      enabled: reminder.enabled !== false,
      acknowledged_at: reminder.acknowledged_at ?? null,
      snoozed_until: reminder.snoozed_until ?? null,
    })),
    notification_ids: activeNotificationRows(record).map((row) => row.id),
  };
}

function stoppedThingReminder(reminder, action, operationId, now) {
  return {
    ...reminder,
    enabled: false,
    acknowledged_at: reminder.acknowledged_at ?? now,
    snoozed_until: null,
    updated_at: now,
    client_mutation_id: mutationId(action, operationId, "thing_reminders", reminder.id),
  };
}

function restoredThingReminders(record, action, operationId, now) {
  const resumeRows = record.thing.legacy_payload?.assignment_actions
    ?.reminder_resume_state?.reminders;
  if (!Array.isArray(resumeRows)) return [];
  const states = new Map(resumeRows.map((row) => [row?.id, row]));
  return (record.reminders ?? []).filter((reminder) => (
    !reminder.deleted_at && states.has(reminder.id)
  )).map((reminder) => {
    const previous = states.get(reminder.id);
    return {
      ...reminder,
      enabled: previous.enabled !== false,
      acknowledged_at: previous.acknowledged_at ?? null,
      snoozed_until: previous.snoozed_until ?? null,
      updated_at: now,
      client_mutation_id: mutationId(action, operationId, "thing_reminders", reminder.id),
    };
  });
}

function notificationScheduleRows(record, thing, { now }) {
  const rule = record.notificationRule;
  if (!rule?.enabled || !thing.due_date || thing.status === "completed") return [];
  const occurrences = buildReminderOccurrences({
    kind: "deadline",
    entityType: "things",
    entityId: thing.id,
    title: thing.title,
    body: "作業截止提醒",
    targetDate: thing.due_date,
    targetTime: thing.due_time?.slice(0, 5) || "23:59",
    offsetsMinutes: rule.offsetsMinutes,
    quietHours: rule.quietHours,
  });
  const clock = Date.parse(now);
  return occurrences.filter((occurrence) => Date.parse(occurrence.scheduledFor) > clock);
}

function dismissedNotification(row, action, operationId, now) {
  return {
    ...row,
    dismissed_at: now,
    read_at: row.read_at ?? now,
    snoozed_until: null,
    updated_at: now,
    client_mutation_id: mutationId(action, operationId, "notification_inbox", row.id),
  };
}

function scheduledNotification(record, occurrence, action, operationId, now) {
  const existing = (record.notifications ?? [])
    .find((row) => row.fingerprint === occurrence.fingerprint);
  const id = existing?.id ?? stablePlanId(
    "flowday-assignment-notification-v1",
    record.thing.id,
    occurrence.fingerprint,
  );
  return {
    ...(existing ?? {}),
    id,
    user_id: record.thing.user_id,
    fingerprint: occurrence.fingerprint,
    notification_type: occurrence.notificationType,
    title: occurrence.title,
    body: occurrence.body,
    scheduled_for: occurrence.scheduledFor,
    shown_at: null,
    read_at: null,
    acknowledged_at: null,
    snoozed_until: null,
    dismissed_at: null,
    entity_type: "things",
    entity_id: record.thing.id,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    revision: existing?.revision ?? 0,
    deleted_at: null,
    client_mutation_id: mutationId(action, operationId, "notification_inbox", id),
    last_modified_device_id: existing?.last_modified_device_id ?? null,
  };
}

function reconciledNotificationRows(record, after, action, options) {
  if (!["complete", "reopen", "postpone"].includes(action)) return [];
  const active = activeNotificationRows(record);
  if (action === "complete") {
    return active.map((row) => dismissedNotification(
      row,
      action,
      options.operationId,
      options.now,
    ));
  }

  const desired = notificationScheduleRows(record, after, options);
  const desiredFingerprints = new Set(desired.map((row) => row.fingerprint));
  const rows = active
    .filter((row) => !desiredFingerprints.has(row.fingerprint))
    .map((row) => dismissedNotification(row, action, options.operationId, options.now));
  const resumeIds = new Set(
    record.thing.legacy_payload?.assignment_actions
      ?.reminder_resume_state?.notification_ids ?? [],
  );
  desired.forEach((occurrence) => {
    const existing = (record.notifications ?? [])
      .find((row) => row.fingerprint === occurrence.fingerprint);
    const alreadyActive = existing && !existing.deleted_at
      && !existing.dismissed_at && !existing.acknowledged_at
      && existing.scheduled_for === occurrence.scheduledFor;
    if (alreadyActive) return;
    // 重新開啟時只恢復「因完成而停止」的通知；使用者自行關閉的提醒
    // 不得被背景動作悄悄復活。延期是使用者明確建立新截止排程，可重建。
    if (action === "reopen" && existing && !resumeIds.has(existing.id)) return;
    rows.push(scheduledNotification(
      record,
      occurrence,
      action,
      options.operationId,
      options.now,
    ));
  });
  return rows;
}

function rescheduledReminder(reminder, {
  action,
  operationId,
  oldDate,
  oldTime,
  nextDate,
  nextTime,
  now,
}) {
  const oldDue = dueEpoch(oldDate, oldTime);
  const nextDue = dueEpoch(nextDate, nextTime);
  let scheduledFor = reminder.scheduled_for ?? null;
  if (reminder.trigger_type === "absolute" && scheduledFor && oldDue != null && nextDue != null) {
    const scheduledEpoch = Date.parse(scheduledFor);
    if (Number.isFinite(scheduledEpoch)) {
      scheduledFor = new Date(scheduledEpoch + (nextDue - oldDue)).toISOString();
    }
  }
  return {
    ...reminder,
    scheduled_for: scheduledFor,
    acknowledged_at: null,
    snoozed_until: null,
    updated_at: now,
    deleted_at: null,
    client_mutation_id: mutationId(action, operationId, "thing_reminders", reminder.id),
  };
}

function updatePlanForRecord(record, action, options) {
  const { accountId, operationId, now } = options;
  assertRecord(record, accountId);
  const before = record.thing;
  let after;
  let reminders = [];
  let notifications = [];
  let noChange = false;

  if (["mark-draft", "add-today", "postpone"].includes(action)
    && TERMINAL_STATUSES.has(before.status)) {
    throw new AssignmentActionError(
      "terminal-assignment",
      "已完成、取消或封存的作業不能執行這項操作",
      { assignmentId: before.id, action },
    );
  }

  switch (action) {
    case "pin":
    case "unpin":
    case "toggle-pin": { // eslint-disable-line no-fallthrough
      const pinned = action === "toggle-pin" ? !before.pinned : action === "pin";
      noChange = before.pinned === pinned;
      after = normalizedUpdatedThing(record, action, operationId, now, { pinned });
      break;
    }
    case "favorite":
    case "unfavorite":
    case "toggle-favorite": { // eslint-disable-line no-fallthrough
      const current = Boolean(before.legacy_payload?.assignment_actions?.favorite);
      const favorite = action === "toggle-favorite" ? !current : action === "favorite";
      noChange = current === favorite;
      after = normalizedUpdatedThing(record, action, operationId, now, {}, { favorite });
      break;
    }
    case "mark-draft": {
      const alreadyDraft = Boolean(before.legacy_payload?.assignment_actions?.is_draft);
      noChange = alreadyDraft && before.status === "inbox";
      after = normalizedUpdatedThing(record, action, operationId, now, {
        status: "inbox",
        completed_at: null,
      }, {
        is_draft: true,
        draft_previous_status: alreadyDraft
          ? before.legacy_payload?.assignment_actions?.draft_previous_status ?? "not-started"
          : before.status,
      });
      break;
    }
    case "publish-draft": {
      const actions = before.legacy_payload?.assignment_actions ?? {};
      if (!actions.is_draft) {
        noChange = true;
      }
      const previous = ["not-started", "planned", "in-progress", "waiting"]
        .includes(actions.draft_previous_status)
        ? actions.draft_previous_status
        : "not-started";
      after = normalizedUpdatedThing(record, action, operationId, now, {
        status: previous,
        completed_at: null,
      }, { is_draft: false, draft_previous_status: null });
      break;
    }
    case "add-today": {
      const today = requiredDate(options.today, "今天日期");
      const alreadyToday = before.start_date === today
        && before.legacy_payload?.assignment_actions?.today_date === today;
      noChange = alreadyToday;
      after = normalizedUpdatedThing(record, action, operationId, now, {
        start_date: today,
        start_time: null,
        all_day: true,
        status: "in-progress",
        completed_at: null,
      }, {
        today_date: today,
        previous_start_date: alreadyToday
          ? before.legacy_payload?.assignment_actions?.previous_start_date ?? null
          : before.start_date ?? null,
      });
      break;
    }
    case "postpone": {
      const dueDate = requiredDate(options.dueDate, "新截止日期");
      const dueTime = options.dueTime === undefined
        ? before.due_time ?? null
        : optionalTime(options.dueTime);
      noChange = before.due_date === dueDate && (before.due_time ?? null) === dueTime;
      after = normalizedUpdatedThing(record, action, operationId, now, {
        due_date: dueDate,
        due_time: dueTime,
      }, {
        last_postponed: {
          from_date: before.due_date ?? null,
          from_time: before.due_time ?? null,
          to_date: dueDate,
          to_time: dueTime,
          at: now,
        },
        reminders_updated_at: now,
      });
      reminders = noChange ? [] : activeThingReminders(record)
        .map((reminder) => rescheduledReminder(reminder, {
          action,
          operationId,
          oldDate: before.due_date,
          oldTime: before.due_time,
          nextDate: dueDate,
          nextTime: dueTime,
          now,
        }));
      break;
    }
    case "complete": {
      const unfinishedDeliverables = (record.blocks ?? [])
        .filter((block) => block.block_type === "deliverable" && !block.completed);
      if (unfinishedDeliverables.length && options.allowIncompleteDeliverables !== true) {
        throw new AssignmentActionError(
          "incomplete-deliverables",
          `仍有 ${unfinishedDeliverables.length} 項交付內容尚未完成`,
          {
            assignmentId: before.id,
            deliverableIds: unfinishedDeliverables.map((block) => block.id),
          },
        );
      }
      noChange = before.status === "completed";
      after = normalizedUpdatedThing(record, action, operationId, now, {
        status: "completed",
        completed_at: before.completed_at ?? now,
      }, {
        reminder_resume_state: reminderResumeState(record, now),
      });
      reminders = noChange ? [] : activeThingReminders(record)
        .map((reminder) => stoppedThingReminder(reminder, action, operationId, now));
      break;
    }
    case "reopen": {
      noChange = before.status !== "completed";
      after = normalizedUpdatedThing(record, action, operationId, now, {
        status: completedEvidence(record) ? "in-progress" : "not-started",
        completed_at: null,
      }, {
        reminder_resume_state: null,
      });
      reminders = noChange ? [] : restoredThingReminders(
        record,
        action,
        operationId,
        now,
      );
      break;
    }
    case "set-priority": {
      if (!["critical", "high", "normal", "low"].includes(options.priority)) {
        throw new AssignmentActionError("invalid-priority", "作業優先度不正確");
      }
      noChange = before.priority === options.priority;
      after = normalizedUpdatedThing(record, action, operationId, now, {
        priority: options.priority,
      });
      break;
    }
    default:
      throw new AssignmentActionError("unsupported-action", "不支援的作業操作");
  }

  if (noChange) return { operations: [], history: null };
  notifications = reconciledNotificationRows(record, after, action, options);
  const operations = [operation(action, "things", after, operationId)];
  reminders.forEach((reminder) => {
    operations.push(operation(action, "thing_reminders", reminder, operationId));
  });
  notifications.forEach((notification) => {
    operations.push(operation(action, "notification_inbox", notification, operationId));
  });
  return {
    operations,
    history: buildAssignmentHistoryPayload({
      before,
      after,
      action,
      operationId,
      now,
      remindersUpdated: reminders.length + notifications.length,
    }),
  };
}

function cloneEntity(row, {
  action,
  operationId,
  entityType,
  id,
  accountId,
  now,
  thingId,
  changes = {},
}) {
  const base = {
    ...safeClone(row),
    ...changes,
    id,
    user_id: accountId,
    created_at: now,
    updated_at: now,
    revision: 0,
    deleted_at: null,
    client_mutation_id: mutationId(action, operationId, entityType, id),
    last_modified_device_id: null,
  };
  if (thingId) base.thing_id = thingId;
  return base;
}

function copyPlanForRecord(record, options) {
  assertRecord(record, options.accountId);
  const action = "copy";
  const source = record.thing;
  const thingId = stablePlanId("flowday-assignment-copy-v1", source.id, options.operationId);
  const metadata = actionMetadata(source).payload;
  const sourceActions = metadata.assignment_actions ?? {};
  const copiedPayload = {
    ...metadata,
    assignment_actions: {
      ...sourceActions,
      favorite: false,
      is_draft: false,
      draft_previous_status: null,
      today_date: null,
      copied_from: source.id,
      action_history: [{
        id: mutationId(action, options.operationId, "things", thingId, "history-entry"),
        type: action,
        label: HISTORY_LABELS[action],
        at: options.now,
      }],
      last_action: {
        type: action,
        at: options.now,
        operation_id: options.operationId,
      },
    },
  };
  const copiedThing = normalizeThingEntity({
    ...source,
    id: thingId,
    user_id: options.accountId,
    title: `${source.title}${asText(options.copyTitleSuffix, 40) || " 副本"}`.slice(0, 500),
    status: "not-started",
    completed_at: null,
    start_date: null,
    start_time: null,
    all_day: false,
    pinned: false,
    source: `copy:${source.id}`,
    created_at: options.now,
    updated_at: options.now,
    revision: 0,
    deleted_at: null,
    client_mutation_id: mutationId(action, options.operationId, "things", thingId),
    last_modified_device_id: null,
  }, {
    accountId: options.accountId,
    now: options.now,
    generateId: () => thingId,
  });
  const operations = [operation(action, "things", {
    ...copiedThing,
    legacy_payload: copiedPayload,
    legacy_source_type: null,
    legacy_source_id: null,
  }, options.operationId)];

  recordCollections(record).forEach(({ entityType, row }, index) => {
    if (row.deleted_at) return;
    const id = stablePlanId(
      "flowday-assignment-copy-child-v1",
      source.id,
      options.operationId,
      entityType,
      row.id,
      index,
    );
    const changes = entityType === "item_blocks"
      ? {
          completed: false,
          scheduled_date: null,
          planned_start_time: null,
          plan_order: null,
          actual_minutes: null,
        }
      : entityType === "thing_reminders"
        ? { acknowledged_at: null, snoozed_until: null }
        : {};
    const copied = cloneEntity(row, {
      action,
      operationId: options.operationId,
      entityType,
      id,
      accountId: options.accountId,
      now: options.now,
      thingId,
      changes,
    });
    operations.push(operation(action, entityType, copied, options.operationId));
  });
  return {
    operations,
    targetThingId: thingId,
    history: buildAssignmentHistoryPayload({
      before: source,
      after: copiedThing,
      action,
      operationId: options.operationId,
      now: options.now,
      affectedChildren: operations.length - 1,
    }),
  };
}

function trashPlanForRecord(record, options) {
  assertRecord(record, options.accountId);
  const action = "trash";
  const children = recordCollections(record).filter(({ row }) => !row.deleted_at);
  const operations = children.map(({ entityType, row }) => operation(
    action,
    entityType,
    { ...row, updated_at: options.now },
    options.operationId,
    "delete",
  ));
  const after = withActionStamp(record.thing, action, options.operationId, options.now);
  operations.push(operation(
    action,
    "things",
    { ...after, updated_at: options.now },
    options.operationId,
    "delete",
  ));
  return {
    operations,
    history: buildAssignmentHistoryPayload({
      before: record.thing,
      after: { ...after, deleted_at: options.now },
      action,
      operationId: options.operationId,
      now: options.now,
      affectedChildren: children.length,
    }),
  };
}

function restorePlanForRecord(record, options) {
  assertRecord(record, options.accountId, { allowDeleted: true });
  const action = "restore";
  const restoredThing = withActionStamp({
    ...record.thing,
    deleted_at: null,
    updated_at: options.now,
  }, action, options.operationId, options.now);
  const operations = [operation(action, "things", restoredThing, options.operationId)];
  recordCollections(record).forEach(({ entityType, row }) => {
    if (!row.deleted_at) return;
    operations.push(operation(action, entityType, {
      ...row,
      deleted_at: null,
      updated_at: options.now,
    }, options.operationId));
  });
  return {
    operations,
    history: buildAssignmentHistoryPayload({
      before: record.thing,
      after: restoredThing,
      action,
      operationId: options.operationId,
      now: options.now,
      affectedChildren: operations.length - 1,
    }),
  };
}

export function buildBatchAssignmentActionPlan({
  records = [],
  action,
  accountId,
  operationId,
  now = new Date().toISOString(),
  ...options
} = {}) {
  if (!accountId) {
    throw new AssignmentActionError("account-required", "目前沒有可寫入的帳號資料空間");
  }
  if (!ACTION_SET.has(action)) {
    throw new AssignmentActionError("unsupported-action", "不支援的作業操作");
  }
  const normalizedOperationId = asText(operationId, 200);
  if (!normalizedOperationId) {
    throw new AssignmentActionError("operation-id-required", "作業操作缺少防重複識別碼");
  }
  const uniqueRecords = [];
  const seenIds = new Set();
  for (const record of Array.isArray(records) ? records : []) {
    const id = record?.thing?.id;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    uniqueRecords.push(record);
  }
  if (!uniqueRecords.length) {
    throw new AssignmentActionError("empty-selection", "請至少選擇一份作業");
  }
  if (["trash", "restore"].includes(action)) {
    uniqueRecords.forEach((record) => {
      assertOwnedRow(record?.thing, accountId, "作業");
    });
    const expectsDeleted = action === "restore";
    const expectedState = uniqueRecords.map((record) => Boolean(record.thing.deleted_at) === expectsDeleted);
    if (!expectedState.every(Boolean)) {
      const repeated = uniqueRecords.every((record) => (
        record.thing.legacy_payload?.assignment_actions?.last_action?.type === action
        && record.thing.legacy_payload?.assignment_actions?.last_action?.operation_id
          === normalizedOperationId
      ));
      if (repeated) {
        const targetThingIds = uniqueRecords.map((record) => record.thing.id);
        return Object.freeze({
          id: stablePlanId(
            "flowday-assignment-action-plan-v1",
            action,
            normalizedOperationId,
            ...targetThingIds.slice().sort(),
          ),
          version: ASSIGNMENT_ACTION_PLAN_VERSION,
          status: "duplicate",
          action,
          operationId: normalizedOperationId,
          targetThingId: targetThingIds[0] ?? null,
          targetThingIds: Object.freeze(targetThingIds),
          operations: Object.freeze([]),
          history: Object.freeze([]),
        });
      }
      throw new AssignmentActionError(
        "mixed-trash-state",
        action === "restore" ? "只能復原回收桶中的作業" : "作業已在回收桶中",
      );
    }
  }

  const planOptions = {
    ...options,
    accountId,
    operationId: normalizedOperationId,
    now,
  };
  const results = uniqueRecords.map((record) => {
    if (action === "copy") return copyPlanForRecord(record, planOptions);
    if (action === "trash") return trashPlanForRecord(record, planOptions);
    if (action === "restore") return restorePlanForRecord(record, planOptions);
    return updatePlanForRecord(record, action, planOptions);
  });
  const operations = results.flatMap((result) => result.operations);
  const history = results.map((result) => result.history).filter(Boolean);
  const targetThingIds = results.map((result, index) => (
    result.targetThingId ?? uniqueRecords[index].thing.id
  ));

  return Object.freeze({
    id: stablePlanId(
      "flowday-assignment-action-plan-v1",
      action,
      normalizedOperationId,
      ...uniqueRecords.map((record) => record.thing.id).sort(),
    ),
    version: ASSIGNMENT_ACTION_PLAN_VERSION,
    status: operations.length ? "ready" : "duplicate",
    action,
    operationId: normalizedOperationId,
    targetThingId: targetThingIds[0] ?? null,
    targetThingIds: Object.freeze(targetThingIds),
    operations: Object.freeze(operations),
    history: Object.freeze(history),
  });
}

export const buildAssignmentActionPlan = buildBatchAssignmentActionPlan;

function safeShareLine(value, maximum = 2_000) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/</g, "‹")
    .replace(/>/g, "›")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, maximum);
}

function safeShareUrl(value) {
  try {
    const url = new URL(String(value ?? ""));
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

export function buildAssignmentShareText(record, {
  courseName = "",
  fields = ["title", "course", "due", "tasks", "deliverables", "requirements", "links"],
} = {}) {
  assertRecord(record, record?.thing?.user_id);
  const selected = new Set(Array.isArray(fields) ? fields : []);
  const lines = [];
  if (selected.has("title")) lines.push(safeShareLine(record.thing.title, 500));
  if (selected.has("course") && safeShareLine(courseName, 200)) {
    lines.push(`課程：${safeShareLine(courseName, 200)}`);
  }
  if (selected.has("due")) {
    const due = [record.thing.due_date, record.thing.due_time?.slice(0, 5)]
      .filter(Boolean)
      .join(" ");
    lines.push(`截止：${due || "未設定"}`);
  }
  const groups = [
    ["tasks", "製作步驟", "task"],
    ["deliverables", "交付清單", "deliverable"],
    ["requirements", "老師要求", "requirement"],
  ];
  groups.forEach(([field, label, blockType]) => {
    if (!selected.has(field)) return;
    const items = (record.blocks ?? [])
      .filter((block) => !block.deleted_at && block.block_type === blockType)
      .map((block) => safeShareLine(block.content, 500))
      .filter(Boolean);
    if (items.length) lines.push(`${label}：\n${items.map((item) => `- ${item}`).join("\n")}`);
  });
  if (selected.has("links")) {
    const links = (record.links ?? [])
      .filter((link) => !link.deleted_at)
      .map((link) => ({
        label: safeShareLine(link.label || "共用連結", 200),
        url: safeShareUrl(link.url),
      }))
      .filter((link) => link.url);
    if (links.length) {
      lines.push(`共用連結：\n${links.map((link) => `- ${link.label}：${link.url}`).join("\n")}`);
    }
  }
  return `${lines.filter(Boolean).join("\n\n")}\n`;
}
