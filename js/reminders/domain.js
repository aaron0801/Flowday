export const REMINDER_KINDS = Object.freeze([
  "before-class",
  "deadline",
  "packing",
  "school",
]);

export const REMINDER_STATES = Object.freeze([
  "scheduled",
  "shown",
  "acknowledged",
  "snoozed",
  "dismissed",
]);

export const DEFAULT_REMINDER_RULES = Object.freeze({
  "before-class": Object.freeze({
    enabled: true,
    offsetsMinutes: Object.freeze([30]),
    quietHours: Object.freeze({ enabled: true, start: "22:00", end: "08:00" }),
  }),
  deadline: Object.freeze({
    enabled: true,
    offsetsMinutes: Object.freeze([10_080, 4_320, 1_440, 0]),
    quietHours: Object.freeze({ enabled: true, start: "22:00", end: "08:00" }),
  }),
  packing: Object.freeze({
    enabled: true,
    offsetsMinutes: Object.freeze([1_440, 120]),
    quietHours: Object.freeze({ enabled: true, start: "22:00", end: "08:00" }),
  }),
  school: Object.freeze({
    enabled: true,
    offsetsMinutes: Object.freeze([10_080, 4_320, 1_440, 0]),
    quietHours: Object.freeze({ enabled: true, start: "22:00", end: "08:00" }),
  }),
});

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value, maximum = 500) {
  return String(value ?? "").trim().slice(0, maximum);
}

function two(value) {
  return String(value).padStart(2, "0");
}

export function isValidReminderDate(value) {
  const candidate = String(value ?? "");
  if (!LOCAL_DATE.test(candidate)) return false;
  const [year, month, day] = candidate.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  return date.getFullYear() === year
    && date.getMonth() + 1 === month
    && date.getDate() === day;
}

export function isValidReminderTime(value) {
  return LOCAL_TIME.test(String(value ?? ""));
}

export function localDateTime(dateKey, timeKey) {
  if (!isValidReminderDate(dateKey) || !isValidReminderTime(timeKey)) {
    throw new TypeError("提醒日期與時間必須使用有效的本地 YYYY-MM-DD 與 HH:mm 格式");
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = timeKey.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

export function localDateTimeParts(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("提醒時間無效");
  return Object.freeze({
    date: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
    time: `${two(date.getHours())}:${two(date.getMinutes())}`,
  });
}

function normalizeMinutes(values = []) {
  if (!Array.isArray(values)) throw new TypeError("提醒間隔必須是陣列");
  return Object.freeze([...new Set(values.map(Number).filter((value) => (
    Number.isInteger(value) && value >= 0 && value <= 525_600
  )))].sort((left, right) => right - left));
}

export function normalizeQuietHours(value = {}) {
  const start = isValidReminderTime(value?.start) ? value.start : null;
  const end = isValidReminderTime(value?.end) ? value.end : null;
  return Object.freeze({
    enabled: value?.enabled !== false && Boolean(start && end && start !== end),
    start,
    end,
  });
}

function minuteOfDay(value) {
  if (!isValidReminderTime(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function isInQuietHours(value, quietHours = {}) {
  const quiet = normalizeQuietHours(quietHours);
  if (!quiet.enabled) return false;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const current = date.getHours() * 60 + date.getMinutes();
  const start = minuteOfDay(quiet.start);
  const end = minuteOfDay(quiet.end);
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

export function nextAllowedReminderTime(value, quietHours = {}) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("提醒時間無效");
  const quiet = normalizeQuietHours(quietHours);
  if (!quiet.enabled || !isInQuietHours(date, quiet)) return date;

  const start = minuteOfDay(quiet.start);
  const end = minuteOfDay(quiet.end);
  const current = date.getHours() * 60 + date.getMinutes();
  if (start > end && current >= start) date.setDate(date.getDate() + 1);
  date.setHours(Math.floor(end / 60), end % 60, 0, 0);
  return date;
}

function stablePart(value) {
  return encodeURIComponent(text(value, 1_000));
}

export function reminderFingerprint({
  kind,
  entityType,
  entityId,
  intendedLocal,
}) {
  if (!REMINDER_KINDS.includes(kind)) throw new TypeError("不支援的提醒類型");
  if (!text(entityType) || !text(entityId) || !text(intendedLocal)) {
    throw new TypeError("提醒 fingerprint 缺少必要資料");
  }
  return [
    "flowday-reminder:v1",
    stablePart(kind),
    stablePart(entityType),
    stablePart(entityId),
    stablePart(intendedLocal),
  ].join(":");
}

export function normalizeReminderRule(input = {}) {
  const kind = REMINDER_KINDS.includes(input.kind) ? input.kind : null;
  if (!kind) throw new TypeError("不支援的提醒類型");
  const defaults = DEFAULT_REMINDER_RULES[kind];
  return Object.freeze({
    kind,
    enabled: input.enabled ?? defaults.enabled,
    offsetsMinutes: normalizeMinutes(input.offsetsMinutes ?? input.offsets ?? defaults.offsetsMinutes),
    quietHours: normalizeQuietHours(input.quietHours ?? defaults.quietHours),
  });
}

function occurrence({
  request,
  intended,
  target,
  offsetMinutes,
  custom,
  quietHours,
}) {
  const intendedParts = localDateTimeParts(intended);
  const intendedLocal = `${intendedParts.date}T${intendedParts.time}`;
  const deliverAt = nextAllowedReminderTime(intended, quietHours);
  const deliverParts = localDateTimeParts(deliverAt);
  return Object.freeze({
    fingerprint: reminderFingerprint({
      kind: request.kind,
      entityType: request.entityType,
      entityId: request.entityId,
      intendedLocal,
    }),
    kind: request.kind,
    notificationType: `${request.kind}-reminder`,
    title: request.title,
    body: request.body,
    entityType: request.entityType,
    entityId: request.entityId,
    targetLocal: `${localDateTimeParts(target).date}T${localDateTimeParts(target).time}`,
    intendedLocal,
    scheduledLocal: `${deliverParts.date}T${deliverParts.time}`,
    scheduledFor: deliverAt.toISOString(),
    offsetMinutes,
    custom,
    delayedByQuietHours: deliverAt.getTime() !== intended.getTime(),
    state: "scheduled",
  });
}

export function buildReminderOccurrences(input = {}, {
  quietHours = input.quietHours,
} = {}) {
  const kind = REMINDER_KINDS.includes(input.kind) ? input.kind : null;
  const entityType = text(input.entityType, 80);
  const entityId = text(input.entityId, 128);
  const title = text(input.title, 500);
  if (!kind || !entityType || !entityId || !title) {
    throw new TypeError("提醒缺少類型、來源或標題");
  }
  if (!UUID.test(entityId)) {
    throw new TypeError("提醒來源必須使用可同步的 stable UUID");
  }
  if (input.completed === true || input.enabled === false) return Object.freeze([]);
  if (!isValidReminderDate(input.targetDate) || !isValidReminderTime(input.targetTime)) {
    throw new TypeError("提醒目標必須包含有效的本地日期與時間");
  }

  const request = Object.freeze({
    kind,
    entityType,
    entityId,
    title,
    body: text(input.body, 2_000),
  });
  const target = localDateTime(input.targetDate, input.targetTime);
  const candidates = [];
  normalizeMinutes(input.offsetsMinutes ?? input.offsets ?? []).forEach((offsetMinutes) => {
    const intended = new Date(target.getTime());
    intended.setMinutes(intended.getMinutes() - offsetMinutes);
    candidates.push(occurrence({
      request,
      intended,
      target,
      offsetMinutes,
      custom: false,
      quietHours,
    }));
  });

  (Array.isArray(input.customTimes) ? input.customTimes : []).forEach((custom) => {
    if (!isValidReminderDate(custom?.date) || !isValidReminderTime(custom?.time)) {
      throw new TypeError("自訂提醒必須包含有效的本地日期與時間");
    }
    const intended = localDateTime(custom.date, custom.time);
    candidates.push(occurrence({
      request,
      intended,
      target,
      offsetMinutes: null,
      custom: true,
      quietHours,
    }));
  });

  const unique = new Map();
  candidates.forEach((item) => {
    if (!unique.has(item.fingerprint)) unique.set(item.fingerprint, item);
  });
  return Object.freeze([...unique.values()].sort((left, right) => (
    left.scheduledFor.localeCompare(right.scheduledFor)
    || left.fingerprint.localeCompare(right.fingerprint)
  )));
}

export function reminderState(row, reference = new Date()) {
  if (row?.dismissed_at) return "dismissed";
  if (row?.snoozed_until) return "snoozed";
  if (row?.acknowledged_at) return "acknowledged";
  if (row?.shown_at) return "shown";
  return "scheduled";
}

function effectiveSchedule(row) {
  return row?.snoozed_until || row?.scheduled_for || null;
}

export function groupDueReminders(rows = [], {
  reference = new Date(),
} = {}) {
  const now = reference instanceof Date ? reference : new Date(reference);
  if (Number.isNaN(now.getTime())) throw new TypeError("提醒檢查時間無效");
  const due = rows.filter((row) => {
    if (!row || row.deleted_at || row.dismissed_at || row.acknowledged_at) return false;
    if (row.shown_at && !row.snoozed_until) return false;
    const scheduled = effectiveSchedule(row);
    return scheduled && !Number.isNaN(Date.parse(scheduled)) && Date.parse(scheduled) <= now.getTime();
  });
  const groups = new Map();
  due.forEach((row) => {
    const scheduled = effectiveSchedule(row);
    const minuteKey = new Date(scheduled).toISOString().slice(0, 16);
    if (!groups.has(minuteKey)) groups.set(minuteKey, []);
    groups.get(minuteKey).push(structuredClone(row));
  });
  return Object.freeze([...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([minuteKey, items]) => Object.freeze({
      id: `reminder-group:${minuteKey}`,
      scheduledFor: `${minuteKey}:00.000Z`,
      count: items.length,
      title: items.length === 1 ? items[0].title : `${items[0].title}，另有 ${items.length - 1} 項提醒`,
      body: items.length === 1
        ? String(items[0].body ?? "")
        : items.map((item) => item.title).join("、"),
      items: Object.freeze(items),
    })));
}

export function reminderCapability() {
  return Object.freeze({
    inApp: true,
    backgroundWebPush: false,
    explanation: "本版本支援 App 內提醒；未設定背景 Web Push，App 完全關閉時不保證送達。",
  });
}
