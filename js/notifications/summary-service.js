import {
  buildEveningSummary,
  buildMorningSummary,
  buildWeeklySummary,
} from "../reminders/summaries.js";
import { nextAllowedReminderTime } from "../reminders/domain.js";
import { localDateKey } from "../utils/date.js";

const CLOCK_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const SUMMARY_KIND = Object.freeze({
  morning: Object.freeze({ title: "早晨摘要", windowMinutes: 12 * 60 }),
  evening: Object.freeze({ title: "晚間摘要", windowMinutes: 12 * 60 }),
  weekly: Object.freeze({ title: "每週摘要", windowMinutes: 24 * 60 }),
});

function asDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("摘要通知時間無效");
  return date;
}

function localDate(value, time = "12:00") {
  const [year, month, day] = String(value).split("-").map(Number);
  const [hour, minute] = String(time).split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function shiftDate(value, amount) {
  const date = localDate(value);
  date.setDate(date.getDate() + amount);
  return localDateKey(date);
}

function time(value, fallback) {
  const candidate = String(value ?? fallback);
  return CLOCK_TIME.test(candidate) ? candidate : fallback;
}

export function normalizeSummaryNotificationPreferences(value = {}) {
  const weekday = Number(value.weeklyWeekday);
  return Object.freeze({
    morningEnabled: value.morningEnabled !== false,
    morningTime: time(value.morningTime, "08:00"),
    eveningEnabled: value.eveningEnabled !== false,
    eveningTime: time(value.eveningTime, "20:00"),
    weeklyEnabled: value.weeklyEnabled !== false,
    weeklyWeekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : 1,
    weeklyTime: time(value.weeklyTime, "08:00"),
  });
}

export function summaryNotificationFingerprint(kind, cycleKey) {
  if (!Object.hasOwn(SUMMARY_KIND, kind)) throw new TypeError("摘要通知類型無效");
  const key = String(cycleKey ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new TypeError("摘要通知週期無效");
  return `flowday-summary:v1:${kind}:${key}`;
}

function buildSummary(kind, items, intendedAt) {
  if (kind === "morning") return buildMorningSummary(items, { reference: intendedAt });
  if (kind === "evening") return buildEveningSummary(items, { reference: intendedAt });
  return buildWeeklySummary(items, { reference: intendedAt });
}

function hasSummaryContent(kind, summary) {
  if (kind === "morning") return summary.counts.today + summary.counts.overdue > 0;
  if (kind === "evening") {
    return summary.counts.completedToday + summary.counts.unfinished + summary.counts.tomorrow > 0;
  }
  return summary.counts.total > 0;
}

function candidateBody(kind, summary) {
  if (kind === "morning") {
    const details = [
      summary.counts.classes ? `${summary.counts.classes} 堂課` : "",
      summary.counts.deadlines ? `${summary.counts.deadlines} 項今天到期` : "",
    ].filter(Boolean).join("・");
    return details ? `${summary.headline}。${details}` : summary.headline;
  }
  if (kind === "weekly" && summary.counts.exams) {
    return `${summary.headline}，包含 ${summary.counts.exams} 場考試`;
  }
  return summary.headline;
}

function candidatesForDate(dateKey, preferences) {
  const candidates = [];
  if (preferences.morningEnabled) {
    candidates.push({ kind: "morning", dateKey, clockTime: preferences.morningTime });
  }
  if (preferences.eveningEnabled) {
    candidates.push({ kind: "evening", dateKey, clockTime: preferences.eveningTime });
  }
  if (preferences.weeklyEnabled
    && localDate(dateKey).getDay() === preferences.weeklyWeekday) {
    candidates.push({ kind: "weekly", dateKey, clockTime: preferences.weeklyTime });
  }
  return candidates;
}

export function dueSummaryNotifications({
  items = [],
  preferences = {},
  quietHours = {},
  reference = new Date(),
} = {}) {
  const clock = asDate(reference);
  const today = localDateKey(clock);
  const normalized = normalizeSummaryNotificationPreferences(preferences);
  // 前一天只用來承接跨午夜的勿擾延後；一般錯過的摘要不會隔天補送。
  const rawCandidates = [today, shiftDate(today, -1)]
    .flatMap((dateKey) => candidatesForDate(dateKey, normalized));
  const due = rawCandidates.flatMap((candidate) => {
    const intendedAt = localDate(candidate.dateKey, candidate.clockTime);
    const deliverAt = nextAllowedReminderTime(intendedAt, quietHours);
    if (localDateKey(deliverAt) !== today || clock.getTime() < deliverAt.getTime()) return [];
    const normalExpiry = new Date(
      intendedAt.getTime() + SUMMARY_KIND[candidate.kind].windowMinutes * 60_000,
    );
    const delayedExpiry = new Date(deliverAt.getTime() + 60 * 60_000);
    const expiresAt = normalExpiry.getTime() > delayedExpiry.getTime()
      ? normalExpiry
      : delayedExpiry;
    if (clock.getTime() >= expiresAt.getTime()) return [];
    const summary = buildSummary(candidate.kind, items, intendedAt);
    if (!hasSummaryContent(candidate.kind, summary)) return [];
    const cycleKey = candidate.kind === "weekly" ? summary.startDate : candidate.dateKey;
    return [Object.freeze({
      kind: candidate.kind,
      fingerprint: summaryNotificationFingerprint(candidate.kind, cycleKey),
      type: `summary-${candidate.kind}`,
      title: SUMMARY_KIND[candidate.kind].title,
      body: candidateBody(candidate.kind, summary),
      scheduledFor: deliverAt.toISOString(),
      intendedAt: intendedAt.toISOString(),
      delayedByQuietHours: deliverAt.getTime() !== intendedAt.getTime(),
      summary,
    })];
  });
  return Object.freeze(due);
}

export async function deliverDueSummaryNotifications({
  items = [],
  preferences = {},
  quietHours = {},
  reference = new Date(),
  listNotifications,
  createNotification,
} = {}) {
  if (typeof listNotifications !== "function" || typeof createNotification !== "function") {
    throw new TypeError("摘要通知需要可讀寫的通知服務");
  }
  const existing = new Set(
    listNotifications().map((item) => String(item?.fingerprint ?? "")).filter(Boolean),
  );
  const due = dueSummaryNotifications({ items, preferences, quietHours, reference });
  const created = [];
  for (const candidate of due) {
    if (existing.has(candidate.fingerprint)) continue;
    const notification = await createNotification({
      fingerprint: candidate.fingerprint,
      type: candidate.type,
      title: candidate.title,
      body: candidate.body,
      scheduledFor: candidate.scheduledFor,
    });
    existing.add(candidate.fingerprint);
    created.push(Object.freeze({ ...candidate, notification }));
  }
  return Object.freeze({
    due,
    created: Object.freeze(created),
    duplicateCount: due.length - created.length,
  });
}
