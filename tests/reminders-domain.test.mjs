import test from "node:test";
import assert from "node:assert/strict";

import {
  buildReminderOccurrences,
  groupDueReminders,
  isInQuietHours,
  isValidReminderDate,
  localDateTime,
  localDateTimeParts,
  nextAllowedReminderTime,
  normalizeReminderRule,
  reminderCapability,
  reminderFingerprint,
  reminderState,
} from "../js/reminders/domain.js";

const ENTITY_ID = "22222222-2222-4222-8222-222222222222";

function request(extra = {}) {
  return {
    kind: "deadline",
    entityType: "things",
    entityId: ENTITY_ID,
    title: "期末模型",
    body: "記得準時繳交",
    targetDate: "2026-08-10",
    targetTime: "23:59",
    offsetsMinutes: [1_440, 0],
    quietHours: { enabled: false },
    ...extra,
  };
}

test("本地日期驗證不接受不存在的日期，且不經 UTC 猜測", () => {
  assert.equal(isValidReminderDate("2026-02-28"), true);
  assert.equal(isValidReminderDate("2026-02-30"), false);
  const value = localDateTime("2026-08-10", "23:59");
  assert.deepEqual(localDateTimeParts(value), { date: "2026-08-10", time: "23:59" });
});

test("四種提醒規則都有明確預設與安靜時段", () => {
  const rules = ["before-class", "deadline", "packing", "school"]
    .map((kind) => normalizeReminderRule({ kind }));
  assert.deepEqual(rules.map((rule) => rule.offsetsMinutes.length), [1, 4, 2, 4]);
  assert.ok(rules.every((rule) => rule.quietHours.enabled));
  assert.ok(rules.every((rule) => rule.quietHours.start === "22:00"));
});

test("同日與跨午夜安靜時段會延後到結束時間", () => {
  const daytime = { enabled: true, start: "12:00", end: "13:30" };
  const overnight = { enabled: true, start: "22:00", end: "08:00" };
  assert.equal(isInQuietHours(localDateTime("2026-08-10", "12:30"), daytime), true);
  assert.deepEqual(
    localDateTimeParts(nextAllowedReminderTime(localDateTime("2026-08-10", "12:30"), daytime)),
    { date: "2026-08-10", time: "13:30" },
  );
  assert.deepEqual(
    localDateTimeParts(nextAllowedReminderTime(localDateTime("2026-08-10", "23:30"), overnight)),
    { date: "2026-08-11", time: "08:00" },
  );
  assert.deepEqual(
    localDateTimeParts(nextAllowedReminderTime(localDateTime("2026-08-11", "06:00"), overnight)),
    { date: "2026-08-11", time: "08:00" },
  );
});

test("多段截止提醒以本地時間正確跨日計算", () => {
  const occurrences = buildReminderOccurrences(request());
  assert.equal(occurrences.length, 2);
  assert.deepEqual(occurrences.map((item) => item.intendedLocal), [
    "2026-08-09T23:59",
    "2026-08-10T23:59",
  ]);
  assert.ok(occurrences.every((item) => item.kind === "deadline"));
});

test("課前、攜帶與校務提醒保留各自語意", () => {
  const samples = [
    ["before-class", "2026-08-10", "09:30", 30],
    ["packing", "2026-08-09", "10:00", 1_440],
    ["school", "2026-08-03", "10:00", 10_080],
  ].map(([kind, date, time, offset]) => buildReminderOccurrences(request({
    kind,
    targetDate: "2026-08-10",
    targetTime: "10:00",
    offsetsMinutes: [offset],
  }))[0]);
  assert.deepEqual(samples.map((item) => [item.kind, item.intendedLocal]), [
    ["before-class", "2026-08-10T09:30"],
    ["packing", "2026-08-09T10:00"],
    ["school", "2026-08-03T10:00"],
  ]);
});

test("自訂提醒可與預設多段提醒共存，相同時間只保留一次", () => {
  const occurrences = buildReminderOccurrences(request({
    offsetsMinutes: [1_440],
    customTimes: [
      { date: "2026-08-09", time: "23:59" },
      { date: "2026-08-08", time: "18:00" },
    ],
  }));
  assert.equal(occurrences.length, 2);
  assert.deepEqual(occurrences.map((item) => item.intendedLocal), [
    "2026-08-08T18:00",
    "2026-08-09T23:59",
  ]);
});

test("安靜時段只調整投遞時間，不改 fingerprint 所代表的原排程", () => {
  const original = buildReminderOccurrences(request({
    offsetsMinutes: [0],
    quietHours: { enabled: true, start: "22:00", end: "08:00" },
  }))[0];
  assert.equal(original.intendedLocal, "2026-08-10T23:59");
  assert.equal(original.scheduledLocal, "2026-08-11T08:00");
  assert.equal(original.delayedByQuietHours, true);
  assert.equal(original.fingerprint, reminderFingerprint({
    kind: "deadline",
    entityType: "things",
    entityId: ENTITY_ID,
    intendedLocal: "2026-08-10T23:59",
  }));
});

test("完成或關閉的來源不再建立後續提醒", () => {
  assert.deepEqual(buildReminderOccurrences(request({ completed: true })), []);
  assert.deepEqual(buildReminderOccurrences(request({ enabled: false })), []);
});

test("提醒來源必須是可同步 UUID，避免 Outbox 產生遠端無法寫入的資料", () => {
  assert.throws(() => buildReminderOccurrences(request({ entityId: "school-event-text-id" })), /stable UUID/);
});

test("提醒狀態依 dismissed、snoozed、acknowledged、shown 順序推導", () => {
  assert.equal(reminderState({}), "scheduled");
  assert.equal(reminderState({ shown_at: "2026-08-01T01:00:00Z" }), "shown");
  assert.equal(reminderState({ acknowledged_at: "2026-08-01T01:00:00Z" }), "acknowledged");
  assert.equal(reminderState({ snoozed_until: "2026-08-02T01:00:00Z" }), "snoozed");
  assert.equal(reminderState({
    snoozed_until: "2026-08-02T01:00:00Z",
    dismissed_at: "2026-08-01T02:00:00Z",
  }), "dismissed");
});

test("同一分鐘到期提醒合併呈現，但仍保留每筆狀態來源", () => {
  const rows = [
    {
      id: "one",
      fingerprint: "one",
      title: "帶模型",
      body: "",
      scheduled_for: "2026-08-01T02:00:00.000Z",
    },
    {
      id: "two",
      fingerprint: "two",
      title: "英文小考",
      body: "複習單字",
      scheduled_for: "2026-08-01T02:00:30.000Z",
    },
    {
      id: "future",
      fingerprint: "future",
      title: "未到期",
      scheduled_for: "2026-08-01T03:00:00.000Z",
    },
    {
      id: "dismissed",
      fingerprint: "dismissed",
      title: "已關閉",
      scheduled_for: "2026-08-01T01:00:00.000Z",
      dismissed_at: "2026-08-01T01:01:00.000Z",
    },
  ];
  const groups = groupDueReminders(rows, {
    reference: new Date("2026-08-01T02:30:00.000Z"),
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);
  assert.match(groups[0].title, /另有 1 項提醒/);
  assert.deepEqual(groups[0].items.map((item) => item.id), ["one", "two"]);
});

test("延期後日期不同會產生不同 stable fingerprint", () => {
  const before = buildReminderOccurrences(request({ offsetsMinutes: [0] }))[0];
  const after = buildReminderOccurrences(request({
    targetDate: "2026-08-12",
    offsetsMinutes: [0],
  }))[0];
  assert.notEqual(before.fingerprint, after.fingerprint);
  assert.equal(
    buildReminderOccurrences(request({ offsetsMinutes: [0] }))[0].fingerprint,
    before.fingerprint,
  );
});

test("能力資訊誠實標示未啟用背景 Web Push", () => {
  const capability = reminderCapability();
  assert.equal(capability.inApp, true);
  assert.equal(capability.backgroundWebPush, false);
  assert.match(capability.explanation, /不保證送達/);
});
