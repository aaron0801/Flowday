import { updatePreferences } from "../data/durable-actions.js";
import { flowdayRuntime } from "../platform/runtime.js";
import {
  getSchoolCalendarEvent,
  getSchoolCalendarState,
  hideSchoolCalendarEvent,
  markSchoolCalendarEventHandled,
  updateSchoolCalendarEventState,
  updateSchoolCalendarPreferences,
} from "./store.js";

function repository() {
  const current = flowdayRuntime();
  if (!current?.repository) throw new Error("校務事件資料層尚未啟動");
  return current.repository;
}

function eventStateRow(event, existing, updates = {}) {
  const current = getSchoolCalendarEvent(event.id);
  const handled = updates.userStatus !== undefined
    ? updates.userStatus === "handled"
    : current.userStatus === "handled";
  const hidden = updates.isHidden !== undefined ? updates.isHidden : current.isHidden;
  const snoozedUntil = updates.snoozedUntil !== undefined
    ? updates.snoozedUntil
    : current.snoozedUntil;
  const reminderPreset = updates.reminderPreset ?? current.reminderPreset;
  const remindersEnabled = updates.remindersEnabled ?? current.remindersEnabled;
  const reminderState = updates.reminderState ?? current.reminderState;
  return {
    ...existing,
    id: existing?.id || crypto.randomUUID(),
    source_fingerprint: event.sourceFingerprint,
    processed_at: handled ? existing?.processed_at || new Date().toISOString() : null,
    hidden_at: hidden ? existing?.hidden_at || new Date().toISOString() : null,
    snoozed_until: snoozedUntil || null,
    reminder_override: {
      preset: reminderPreset,
      enabled: remindersEnabled,
      state: reminderState,
    },
    source_changed_acknowledged_at: existing?.source_changed_acknowledged_at ?? null,
  };
}

export async function updateSchoolEventStateDurable(eventId, updates = {}) {
  const event = getSchoolCalendarEvent(eventId);
  if (!event) return false;
  const repo = repository();
  const existing = repo.list("school_event_states", { includeDeleted: true })
    .find((item) => item.source_fingerprint === event.sourceFingerprint);
  await repo.mutate("school_event_states", eventStateRow(event, existing, updates), {
    baseRevision: existing?.revision ?? 0,
  });
  return updateSchoolCalendarEventState(eventId, updates);
}

export const markSchoolEventHandledDurable = (eventId, handled = true) =>
  updateSchoolEventStateDurable(eventId, {
    userStatus: handled ? "handled" : "pending",
  });

export const hideSchoolEventDurable = (eventId, hidden = true) =>
  updateSchoolEventStateDurable(eventId, { isHidden: hidden });

export async function updateSchoolPreferencesDurable(updates = {}) {
  const current = getSchoolCalendarState().preferences;
  await updatePreferences({
    schoolCalendar: {
      ...current,
      ...updates,
    },
  });
  return updateSchoolCalendarPreferences(updates);
}

// 保留舊 API 供 v0.2.1 回歸測試；產品 View 只使用 durable wrapper。
export const legacySchoolMutators = Object.freeze({
  hideSchoolCalendarEvent,
  markSchoolCalendarEventHandled,
});
