import { flowdayRuntime } from "../platform/runtime.js";
import { getState } from "../state.js";
import { getDayDistance } from "../utils/date.js";

const DEFAULT_RULES = Object.freeze({
  assignments: { enabled: true, offsets: [3, 1, 0], quietHours: { start: "22:00", end: "08:00" } },
  school: { enabled: true, offsets: [7, 3, 1, 0], quietHours: { start: "22:00", end: "08:00" } },
});

function repository() {
  const current = flowdayRuntime();
  if (!current?.repository) throw new Error("通知資料層尚未啟動");
  return current.repository;
}

function fingerprint(type, entityId, dateKey, offset) {
  return `${type}:${entityId}:${dateKey}:${offset}`;
}

function minuteOfDay(value) {
  const match = String(value ?? "").match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function isWithinQuietHours(reference = new Date(), quietHours = {}) {
  const start = minuteOfDay(quietHours.start);
  const end = minuteOfDay(quietHours.end);
  if (start === null || end === null || start === end) return false;
  const current = reference.getHours() * 60 + reference.getMinutes();
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

export function notificationCapability() {
  const navigatorValue = globalThis.navigator;
  const windowValue = globalThis.window;
  return {
    inApp: true,
    appleCalendar: typeof Blob !== "undefined",
    notificationApi: typeof Notification !== "undefined",
    homeScreenPushCapable: Boolean(
      navigatorValue
      && windowValue
      && "serviceWorker" in navigatorValue
      && "PushManager" in windowValue
    ),
    webPushEnabled: false,
    explanation: "背景推播尚未啟用；App 內提醒與 Apple 行事曆可使用。",
  };
}

export function listNotifications({ unreadOnly = false } = {}) {
  return repository().list("notification_inbox")
    .filter((item) => !unreadOnly || !item.read_at)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

export async function createNotification({
  fingerprint: key,
  type,
  title,
  body = "",
  entityType = null,
  entityId = null,
  scheduledFor = null,
}) {
  const repo = repository();
  const existing = repo.list("notification_inbox", { includeDeleted: true })
    .find((item) => item.fingerprint === key);
  if (existing && !existing.deleted_at) return existing;
  return repo.mutate("notification_inbox", {
    id: existing?.id || crypto.randomUUID(),
    fingerprint: key,
    notification_type: type,
    title,
    body,
    scheduled_for: scheduledFor,
    shown_at: new Date().toISOString(),
    read_at: null,
    acknowledged_at: null,
    snoozed_until: null,
    dismissed_at: null,
    entity_type: entityType,
    entity_id: entityId,
  }, { baseRevision: existing?.revision ?? 0 });
}

export async function markNotificationRead(id, read = true) {
  const repo = repository();
  const item = repo.get("notification_inbox", id);
  if (!item) return false;
  await repo.mutate("notification_inbox", {
    ...item,
    read_at: read ? new Date().toISOString() : null,
  }, { baseRevision: item.revision });
  return true;
}

export async function snoozeNotification(id, until) {
  const repo = repository();
  const item = repo.get("notification_inbox", id);
  if (!item) return false;
  await repo.mutate("notification_inbox", {
    ...item,
    snoozed_until: until,
    acknowledged_at: new Date().toISOString(),
  }, { baseRevision: item.revision });
  return true;
}

export async function dismissNotification(id) {
  const repo = repository();
  const item = repo.get("notification_inbox", id);
  if (!item) return false;
  await repo.mutate("notification_inbox", {
    ...item,
    dismissed_at: new Date().toISOString(),
    read_at: new Date().toISOString(),
  }, { baseRevision: item.revision });
  return true;
}

export async function saveNotificationRules(type, values) {
  const repo = repository();
  const existing = repo.list("notification_rules")
    .find((item) => item.rule_type === type);
  return repo.mutate("notification_rules", {
    id: existing?.id || crypto.randomUUID(),
    rule_type: type,
    enabled: values.enabled ?? true,
    offsets: values.offsets ?? DEFAULT_RULES[type]?.offsets ?? [],
    quiet_hours: values.quietHours ?? DEFAULT_RULES[type]?.quietHours ?? {},
  }, { baseRevision: existing?.revision ?? 0 });
}

export function notificationRules(type) {
  const existing = repository().list("notification_rules")
    .find((item) => item.rule_type === type);
  return existing
    ? {
        enabled: existing.enabled,
        offsets: existing.offsets,
        quietHours: existing.quiet_hours,
      }
    : structuredClone(DEFAULT_RULES[type] ?? { enabled: true, offsets: [], quietHours: {} });
}

export async function checkAssignmentNotifications(reference = new Date()) {
  const rules = notificationRules("assignments");
  if (!rules.enabled || isWithinQuietHours(reference, rules.quietHours)) return [];
  const created = [];
  for (const assignment of getState().assignments) {
    if (assignment.status === "已完成" || !assignment.dueAt) continue;
    const distance = getDayDistance(assignment.dueAt, reference);
    if (!rules.offsets.includes(distance)) continue;
    const dateKey = assignment.dueAt.slice(0, 10);
    created.push(await createNotification({
      fingerprint: fingerprint("assignment", assignment.id, dateKey, distance),
      type: "assignment-reminder",
      title: assignment.title,
      body: distance === 0 ? "今天到期" : `${distance} 天後到期`,
      entityType: "assignments",
      entityId: assignment.id,
      scheduledFor: reference.toISOString(),
    }));
  }
  return created;
}

export { DEFAULT_RULES, fingerprint };
