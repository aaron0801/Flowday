import { reportIssue } from "../diagnostics/diagnostics.js";
import { runOperation, runStateTransaction } from "../diagnostics/operations.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { getDayDistance, localDateKey } from "../utils/date.js";
import {
  CATEGORY_LABELS,
  DEFAULT_REMINDER_PRESETS,
  SCHOOL_EVENT_CATEGORIES,
  SCHOOL_EVENT_IMPORTANCE,
  SCHOOL_CALENDAR_DATA_PATH,
  SCHOOL_CALENDAR_SCHEMA_VERSION,
  SCHOOL_CALENDAR_STORAGE_KEY,
  SCHOOL_PROFILE,
} from "./constants.js";
import { validateSchoolCalendarDataset } from "./schema.js";

const clone = (value) => structuredClone(value);
const listeners = new Set();
const VIEW_MODES = new Set(["list", "month"]);
const SEMESTERS = new Set(["all", "115-1", "115-2"]);
const FILTERS = new Set([
  "all",
  "important",
  "course-selection",
  "examination",
  "holiday",
  "school-event",
  "handled",
  "hidden",
]);

function defaultUi() {
  return {
    viewMode: "list",
    semester: "all",
    filter: "all",
    searchQuery: "",
    selectedDate: "",
    month: "2026-08",
  };
}

function defaultPreferences() {
  return {
    enabled: true,
    audiences: [...SCHOOL_PROFILE.defaultAudiences],
    showOtherAudiences: false,
    calendarViewMode: "list",
    hiddenCategories: [],
    reminderDefaults: clone(DEFAULT_REMINDER_PRESETS),
  };
}

function defaultPersistedState() {
  return {
    schemaVersion: SCHOOL_CALENDAR_SCHEMA_VERSION,
    eventOverrides: {},
    preferences: defaultPreferences(),
    shownReminders: {},
    sourceRecords: {},
    sourceChanges: {},
    removedSourceRecords: {},
    lastReminderCheck: null,
    lastImportAt: null,
  };
}

let state = {
  ready: false,
  loading: false,
  dataset: null,
  officialEvents: [],
  removedEvents: [],
  sourceChanges: [],
  persisted: defaultPersistedState(),
  ui: defaultUi(),
};

function storage() {
  return typeof window === "undefined" ? null : window.localStorage;
}

function normalizePersistedState(value = {}) {
  const defaults = defaultPersistedState();
  const eventOverrides = value.eventOverrides && typeof value.eventOverrides === "object"
    ? Object.fromEntries(
      Object.entries(value.eventOverrides)
        .filter(([id, override]) => typeof id === "string" && override && typeof override === "object")
        .slice(0, 5000)
        .map(([id, override]) => [id, {
          userStatus: override.userStatus === "handled" ? "handled" : "pending",
          isHidden: override.isHidden === true,
          reminderPreset: Array.isArray(override.reminderPreset)
            ? [...new Set(override.reminderPreset.map(Number).filter((offset) => Number.isInteger(offset) && offset >= 0 && offset <= 365))]
            : null,
          reminderState: ["scheduled", "shown", "acknowledged", "snoozed", "dismissed"].includes(override.reminderState)
            ? override.reminderState
            : "scheduled",
          snoozedUntil: /^\d{4}-\d{2}-\d{2}$/.test(String(override.snoozedUntil ?? ""))
            ? override.snoozedUntil
            : null,
          remindersEnabled: override.remindersEnabled !== false,
          updatedAt: String(override.updatedAt ?? ""),
        }]),
    )
    : {};
  const audiences = Array.isArray(value.preferences?.audiences)
    ? [...new Set(value.preferences.audiences.filter((item) => typeof item === "string"))]
    : defaults.preferences.audiences;
  const hiddenCategories = Array.isArray(value.preferences?.hiddenCategories)
    ? [...new Set(value.preferences.hiddenCategories.filter((item) => SCHOOL_EVENT_CATEGORIES.includes(item)))]
    : [];
  const reminderDefaults = Object.fromEntries(SCHOOL_EVENT_IMPORTANCE.map((importance) => {
    const values = value.preferences?.reminderDefaults?.[importance];
    return [
      importance,
      Array.isArray(values)
        ? [...new Set(values.map(Number).filter((offset) =>
            Number.isInteger(offset) && offset >= 0 && offset <= 365,
          ))].sort((a, b) => b - a)
        : [...DEFAULT_REMINDER_PRESETS[importance]],
    ];
  }));
  return {
    schemaVersion: SCHOOL_CALENDAR_SCHEMA_VERSION,
    eventOverrides,
    preferences: {
      ...defaults.preferences,
      ...(value.preferences ?? {}),
      audiences: audiences.length ? audiences : defaults.preferences.audiences,
      showOtherAudiences: value.preferences?.showOtherAudiences === true,
      calendarViewMode: VIEW_MODES.has(value.preferences?.calendarViewMode)
        ? value.preferences.calendarViewMode
        : "list",
      hiddenCategories,
      reminderDefaults,
    },
    shownReminders: value.shownReminders && typeof value.shownReminders === "object"
      ? Object.fromEntries(Object.entries(value.shownReminders).slice(-2000))
      : {},
    sourceRecords: value.sourceRecords && typeof value.sourceRecords === "object"
      ? Object.fromEntries(Object.entries(value.sourceRecords).slice(-5000))
      : {},
    sourceChanges: value.sourceChanges && typeof value.sourceChanges === "object"
      ? Object.fromEntries(Object.entries(value.sourceChanges).slice(-5000))
      : {},
    removedSourceRecords: value.removedSourceRecords && typeof value.removedSourceRecords === "object"
      ? Object.fromEntries(Object.entries(value.removedSourceRecords).slice(-5000))
      : {},
    lastReminderCheck: String(value.lastReminderCheck ?? "") || null,
    lastImportAt: String(value.lastImportAt ?? "") || null,
  };
}

function loadPersistedState() {
  try {
    const serialized = storage()?.getItem(SCHOOL_CALENDAR_STORAGE_KEY);
    return normalizePersistedState(serialized ? JSON.parse(serialized) : {});
  } catch (error) {
    reportIssue({
      type: "school-calendar-import",
      location: "Flowday 啟動 → 校務行事曆",
      blockedAction: "讀取校務事件狀態",
      reason: "Safari 無法讀取校務行事曆的裝置狀態",
      recommendation: "官方事件仍可查看；已處理與提醒狀態會先使用預設值。",
      error,
    });
    return defaultPersistedState();
  }
}

function savePersistedState() {
  try {
    storage()?.setItem(SCHOOL_CALENDAR_STORAGE_KEY, JSON.stringify(state.persisted));
    return true;
  } catch (error) {
    reportIssue({
      type: "school-calendar-reminder",
      location: "校務行事曆 → 裝置狀態",
      blockedAction: "保存已處理、隱藏或提醒設定",
      reason: "Safari 無法寫入校務行事曆狀態",
      recommendation: "目前畫面仍可使用；請確認 Safari 網站儲存空間後再試一次。",
      error,
    });
    return false;
  }
}

function applyDurableOverrides() {
  const repository = flowdayRuntime()?.repository;
  if (!repository || !state.officialEvents.length) return;
  const eventsByFingerprint = new Map(
    state.officialEvents.map((event) => [event.sourceFingerprint, event]),
  );
  repository.list("school_event_states").forEach((row) => {
    const event = eventsByFingerprint.get(row.source_fingerprint);
    if (!event) return;
    const reminder = row.reminder_override && typeof row.reminder_override === "object"
      ? row.reminder_override
      : {};
    state.persisted.eventOverrides[event.id] = {
      userStatus: row.processed_at ? "handled" : "pending",
      isHidden: Boolean(row.hidden_at),
      snoozedUntil: row.snoozed_until
        ? String(row.snoozed_until).slice(0, 10)
        : null,
      reminderPreset: Array.isArray(reminder.preset) ? reminder.preset : null,
      remindersEnabled: reminder.enabled !== false,
      reminderState: reminder.state ?? "scheduled",
      updatedAt: row.updated_at,
    };
  });
  const durablePreferences = repository.list("user_preferences")[0]?.values?.schoolCalendar;
  if (durablePreferences && typeof durablePreferences === "object") {
    state.persisted.preferences = normalizePersistedState({
      ...state.persisted,
      preferences: { ...state.persisted.preferences, ...durablePreferences },
    }).preferences;
  }
}

function emit(action = "change") {
  listeners.forEach((listener) => {
    try {
      listener(getSchoolCalendarState(), action);
    } catch {
      // 訂閱者失敗不應阻止校務狀態更新，也不可造成診斷遞迴。
    }
  });
}

function composedEvent(event, extra = {}) {
  const override = state.persisted.eventOverrides[event.id] ?? {};
  return {
    ...event,
    userStatus: override.userStatus ?? event.userStatus ?? "pending",
    isHidden: override.isHidden ?? event.isHidden ?? false,
    reminderPreset: override.reminderPreset
      ?? state.persisted.preferences.reminderDefaults?.[event.importance]
      ?? event.reminderPreset
      ?? [],
    reminderState: override.reminderState ?? "scheduled",
    snoozedUntil: override.snoozedUntil ?? null,
    remindersEnabled: override.remindersEnabled !== false,
    sourceChanged: state.sourceChanges.some((change) => change.id === event.id),
    sourceChange: state.sourceChanges.find((change) => change.id === event.id) ?? null,
    sourceRemoved: false,
    ...extra,
  };
}

function audienceRelevant(event, { showOtherAudiences = state.persisted.preferences.showOtherAudiences } = {}) {
  if (showOtherAudiences) return true;
  const selected = new Set(state.persisted.preferences.audiences);
  return event.audience.includes("all") || event.audience.some((audience) => selected.has(audience));
}

export function mergeSchoolCalendarData(previousDataset, nextDataset, persistedState = {}) {
  const validation = validateSchoolCalendarDataset(nextDataset);
  if (!validation.ok) {
    return { ok: false, validation, events: [], removedEvents: [], sourceChanges: [] };
  }
  const previous = new Map((previousDataset?.events ?? []).map((event) => [event.id, event]));
  const next = new Map(nextDataset.events.map((event) => [event.id, event]));
  const seenFingerprints = new Set();
  const events = nextDataset.events.filter((event) => {
    if (seenFingerprints.has(event.sourceFingerprint)) return false;
    seenFingerprints.add(event.sourceFingerprint);
    return true;
  });
  const sourceChanges = events.flatMap((event) => {
    const old = previous.get(event.id);
    if (!old || old.sourceFingerprint === event.sourceFingerprint) return [];
    return [{
      id: event.id,
      changedFields: [
        old.startDate !== event.startDate || old.endDate !== event.endDate ? "date" : null,
        old.title !== event.title ? "title" : null,
      ].filter(Boolean),
      oldStartDate: old.startDate,
      oldEndDate: old.endDate,
      newStartDate: event.startDate,
      newEndDate: event.endDate,
      detectedAt: new Date().toISOString(),
    }];
  });
  const removedEvents = [...previous.values()]
    .filter((event) => !next.has(event.id))
    .map((event) => ({
      ...event,
      sourceRemoved: true,
      userStatus: persistedState.eventOverrides?.[event.id]?.userStatus ?? event.userStatus,
      isHidden: persistedState.eventOverrides?.[event.id]?.isHidden ?? event.isHidden,
    }));
  return { ok: true, validation, events, removedEvents, sourceChanges };
}

async function fetchDataset(fetcher) {
  const response = await fetcher(SCHOOL_CALENDAR_DATA_PATH, { cache: "no-store" });
  if (!response.ok) throw new Error(`School calendar data responded ${response.status}`);
  return response.json();
}

export async function initializeSchoolCalendar({
  data = null,
  fetcher = globalThis.fetch,
} = {}) {
  if (state.loading) return false;
  state.loading = true;
  state.persisted = loadPersistedState();
  const previousDataset = state.dataset ?? {
    events: Object.values(state.persisted.sourceRecords),
  };
  const result = await runOperation({
    key: "school-calendar:initialize",
    label: "載入校務行事曆",
    issueType: "school-calendar-import",
    location: "Flowday 啟動 → 校務行事曆",
    blockedAction: "載入南臺科技大學行事曆",
    reason: "App 內的校務行事曆資料無法讀取或格式不正確",
    recommendation: "作業功能仍可使用；恢復網路後重新開啟 Flowday，或到設定重新載入資料。",
    routeSensitive: false,
    timeoutMs: 5000,
    execute: async () => {
      const nextDataset = data ?? await fetchDataset(fetcher);
      const merged = mergeSchoolCalendarData(previousDataset, nextDataset, state.persisted);
      if (!merged.ok) {
        const error = new Error(`Invalid school calendar: ${merged.validation.errors.join(",")}`);
        error.name = "SchoolCalendarValidationError";
        throw error;
      }
      state.dataset = clone(nextDataset);
      state.officialEvents = clone(merged.events);
      state.persisted.sourceChanges = {
        ...state.persisted.sourceChanges,
        ...Object.fromEntries(merged.sourceChanges.map((change) => [change.id, change])),
      };
      const nextIds = new Set(merged.events.map((event) => event.id));
      state.persisted.removedSourceRecords = {
        ...Object.fromEntries(
          Object.entries(state.persisted.removedSourceRecords)
            .filter(([id]) => !nextIds.has(id)),
        ),
        ...Object.fromEntries(merged.removedEvents.map((event) => [event.id, event])),
      };
      state.persisted.sourceRecords = Object.fromEntries(merged.events.map((event) => [
        event.id,
        {
          id: event.id,
          title: event.title,
          semester: event.semester,
          startDate: event.startDate,
          endDate: event.endDate,
          category: event.category,
          importance: event.importance,
          audience: event.audience,
          sourceUrl: event.sourceUrl,
          sourceUpdatedAt: event.sourceUpdatedAt,
          sourceFingerprint: event.sourceFingerprint,
          sourceRevision: event.sourceRevision,
        },
      ]));
      state.removedEvents = clone(Object.values(state.persisted.removedSourceRecords));
      state.sourceChanges = clone(Object.values(state.persisted.sourceChanges));
      applyDurableOverrides();
      state.persisted.lastImportAt = new Date().toISOString();
      state.ui.viewMode = state.persisted.preferences.calendarViewMode;
      savePersistedState();
      return true;
    },
  });
  state.loading = false;
  state.ready = result.ok;
  emit(result.ok ? "initialize" : "initializeFailed");
  return result.ok;
}

export async function reloadSchoolCalendarData(options = {}) {
  return initializeSchoolCalendar(options);
}

export function getSchoolCalendarState() {
  return {
    ready: state.ready,
    loading: state.loading,
    metadata: state.dataset
      ? {
          schemaVersion: state.dataset.schemaVersion,
          schoolId: state.dataset.schoolId,
          schoolName: state.dataset.schoolName,
          academicYear: state.dataset.academicYear,
          sourceUrl: state.dataset.sourceUrl,
          sourcePageUrl: state.dataset.sourcePageUrl,
          sourceUpdatedAt: state.dataset.sourceUpdatedAt,
          importedAt: state.dataset.importedAt,
          sourceRevision: state.dataset.sourceRevision,
          sourceAudit: clone(state.dataset.sourceAudit),
        }
      : null,
    events: state.officialEvents.map((event) => composedEvent(event)),
    removedEvents: state.removedEvents.map((event) => ({
      ...clone(event),
      userStatus: state.persisted.eventOverrides[event.id]?.userStatus ?? "pending",
      isHidden: state.persisted.eventOverrides[event.id]?.isHidden ?? false,
      sourceRemoved: true,
    })),
    sourceChanges: clone(state.sourceChanges),
    preferences: clone(state.persisted.preferences),
    shownReminders: clone(state.persisted.shownReminders),
    lastReminderCheck: state.persisted.lastReminderCheck,
    lastImportAt: state.persisted.lastImportAt,
    ui: clone(state.ui),
  };
}

export function subscribeSchoolCalendar(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSchoolCalendarEvent(eventId) {
  const event = state.officialEvents.find((item) => item.id === eventId);
  return event ? composedEvent(event) : null;
}

function filterMatches(event, filter) {
  if (filter === "important") return ["critical", "high"].includes(event.importance);
  if (filter === "course-selection") return ["course-selection", "add-drop"].includes(event.category);
  if (filter === "examination") return event.category === "examination";
  if (filter === "holiday") return event.category === "holiday";
  if (filter === "school-event") return ["school-event", "semester", "graduation"].includes(event.category);
  if (filter === "handled") return event.userStatus === "handled";
  if (filter === "hidden") return event.isHidden;
  return true;
}

export function selectSchoolCalendarEvents({
  includeOtherAudiences,
  includeHidden = false,
  semester = state.ui.semester,
  filter = state.ui.filter,
  searchQuery = state.ui.searchQuery,
} = {}) {
  const query = String(searchQuery ?? "").trim().toLocaleLowerCase("zh-Hant");
  return state.officialEvents
    .map((event) => composedEvent(event))
    .filter((event) => audienceRelevant(event, { showOtherAudiences: includeOtherAudiences }))
    .filter((event) => !state.persisted.preferences.hiddenCategories.includes(event.category))
    .filter((event) => includeHidden || filter === "hidden" || !event.isHidden)
    .filter((event) => semester === "all" || event.semester === semester)
    .filter((event) => filterMatches(event, filter))
    .filter((event) => {
      if (!query) return true;
      return [
        event.title,
        event.description,
        CATEGORY_LABELS[event.category],
        event.startDate,
        event.endDate,
        event.semester,
      ].join(" ").toLocaleLowerCase("zh-Hant").includes(query);
    })
    .sort((a, b) =>
      a.startDate.localeCompare(b.startDate)
      || a.endDate.localeCompare(b.endDate)
      || a.title.localeCompare(b.title, "zh-Hant"),
    );
}

export function selectHomeSchoolReminders(limit = 3, reference = new Date()) {
  const importanceRank = { critical: 0, high: 1, normal: 2, low: 3 };
  return state.officialEvents
    .map((event) => composedEvent(event))
    .filter((event) => audienceRelevant(event))
    .filter((event) => !event.isHidden && event.userStatus !== "handled")
    .filter((event) => getDayDistance(event.endDate, reference) >= 0)
    .sort((a, b) =>
      importanceRank[a.importance] - importanceRank[b.importance]
      || getDayDistance(a.startDate, reference) - getDayDistance(b.startDate, reference)
      || a.title.localeCompare(b.title, "zh-Hant"),
    )
    .slice(0, Math.max(0, Number(limit) || 0));
}

export function setSchoolCalendarUi(updates = {}) {
  const result = runStateTransaction({
    key: "school-calendar:ui",
    label: "更新校務行事曆顯示",
    issueType: "school-calendar-import",
    location: "校務行事曆",
    blockedAction: "更新顯示模式或篩選",
    reason: "校務行事曆的暫時顯示狀態無法更新",
    recommendation: "重新進入校務行事曆後再試一次。",
    snapshot: () => state.ui,
    rollback: (snapshot) => {
      state.ui = snapshot;
    },
    failWhen: () => false,
    execute: () => {
      if (updates.viewMode && VIEW_MODES.has(updates.viewMode)) state.ui.viewMode = updates.viewMode;
      if (updates.semester && SEMESTERS.has(updates.semester)) state.ui.semester = updates.semester;
      if (updates.filter && FILTERS.has(updates.filter)) state.ui.filter = updates.filter;
      if (updates.searchQuery !== undefined) state.ui.searchQuery = String(updates.searchQuery);
      if (updates.selectedDate !== undefined) state.ui.selectedDate = String(updates.selectedDate);
      if (/^\d{4}-\d{2}$/.test(String(updates.month ?? ""))) state.ui.month = updates.month;
      if (updates.viewMode) {
        state.persisted.preferences.calendarViewMode = state.ui.viewMode;
        savePersistedState();
      }
      emit("ui");
      return true;
    },
  });
  return result.ok;
}

export function updateSchoolCalendarPreferences(updates = {}) {
  const result = runStateTransaction({
    key: "school-calendar:preferences",
    label: "儲存校務行事曆偏好",
    issueType: "school-calendar-reminder",
    location: "設定 → 學校與校務行事曆",
    blockedAction: "儲存校務顯示與提醒偏好",
    reason: "校務行事曆偏好無法安全保存",
    recommendation: "目前資料不會被刪除；重新調整後再試一次。",
    snapshot: () => state.persisted,
    rollback: (snapshot) => {
      state.persisted = snapshot;
    },
    execute: () => {
      state.persisted.preferences = normalizePersistedState({
        ...state.persisted,
        preferences: { ...state.persisted.preferences, ...updates },
      }).preferences;
      if (!savePersistedState()) return false;
      emit("preferences");
      return true;
    },
  });
  return result.ok;
}

export function updateSchoolCalendarEventState(eventId, updates = {}) {
  const event = state.officialEvents.find((item) => item.id === eventId);
  if (!event) {
    reportIssue({
      type: "school-calendar-import",
      location: "校務行事曆 → 事件詳情",
      blockedAction: "更新事件狀態",
      reason: "找不到這筆官方校務事件",
      recommendation: "返回校務行事曆後重新選擇事件。",
    });
    return false;
  }
  const result = runStateTransaction({
    key: `school-calendar:event:${eventId}`,
    label: "更新校務事件",
    issueType: "school-calendar-reminder",
    location: `校務行事曆 → ${event.title}`,
    blockedAction: "更新已處理、隱藏或提醒設定",
    reason: "裝置狀態無法安全保存",
    recommendation: "官方事件不會被刪除；請稍後重新設定。",
    snapshot: () => state.persisted,
    rollback: (snapshot) => {
      state.persisted = snapshot;
    },
    execute: () => {
      const current = state.persisted.eventOverrides[eventId] ?? {};
      const next = {
        ...current,
        ...(updates.userStatus !== undefined
          ? { userStatus: updates.userStatus === "handled" ? "handled" : "pending" }
          : {}),
        ...(updates.isHidden !== undefined ? { isHidden: Boolean(updates.isHidden) } : {}),
        ...(updates.reminderPreset !== undefined
          ? {
              reminderPreset: [...new Set(
                updates.reminderPreset.map(Number).filter((offset) =>
                  Number.isInteger(offset) && offset >= 0 && offset <= 365,
                ),
              )].sort((a, b) => b - a),
            }
          : {}),
        ...(updates.reminderState !== undefined ? { reminderState: updates.reminderState } : {}),
        ...(updates.snoozedUntil !== undefined ? { snoozedUntil: updates.snoozedUntil || null } : {}),
        ...(updates.remindersEnabled !== undefined
          ? { remindersEnabled: Boolean(updates.remindersEnabled) }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      state.persisted.eventOverrides[eventId] = next;
      if (!savePersistedState()) return false;
      emit("eventState");
      return true;
    },
  });
  return result.ok;
}

export function markSchoolCalendarEventHandled(eventId, handled = true) {
  return updateSchoolCalendarEventState(eventId, {
    userStatus: handled ? "handled" : "pending",
    reminderState: handled ? "acknowledged" : "scheduled",
  });
}

export function hideSchoolCalendarEvent(eventId, hidden = true) {
  return updateSchoolCalendarEventState(eventId, { isHidden: hidden });
}

export function markReminderOccurrence(eventId, occurrenceKey, status) {
  if (!["shown", "acknowledged", "snoozed", "dismissed"].includes(status)) return false;
  state.persisted.shownReminders[occurrenceKey] = {
    eventId,
    status,
    at: new Date().toISOString(),
  };
  state.persisted.lastReminderCheck = new Date().toISOString();
  const saved = savePersistedState();
  if (saved) emit("reminder");
  return saved;
}

export function setLastReminderCheck(value = new Date().toISOString()) {
  state.persisted.lastReminderCheck = value;
  savePersistedState();
}

export function schoolCalendarMetrics() {
  const events = state.officialEvents.map((event) => composedEvent(event));
  return {
    enabled: state.persisted.preferences.enabled,
    schoolId: state.dataset?.schoolId ?? null,
    academicYear: state.dataset?.academicYear ?? null,
    sourceRevision: state.dataset?.sourceRevision ?? null,
    sourceUpdatedAt: state.dataset?.sourceUpdatedAt ?? null,
    eventCount: events.length,
    hiddenEventCount: events.filter((event) => event.isHidden).length,
    sourceChangedCount: state.sourceChanges.length,
    sourceRemovedCount: state.removedEvents.length,
    lastImportAt: state.persisted.lastImportAt,
    lastReminderCheck: state.persisted.lastReminderCheck,
    icsExportSupported: typeof Blob !== "undefined"
      && typeof URL !== "undefined"
      && typeof URL.createObjectURL === "function",
  };
}

export function __resetSchoolCalendarForTests() {
  state = {
    ready: false,
    loading: false,
    dataset: null,
    officialEvents: [],
    removedEvents: [],
    sourceChanges: [],
    persisted: defaultPersistedState(),
    ui: defaultUi(),
  };
  listeners.clear();
}

export function currentSchoolCalendarDate(reference = new Date()) {
  return localDateKey(reference);
}
