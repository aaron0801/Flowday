import { getDayDistance, localDateKey, parseLocalDate } from "../utils/date.js";
import {
  getSchoolCalendarState,
  markReminderOccurrence,
  setLastReminderCheck,
  updateSchoolCalendarEventState,
} from "./store.js";

const IMPORTANCE_RANK = Object.freeze({
  critical: 0,
  high: 1,
  normal: 2,
  low: 3,
});

function dateAtOffset(value, offset) {
  const date = parseLocalDate(value);
  if (Number.isNaN(date.getTime())) return "";
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + Number(offset));
  return localDateKey(date);
}

export function reminderOccurrenceKey(eventId, startDate, offset) {
  return `${eventId}:${startDate}:${Number(offset)}`;
}

export function getDueSchoolCalendarReminders({
  events = [],
  shownReminders = {},
  reference = new Date(),
} = {}) {
  const today = localDateKey(reference);
  const due = [];
  events.forEach((event) => {
    if (event.isHidden || event.userStatus === "handled" || event.remindersEnabled === false) return;
    if (event.reminderState === "dismissed") return;
    if (event.snoozedUntil) {
      if (event.snoozedUntil !== today) return;
      const occurrenceKey = `${event.id}:snooze:${today}`;
      if (!shownReminders[occurrenceKey]) {
        due.push({ event, offset: null, occurrenceKey, reason: "snoozed" });
      }
      return;
    }
    if (getDayDistance(event.endDate, reference) < 0) return;
    (event.reminderPreset ?? []).forEach((offset) => {
      if (dateAtOffset(event.startDate, -Number(offset)) !== today) return;
      const occurrenceKey = reminderOccurrenceKey(event.id, event.startDate, offset);
      if (shownReminders[occurrenceKey]) return;
      due.push({ event, offset: Number(offset), occurrenceKey, reason: "scheduled" });
    });
  });
  return due.sort((a, b) =>
    IMPORTANCE_RANK[a.event.importance] - IMPORTANCE_RANK[b.event.importance]
    || getDayDistance(a.event.startDate, reference) - getDayDistance(b.event.startDate, reference)
    || a.event.title.localeCompare(b.event.title, "zh-Hant"),
  );
}

export function checkSchoolCalendarReminders(reference = new Date()) {
  const calendar = getSchoolCalendarState();
  const due = getDueSchoolCalendarReminders({
    events: calendar.events,
    shownReminders: calendar.shownReminders,
    reference,
  });
  due.forEach(({ event, occurrenceKey }) => {
    markReminderOccurrence(event.id, occurrenceKey, "shown");
    updateSchoolCalendarEventState(event.id, { reminderState: "shown" });
  });
  setLastReminderCheck(reference.toISOString());
  return due;
}

export function snoozeSchoolCalendarReminder(eventId, dateKey) {
  return updateSchoolCalendarEventState(eventId, {
    snoozedUntil: dateKey,
    reminderState: "snoozed",
  });
}

export function acknowledgeSchoolCalendarReminder(eventId) {
  return updateSchoolCalendarEventState(eventId, {
    snoozedUntil: null,
    reminderState: "acknowledged",
  });
}

export function dismissSchoolCalendarReminder(eventId) {
  return updateSchoolCalendarEventState(eventId, {
    snoozedUntil: null,
    reminderState: "dismissed",
    remindersEnabled: false,
  });
}

export function schoolCalendarNotificationCapability(environment = {}) {
  const win = environment.window ?? globalThis.window;
  const nav = environment.navigator ?? win?.navigator ?? globalThis.navigator;
  const notification = environment.Notification ?? globalThis.Notification;
  return {
    notificationsSupported: typeof notification !== "undefined",
    permission: notification?.permission ?? "unsupported",
    serviceWorkerSupported: Boolean(nav && "serviceWorker" in nav),
    pushSupported: Boolean(win && "PushManager" in win),
    backgroundDeliveryAvailable: false,
    explanation: "本版本只提供 App 內提醒與 Apple Calendar 提醒；App 完全關閉時不保證準時通知。",
  };
}

export function startSchoolCalendarReminderChecks({
  onReminders = () => {},
  shouldDeliver = () => true,
  now = () => new Date(),
  intervalMs = 60 * 60 * 1000,
} = {}) {
  const doc = globalThis.document;
  const win = globalThis.window;
  let lastDate = "";
  const run = () => {
    const reference = now();
    const currentDate = localDateKey(reference);
    if (currentDate === lastDate && doc?.visibilityState === "hidden") return [];
    lastDate = currentDate;
    if (!shouldDeliver(reference)) return [];
    const reminders = checkSchoolCalendarReminders(reference);
    if (reminders.length) onReminders(reminders);
    return reminders;
  };
  const onVisible = () => {
    if (doc?.visibilityState === "visible") run();
  };
  const onPageShow = () => run();
  doc?.addEventListener?.("visibilitychange", onVisible);
  win?.addEventListener?.("pageshow", onPageShow);
  const intervalId = win?.setInterval?.(run, intervalMs) ?? null;
  run();
  return () => {
    doc?.removeEventListener?.("visibilitychange", onVisible);
    win?.removeEventListener?.("pageshow", onPageShow);
    if (intervalId !== null) win?.clearInterval?.(intervalId);
  };
}
