import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { __resetDiagnosticsForTests } from "../js/diagnostics/diagnostics.js";
import { schoolEventFingerprint } from "../js/school-calendar/fingerprint.js";
import {
  acknowledgeSchoolCalendarReminder,
  getDueSchoolCalendarReminders,
  reminderOccurrenceKey,
  snoozeSchoolCalendarReminder,
} from "../js/school-calendar/reminders.js";
import {
  __resetSchoolCalendarForTests,
  getSchoolCalendarEvent,
  getSchoolCalendarState,
  hideSchoolCalendarEvent,
  initializeSchoolCalendar,
  markReminderOccurrence,
  markSchoolCalendarEventHandled,
  mergeSchoolCalendarData,
  selectHomeSchoolReminders,
  selectSchoolCalendarEvents,
  setSchoolCalendarUi,
  updateSchoolCalendarEventState,
  updateSchoolCalendarPreferences,
} from "../js/school-calendar/store.js";

const dataset = JSON.parse(await readFile(
  new URL("../data/school-calendars/stust-115.json", import.meta.url),
  "utf8",
));

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    dump: () => Object.fromEntries(values),
  };
}

let storage;

beforeEach(async () => {
  __resetDiagnosticsForTests();
  __resetSchoolCalendarForTests();
  storage = memoryStorage();
  globalThis.window = { localStorage: storage, location: { hash: "#/" } };
  await initializeSchoolCalendar({ data: structuredClone(dataset) });
});

test("校務行事曆載入 72 筆官方事件", () => {
  const state = getSchoolCalendarState();
  assert.equal(state.ready, true);
  assert.equal(state.events.length, 72);
});

test("預設 audience 顯示全校與日間部大學部", () => {
  const visible = selectSchoolCalendarEvents();
  assert.equal(visible.every((event) =>
    event.audience.includes("all") || event.audience.includes("daytime-undergraduate")
  ), true);
});

test("EMBA 專屬事件預設隱藏", () => {
  assert.equal(selectSchoolCalendarEvents().some((event) =>
    event.audience.length === 1 && event.audience.includes("emba")
  ), false);
});

test("研究所專屬事件預設隱藏", () => {
  assert.equal(selectSchoolCalendarEvents().some((event) =>
    event.audience.length === 1 && event.audience.includes("graduate")
  ), false);
});

test("開啟其他學制後完整來源事件可被選取", () => {
  updateSchoolCalendarPreferences({ showOtherAudiences: true });
  const visible = selectSchoolCalendarEvents();
  assert.equal(visible.some((event) => event.audience.includes("emba")), true);
  assert.equal(visible.some((event) => event.audience.includes("graduate")), true);
});

test("標記已處理只寫入 override，不修改官方事件", () => {
  const id = dataset.events[0].id;
  const officialBefore = structuredClone(dataset.events[0]);
  assert.equal(markSchoolCalendarEventHandled(id, true), true);
  assert.equal(getSchoolCalendarEvent(id).userStatus, "handled");
  assert.deepEqual(dataset.events[0], officialBefore);
});

test("隱藏與恢復事件保留官方資料", () => {
  const id = dataset.events[1].id;
  hideSchoolCalendarEvent(id, true);
  assert.equal(getSchoolCalendarEvent(id).isHidden, true);
  assert.equal(selectSchoolCalendarEvents().some((event) => event.id === id), false);
  hideSchoolCalendarEvent(id, false);
  assert.equal(getSchoolCalendarEvent(id).isHidden, false);
});

test("自訂提醒可個別保存", () => {
  const id = dataset.events[1].id;
  updateSchoolCalendarEventState(id, { reminderPreset: [21, 7, 0] });
  assert.deepEqual(getSchoolCalendarEvent(id).reminderPreset, [21, 7, 0]);
});

test("關閉類型不會刪除官方事件", () => {
  const total = getSchoolCalendarState().events.length;
  updateSchoolCalendarPreferences({ hiddenCategories: ["holiday"] });
  assert.equal(selectSchoolCalendarEvents().some((event) => event.category === "holiday"), false);
  assert.equal(getSchoolCalendarState().events.length, total);
});

test("學期、分類與搜尋維持集中式 UI state", () => {
  setSchoolCalendarUi({
    semester: "115-1",
    filter: "examination",
    searchQuery: "期中",
    viewMode: "month",
  });
  const state = getSchoolCalendarState();
  assert.deepEqual(state.ui, {
    ...state.ui,
    semester: "115-1",
    filter: "examination",
    searchQuery: "期中",
    viewMode: "month",
  });
  assert.equal(selectSchoolCalendarEvents().every((event) =>
    event.semester === "115-1" && event.category === "examination" && event.title.includes("期中")
  ), true);
});

test("重新匯入同一版不建立重複事件", async () => {
  await initializeSchoolCalendar({ data: structuredClone(dataset) });
  const state = getSchoolCalendarState();
  assert.equal(state.events.length, 72);
  assert.equal(new Set(state.events.map((event) => event.sourceFingerprint)).size, 72);
});

test("重新匯入保留已處理與自訂提醒", async () => {
  const id = dataset.events[3].id;
  markSchoolCalendarEventHandled(id, true);
  updateSchoolCalendarEventState(id, { reminderPreset: [30] });
  await initializeSchoolCalendar({ data: structuredClone(dataset) });
  assert.equal(getSchoolCalendarEvent(id).userStatus, "handled");
  assert.deepEqual(getSchoolCalendarEvent(id).reminderPreset, [30]);
});

test("官方日期變更會記錄舊日期與新日期", () => {
  const changed = structuredClone(dataset);
  const event = changed.events[0];
  event.startDate = "2026-08-02";
  event.endDate = "2026-08-02";
  event.sourceFingerprint = schoolEventFingerprint(event);
  const result = mergeSchoolCalendarData(dataset, changed, getSchoolCalendarState());
  assert.equal(result.sourceChanges.length, 1);
  assert.equal(result.sourceChanges[0].oldStartDate, "2026-08-01");
  assert.equal(result.sourceChanges[0].newStartDate, "2026-08-02");
  assert.deepEqual(result.sourceChanges[0].changedFields, ["date"]);
});

test("官方事件移除時保留來源移除紀錄", () => {
  const changed = structuredClone(dataset);
  const removed = changed.events.pop();
  const result = mergeSchoolCalendarData(dataset, changed, getSchoolCalendarState());
  assert.equal(result.removedEvents.some((event) => event.id === removed.id), true);
  assert.equal(result.removedEvents.find((event) => event.id === removed.id).sourceRemoved, true);
});

test("首頁校務提醒最多顯示三筆並先排重要事件", () => {
  const events = selectHomeSchoolReminders(3, new Date(2026, 7, 20, 12));
  assert.equal(events.length, 3);
  const rank = { critical: 0, high: 1, normal: 2, low: 3 };
  assert.equal(rank[events[0].importance] <= rank[events[1].importance], true);
});

test("已處理事件不出現在首頁校務提醒", () => {
  const first = selectHomeSchoolReminders(1, new Date(2026, 7, 20, 12))[0];
  markSchoolCalendarEventHandled(first.id, true);
  assert.equal(
    selectHomeSchoolReminders(3, new Date(2026, 7, 20, 12)).some((event) => event.id === first.id),
    false,
  );
});

test("到期提醒會依 offset 產生穩定 occurrence key", () => {
  const event = getSchoolCalendarState().events.find((item) =>
    item.startDate === "2026-08-27" && item.reminderPreset.includes(7)
  );
  const due = getDueSchoolCalendarReminders({
    events: [event],
    shownReminders: {},
    reference: new Date(2026, 7, 20, 12),
  });
  assert.equal(due.length, 1);
  assert.equal(due[0].occurrenceKey, reminderOccurrenceKey(event.id, event.startDate, 7));
});

test("相同提醒顯示後不會重複彈出", () => {
  const event = getSchoolCalendarState().events.find((item) =>
    item.startDate === "2026-08-27" && item.reminderPreset.includes(7)
  );
  const key = reminderOccurrenceKey(event.id, event.startDate, 7);
  markReminderOccurrence(event.id, key, "shown");
  const due = getDueSchoolCalendarReminders({
    events: [event],
    shownReminders: getSchoolCalendarState().shownReminders,
    reference: new Date(2026, 7, 20, 12),
  });
  assert.equal(due.length, 0);
});

test("稍後提醒只在指定日期再次出現", () => {
  const event = getSchoolCalendarState().events[0];
  snoozeSchoolCalendarReminder(event.id, "2026-08-02");
  const updated = getSchoolCalendarEvent(event.id);
  assert.equal(getDueSchoolCalendarReminders({
    events: [updated],
    reference: new Date(2026, 7, 1, 12),
  }).length, 0);
  assert.equal(getDueSchoolCalendarReminders({
    events: [updated],
    reference: new Date(2026, 7, 2, 12),
  }).length, 1);
  acknowledgeSchoolCalendarReminder(event.id);
  assert.equal(getSchoolCalendarEvent(event.id).reminderState, "acknowledged");
});

test("校務 localStorage 不保存事件說明與官方全文", () => {
  const serialized = storage.dump()["flowday.school-calendar.v1"];
  assert.equal(serialized.includes(dataset.events[0].description), false);
  assert.equal(serialized.includes(dataset.events[0].sourceText), false);
});
