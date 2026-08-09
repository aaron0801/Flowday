import { flowdayRuntime } from "../platform/runtime.js";
import {
  isInQuietHours,
  normalizeQuietHours,
  reminderCapability,
} from "../reminders/domain.js";
import { createReminderService } from "../reminders/service.js";
import { deliverDueSummaryNotifications } from "./summary-service.js";
import { getState } from "../state.js";
import { getDayDistance } from "../utils/date.js";

const LEGACY_DEFAULT_RULES = Object.freeze({
  assignments: Object.freeze({
    enabled: true,
    offsets: Object.freeze([7, 3, 1, 0]),
    offsetsMinutes: Object.freeze([10_080, 4_320, 1_440, 0]),
    quietHours: Object.freeze({ enabled: true, start: "22:00", end: "08:00" }),
  }),
  school: Object.freeze({
    enabled: true,
    offsets: Object.freeze([7, 3, 1, 0]),
    offsetsMinutes: Object.freeze([10_080, 4_320, 1_440, 0]),
    quietHours: Object.freeze({ enabled: true, start: "22:00", end: "08:00" }),
  }),
});

const TYPE_TO_KIND = Object.freeze({
  assignments: "deadline",
  deadline: "deadline",
  school: "school",
  "before-class": "before-class",
  packing: "packing",
});

const ASSIGNMENT_ENTITY_TYPES = new Set(["assignments", "things"]);

function repository() {
  const current = flowdayRuntime();
  if (!current?.repository) throw new Error("通知資料層尚未啟動");
  return current.repository;
}

function assertRepository(targetRepository) {
  if (
    !targetRepository?.accountId
    || typeof targetRepository.list !== "function"
    || typeof targetRepository.get !== "function"
    || typeof targetRepository.mutate !== "function"
    || typeof targetRepository.mutateBatch !== "function"
  ) {
    throw new TypeError("通知服務需要已初始化的 Flowday repository");
  }
}

function kindFor(type) {
  const kind = TYPE_TO_KIND[type];
  if (!kind) throw new TypeError("不支援的提醒規則類型");
  return kind;
}

function daysToMinutes(values = []) {
  return [...new Set(values.map(Number).filter((value) => Number.isFinite(value) && value >= 0)
    .map((value) => Math.round(value * 1_440)))];
}

function minutesToDays(values = []) {
  return [...new Set(values.map(Number).filter((value) => (
    Number.isInteger(value) && value >= 0 && value % 1_440 === 0
  )).map((value) => value / 1_440))].sort((left, right) => right - left);
}

function ruleRow(targetRepository, type) {
  const kind = kindFor(type);
  const rows = targetRepository.list("notification_rules");
  return rows.find((row) => row.rule_type === kind)
    ?? rows.find((row) => row.rule_type === type)
    ?? null;
}

function listNotificationsWith(reminderEngine, { unreadOnly = false } = {}) {
  return reminderEngine.listInbox()
    .filter((item) => !unreadOnly || !item.read_at)
    .sort((left, right) => (
      String(right.scheduled_for ?? right.created_at ?? "")
        .localeCompare(String(left.scheduled_for ?? left.created_at ?? ""))
      || String(left.title ?? "").localeCompare(String(right.title ?? ""), "zh-Hant")
    ));
}

function notificationRulesWith(targetRepository, reminderEngine, type) {
  const kind = kindFor(type);
  const row = ruleRow(targetRepository, type);
  const engineDefault = reminderEngine.ruleFor(kind);
  const defaults = LEGACY_DEFAULT_RULES[type] ?? {
    enabled: engineDefault.enabled,
    offsets: minutesToDays(engineDefault.offsetsMinutes),
    offsetsMinutes: [...engineDefault.offsetsMinutes],
    quietHours: { ...engineDefault.quietHours },
  };
  if (!row) return structuredClone(defaults);
  const rawOffsets = Array.isArray(row.offsets) ? row.offsets : [];
  const isLegacyDays = row.rule_type === type
    && type === "assignments"
    && rawOffsets.every((value) => Number(value) <= 365);
  const offsetsMinutes = isLegacyDays ? daysToMinutes(rawOffsets) : rawOffsets.map(Number);
  return {
    kind,
    enabled: row.enabled !== false,
    offsets: minutesToDays(offsetsMinutes),
    offsetsMinutes,
    quietHours: normalizeQuietHours({
      ...(row.quiet_hours ?? defaults.quietHours),
      enabled: row.quiet_hours?.enabled !== false,
    }),
  };
}

/**
 * 提供作業安全操作使用的唯讀規則快照。
 *
 * 完成、重新開啟與延期必須在同一個 IndexedDB transaction 內同步處理
 * 作業本體、thing_reminders 與 notification_inbox；因此操作層不能等下一次
 * 背景巡檢才讀規則。此函式不建立排程、也不寫入 Repository。
 */
export function assignmentNotificationRuleSnapshot(targetRepository) {
  if (!targetRepository?.accountId
    || typeof targetRepository.list !== "function"
    || typeof targetRepository.get !== "function"
    || typeof targetRepository.mutateBatch !== "function") {
    throw new TypeError("作業提醒規則需要已初始化的 Flowday repository");
  }
  const reminderEngine = createReminderService(targetRepository);
  const rules = notificationRulesWith(targetRepository, reminderEngine, "assignments");
  return Object.freeze({
    kind: "deadline",
    enabled: rules.enabled !== false,
    offsetsMinutes: Object.freeze([...rules.offsetsMinutes]),
    quietHours: Object.freeze({ ...rules.quietHours }),
  });
}

function asReference(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("通知狀態時間無效");
  return date;
}

function readMutation(targetRepository, item, read, reference) {
  const timestamp = asReference(reference).toISOString();
  const hasDeferredState = Boolean(item.snoozed_until || item.dismissed_at);
  return targetRepository.mutateBatch([{
    entityType: "notification_inbox",
    entity: {
      ...item,
      read_at: read ? (item.read_at ?? timestamp) : null,
      acknowledged_at: hasDeferredState
        ? (item.acknowledged_at ?? null)
        : read ? (item.acknowledged_at ?? timestamp) : null,
      // 閱讀狀態不應改寫排程狀態。已稍後提醒或已關閉的通知
      // 仍保留原本語意，避免「打開通知」意外復活或取消它。
      snoozed_until: item.snoozed_until ?? null,
      dismissed_at: item.dismissed_at ?? null,
    },
    operation: "upsert",
    baseRevision: Number(item.revision) || 0,
  }]);
}

export function isWithinQuietHours(reference = new Date(), quietHours = {}) {
  return isInQuietHours(reference, {
    ...quietHours,
    enabled: quietHours.enabled !== false,
  });
}

export function notificationCapability() {
  const base = reminderCapability();
  const navigatorValue = globalThis.navigator;
  const windowValue = globalThis.window;
  return Object.freeze({
    ...base,
    appleCalendar: typeof Blob !== "undefined",
    notificationApi: typeof Notification !== "undefined",
    homeScreenPushCapable: Boolean(
      navigatorValue
      && windowValue
      && "serviceWorker" in navigatorValue
      && "PushManager" in windowValue
    ),
    webPushEnabled: false,
  });
}

export function notificationTargetRoute(item = {}) {
  if (String(item.notification_type ?? "").startsWith("summary-")) return "/notifications";
  if (!ASSIGNMENT_ENTITY_TYPES.has(item.entity_type) || !item.entity_id) return null;
  return `/assignments/${encodeURIComponent(item.entity_id)}`;
}

function assignmentReminderInput(assignment, rules, reference = new Date()) {
  if (!assignment?.dueAt) return null;
  const [targetDate, time = ""] = String(assignment.dueAt).split("T");
  return {
    kind: "deadline",
    entityType: "things",
    entityId: assignment.id,
    title: assignment.title,
    body: getDayDistance(assignment.dueAt, reference) === 0 ? "今天到期" : "作業截止提醒",
    targetDate,
    targetTime: time.slice(0, 5) || "23:59",
    completed: assignment.status === "已完成",
    offsetsMinutes: rules.offsetsMinutes,
    quietHours: rules.quietHours,
  };
}

export function createNotificationAdapter(targetRepository, {
  assignmentSource = () => [],
  now = () => new Date(),
  generateId = () => crypto.randomUUID(),
} = {}) {
  assertRepository(targetRepository);
  if (typeof assignmentSource !== "function" || typeof now !== "function") {
    throw new TypeError("通知 adapter 的資料來源與時鐘必須是 function");
  }
  const reminderEngine = createReminderService(targetRepository, { now, generateId });

  function rules(type) {
    return notificationRulesWith(targetRepository, reminderEngine, type);
  }

  async function create({
    fingerprint: key,
    type,
    title,
    body = "",
    entityType = null,
    entityId = null,
    scheduledFor = null,
  }) {
    const existing = targetRepository.list("notification_inbox", { includeDeleted: true })
      .find((item) => item.fingerprint === key);
    if (existing && !existing.deleted_at) return existing;
    return targetRepository.mutate("notification_inbox", {
      id: existing?.id || generateId(),
      fingerprint: key,
      notification_type: type,
      title,
      body,
      scheduled_for: scheduledFor,
      shown_at: asReference(now()).toISOString(),
      read_at: null,
      acknowledged_at: null,
      snoozed_until: null,
      dismissed_at: null,
      entity_type: entityType,
      entity_id: entityId,
    }, { baseRevision: existing?.revision ?? 0 });
  }

  async function markRead(id, read = true, { reference = now() } = {}) {
    const item = targetRepository.get("notification_inbox", id);
    if (!item) return false;
    await readMutation(targetRepository, item, read, reference);
    return true;
  }

  async function saveRules(type, values = {}) {
    const current = rules(type);
    const offsetsMinutes = Array.isArray(values.offsetsMinutes)
      ? values.offsetsMinutes
      : Array.isArray(values.offsets)
        ? daysToMinutes(values.offsets)
        : current.offsetsMinutes;
    const result = await reminderEngine.saveRule({
      kind: kindFor(type),
      enabled: values.enabled ?? current.enabled,
      offsetsMinutes,
      quietHours: {
        ...(values.quietHours ?? current.quietHours),
        enabled: values.quietHours?.enabled !== false,
      },
    });
    return result.entity;
  }

  async function checkAssignments(reference = now()) {
    const assignmentRules = rules("assignments");
    if (!assignmentRules.enabled) return Object.freeze([]);

    const assignments = assignmentSource();
    if (!Array.isArray(assignments)) throw new TypeError("作業提醒來源必須是陣列");
    for (const assignment of assignments) {
      if (assignment.status === "已完成") {
        // Schema 3 使用 things；舊版排程仍可能是 assignments。
        // 完成時同時關閉兩者，避免升級後殘留舊提醒。
        await reminderEngine.completeEntity("things", assignment.id, { reference });
        await reminderEngine.completeEntity("assignments", assignment.id, { reference });
        continue;
      }
      const input = assignmentReminderInput(assignment, assignmentRules, reference);
      if (!input) continue;
      await reminderEngine.schedule(input, { reference });
    }

    if (isWithinQuietHours(reference, assignmentRules.quietHours)) return Object.freeze([]);
    const groups = reminderEngine.dueGroups({ reference })
      .filter((group) => group.items.some((item) => item.notification_type === "deadline-reminder"));
    for (const group of groups) await reminderEngine.markShown(group, { reference });
    return groups;
  }

  async function checkSummaries(items = [], preferences = {}, {
    reference = now(),
    quietHours = rules("assignments").quietHours,
  } = {}) {
    if (!Array.isArray(items)) throw new TypeError("摘要通知來源必須是陣列");
    return deliverDueSummaryNotifications({
      items,
      preferences,
      quietHours,
      reference,
      listNotifications: () => listNotificationsWith(reminderEngine),
      createNotification: create,
    });
  }

  return Object.freeze({
    listNotifications: (options) => listNotificationsWith(reminderEngine, options),
    createNotification: create,
    markNotificationRead: markRead,
    snoozeNotification: async (id, until) => (await reminderEngine.snooze(id, until)).ok,
    dismissNotification: async (id) => (await reminderEngine.dismiss(id)).ok,
    saveNotificationRules: saveRules,
    notificationRules: rules,
    checkAssignmentNotifications: checkAssignments,
    checkSummaryNotifications: checkSummaries,
  });
}

function adapter() {
  return createNotificationAdapter(repository(), {
    assignmentSource: () => getState().assignments,
  });
}

export function listNotifications(options = {}) {
  return adapter().listNotifications(options);
}

export function createNotification(input) {
  return adapter().createNotification(input);
}

export function markNotificationRead(id, read = true) {
  return adapter().markNotificationRead(id, read);
}

export function snoozeNotification(id, until) {
  return adapter().snoozeNotification(id, until);
}

export function dismissNotification(id) {
  return adapter().dismissNotification(id);
}

export function saveNotificationRules(type, values = {}) {
  return adapter().saveNotificationRules(type, values);
}

export function notificationRules(type) {
  return adapter().notificationRules(type);
}

export function checkAssignmentNotifications(reference = new Date()) {
  return adapter().checkAssignmentNotifications(reference);
}

let summaryCheckInFlight = null;

export function checkSummaryNotifications(items = [], preferences = {}, {
  reference = new Date(),
} = {}) {
  if (summaryCheckInFlight) return summaryCheckInFlight;
  summaryCheckInFlight = adapter().checkSummaryNotifications(items, preferences, { reference })
    .finally(() => {
      summaryCheckInFlight = null;
    });
  return summaryCheckInFlight;
}

export const DEFAULT_RULES = LEGACY_DEFAULT_RULES;

export function fingerprint(type, entityId, dateKey, offset) {
  return `${type}:${entityId}:${dateKey}:${offset}`;
}
