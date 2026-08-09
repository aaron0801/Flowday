import test from "node:test";
import assert from "node:assert/strict";

import { notificationTargetRoute } from "../js/notifications/service.js";
import {
  deliverDueSummaryNotifications,
  dueSummaryNotifications,
  summaryNotificationFingerprint,
} from "../js/notifications/summary-service.js";

function item(id, extra = {}) {
  return {
    id,
    title: extra.title ?? id,
    startDate: extra.startDate ?? "2026-08-03",
    startTime: extra.startTime ?? "09:00",
    category: extra.category ?? "personal-event",
    dateRole: extra.dateRole ?? "event",
    completed: extra.completed ?? false,
    completedAt: extra.completedAt ?? null,
    priority: extra.priority ?? "normal",
  };
}

function preferences(extra = {}) {
  return {
    morningEnabled: true,
    morningTime: "08:00",
    eveningEnabled: true,
    eveningTime: "20:00",
    weeklyEnabled: true,
    weeklyWeekday: 1,
    weeklyTime: "08:00",
    ...extra,
  };
}

test("早晨摘要只在設定時間後依 agenda 真實資料建立", () => {
  const items = [
    item("class", { category: "course-session" }),
    item("deadline", { category: "assignment", dateRole: "due", startTime: "23:59" }),
  ];
  const before = dueSummaryNotifications({
    items,
    preferences: preferences({ weeklyEnabled: false }),
    reference: new Date(2026, 7, 3, 7, 59),
  });
  const after = dueSummaryNotifications({
    items,
    preferences: preferences({ weeklyEnabled: false }),
    reference: new Date(2026, 7, 3, 8, 1),
  });

  assert.deepEqual(before, []);
  assert.equal(after.length, 1);
  assert.equal(after[0].kind, "morning");
  assert.equal(after[0].summary.counts.today, 2);
  assert.match(after[0].body, /1 堂課/);
  assert.match(after[0].body, /1 項今天到期/);
  assert.equal(after[0].fingerprint, "flowday-summary:v1:morning:2026-08-03");
});

test("空摘要與已停用摘要不建立虛構通知", () => {
  const empty = dueSummaryNotifications({
    items: [],
    preferences: preferences({ weeklyEnabled: false }),
    reference: new Date(2026, 7, 3, 8, 30),
  });
  const disabled = dueSummaryNotifications({
    items: [item("one")],
    preferences: preferences({ morningEnabled: false, weeklyEnabled: false }),
    reference: new Date(2026, 7, 3, 8, 30),
  });

  assert.deepEqual(empty, []);
  assert.deepEqual(disabled, []);
});

test("穩定 fingerprint 讓同一天重複前景檢查只寫入一次", async () => {
  const rows = [];
  const input = {
    items: [item("one")],
    preferences: preferences({ weeklyEnabled: false }),
    reference: new Date(2026, 7, 3, 8, 5),
    listNotifications: () => rows,
    createNotification: async (value) => {
      const row = { id: `notification-${rows.length + 1}`, ...value };
      rows.push(row);
      return row;
    },
  };

  const first = await deliverDueSummaryNotifications(input);
  const second = await deliverDueSummaryNotifications(input);

  assert.equal(first.created.length, 1);
  assert.equal(second.created.length, 0);
  assert.equal(second.duplicateCount, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fingerprint, summaryNotificationFingerprint("morning", "2026-08-03"));
});

test("勿擾時段會把晚間摘要延後至隔日允許時間且不丟棄", () => {
  const settings = preferences({
    morningEnabled: false,
    eveningTime: "22:30",
    weeklyEnabled: false,
  });
  const quietHours = { enabled: true, start: "22:00", end: "08:00" };
  const items = [item("unfinished", { startDate: "2026-08-03" })];
  const duringQuiet = dueSummaryNotifications({
    items,
    preferences: settings,
    quietHours,
    reference: new Date(2026, 7, 3, 23, 0),
  });
  const afterQuiet = dueSummaryNotifications({
    items,
    preferences: settings,
    quietHours,
    reference: new Date(2026, 7, 4, 8, 5),
  });

  assert.deepEqual(duringQuiet, []);
  assert.equal(afterQuiet.length, 1);
  assert.equal(afterQuiet[0].kind, "evening");
  assert.equal(afterQuiet[0].delayedByQuietHours, true);
  assert.equal(afterQuiet[0].fingerprint, "flowday-summary:v1:evening:2026-08-03");
  assert.equal(new Date(afterQuiet[0].scheduledFor).getHours(), 8);
});

test("每週摘要以週起始日作穩定週期，避免同週改時間重複建立", () => {
  const source = [item("exam", { category: "exam", startDate: "2026-08-05" })];
  const first = dueSummaryNotifications({
    items: source,
    preferences: preferences({
      morningEnabled: false,
      eveningEnabled: false,
      weeklyTime: "08:00",
    }),
    reference: new Date(2026, 7, 3, 9, 0),
  });
  const later = dueSummaryNotifications({
    items: source,
    preferences: preferences({
      morningEnabled: false,
      eveningEnabled: false,
      weeklyTime: "09:30",
    }),
    reference: new Date(2026, 7, 3, 10, 0),
  });

  assert.equal(first[0].fingerprint, "flowday-summary:v1:weekly:2026-08-03");
  assert.equal(later[0].fingerprint, first[0].fingerprint);
  assert.match(first[0].body, /1 場考試/);
});

test("摘要通知開啟後明確回到通知中心", () => {
  assert.equal(notificationTargetRoute({ notification_type: "summary-morning" }), "/notifications");
  assert.equal(notificationTargetRoute({ notification_type: "summary-evening" }), "/notifications");
});
