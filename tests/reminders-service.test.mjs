import test from "node:test";
import assert from "node:assert/strict";

import { createReminderService } from "../js/reminders/service.js";
import { reminderState } from "../js/reminders/domain.js";

const USER = "11111111-1111-4111-8111-111111111111";
const THING = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-08-01T00:00:00.000Z");

function fakeRepository(seed = {}) {
  const maps = new Map(Object.entries(seed).map(([type, rows]) => [
    type,
    new Map(rows.map((row) => [row.id, structuredClone(row)])),
  ]));
  const ensure = (type) => {
    if (!maps.has(type)) maps.set(type, new Map());
    return maps.get(type);
  };
  return {
    accountId: USER,
    batches: [],
    get(type, id, { includeDeleted = false } = {}) {
      const row = ensure(type).get(id);
      if (!row || (!includeDeleted && row.deleted_at)) return null;
      return structuredClone(row);
    },
    list(type, { includeDeleted = false } = {}) {
      return [...ensure(type).values()]
        .filter((row) => includeDeleted || !row.deleted_at)
        .map((row) => structuredClone(row));
    },
    async mutateBatch(mutations) {
      this.batches.push(structuredClone(mutations));
      return mutations.map((item) => {
        const previous = ensure(item.entityType).get(item.entity.id);
        const row = {
          ...structuredClone(item.entity),
          user_id: USER,
          revision: Number(previous?.revision ?? 0) + 1,
          deleted_at: item.operation === "delete" ? NOW.toISOString() : null,
        };
        ensure(item.entityType).set(row.id, row);
        return structuredClone(row);
      });
    },
  };
}

function idGenerator() {
  let value = 0;
  return () => `${String(++value).padStart(8, "0")}-0000-4000-8000-000000000000`;
}

function service(repository = fakeRepository()) {
  return createReminderService(repository, {
    now: () => new Date(NOW),
    generateId: idGenerator(),
  });
}

function reminderInput(extra = {}) {
  return {
    kind: "deadline",
    entityType: "things",
    entityId: THING,
    title: "期末模型",
    targetDate: "2026-08-10",
    targetTime: "20:00",
    quietHours: { enabled: false },
    offsetsMinutes: [1_440, 0],
    ...extra,
  };
}

test("規則只透過 notification_rules 的 repository transaction 保存", async () => {
  const repository = fakeRepository();
  const reminders = service(repository);
  const result = await reminders.saveRule({
    kind: "packing",
    enabled: true,
    offsetsMinutes: [1_440, 60, 60],
    quietHours: { enabled: true, start: "23:00", end: "07:30" },
  });
  assert.equal(result.ok, true);
  assert.equal(repository.batches.length, 1);
  assert.deepEqual(repository.batches[0].map((item) => item.entityType), ["notification_rules"]);
  assert.deepEqual(reminders.ruleFor("packing").offsetsMinutes, [1_440, 60]);
});

test("相同規則重複儲存不建立額外 transaction", async () => {
  const repository = fakeRepository();
  const reminders = service(repository);
  const input = {
    kind: "before-class",
    offsetsMinutes: [30],
    quietHours: { enabled: true, start: "22:00", end: "08:00" },
  };
  await reminders.saveRule(input);
  const result = await reminders.saveRule(input);
  assert.equal(result.duplicate, true);
  assert.equal(repository.batches.length, 1);
});

test("多段提醒以 notification_inbox 單一批次保存", async () => {
  const repository = fakeRepository();
  const reminders = service(repository);
  const result = await reminders.schedule(reminderInput());
  assert.equal(result.entities.length, 2);
  assert.equal(repository.batches.length, 1);
  assert.ok(repository.batches[0].every((item) => item.entityType === "notification_inbox"));
  assert.deepEqual(
    reminders.listInbox().map((row) => reminderState(row)),
    ["scheduled", "scheduled"],
  );
});

test("同一排程重複執行由 fingerprint 去重，不產生第二批 mutation", async () => {
  const repository = fakeRepository();
  const reminders = service(repository);
  await reminders.schedule(reminderInput());
  const result = await reminders.schedule(reminderInput());
  assert.equal(result.duplicate, true);
  assert.equal(repository.batches.length, 1);
  assert.equal(reminders.listInbox().length, 2);
});

test("延期在單一 transaction 關閉舊排程並建立新排程", async () => {
  const repository = fakeRepository();
  const reminders = service(repository);
  await reminders.schedule(reminderInput());
  const before = reminders.listInbox();
  await reminders.postpone(reminderInput({ targetDate: "2026-08-12" }));
  const batch = repository.batches[1];
  assert.equal(batch.length, 4);
  assert.equal(batch.filter((item) => item.entity.dismissed_at).length, 2);
  assert.equal(batch.filter((item) => !item.entity.dismissed_at).length, 2);
  const live = reminders.listInbox().filter((row) => !row.dismissed_at);
  assert.equal(live.length, 2);
  assert.ok(live.every((row) => !before.some((old) => old.fingerprint === row.fingerprint)));
});

test("來源完成只取消尚未送達的後續提醒", async () => {
  const past = {
    id: "00000001-0000-4000-8000-000000000000",
    user_id: USER,
    fingerprint: "past",
    notification_type: "deadline-reminder",
    title: "已顯示",
    scheduled_for: "2026-07-31T23:00:00.000Z",
    shown_at: "2026-07-31T23:00:00.000Z",
    entity_type: "things",
    entity_id: THING,
    revision: 1,
  };
  const future = {
    ...past,
    id: "00000002-0000-4000-8000-000000000000",
    fingerprint: "future",
    title: "尚未送達",
    scheduled_for: "2026-08-02T00:00:00.000Z",
    shown_at: null,
  };
  const repository = fakeRepository({ notification_inbox: [past, future] });
  const reminders = service(repository);
  const result = await reminders.completeEntity("things", THING);
  assert.equal(result.cancelledCount, 1);
  assert.equal(reminders.listInbox().find((row) => row.id === past.id).dismissed_at, undefined);
  assert.equal(reminderState(reminders.listInbox().find((row) => row.id === future.id)), "dismissed");
});

test("已關閉的相同 fingerprint 不會被背景排程悄悄復活", async () => {
  const repository = fakeRepository();
  const reminders = service(repository);
  await reminders.schedule(reminderInput({ offsetsMinutes: [0] }));
  const row = reminders.listInbox()[0];
  await reminders.dismiss(row.id);
  const batchCount = repository.batches.length;
  const result = await reminders.schedule(reminderInput({ offsetsMinutes: [0] }));
  assert.equal(result.duplicate, true);
  assert.equal(repository.batches.length, batchCount);
  assert.equal(reminderState(reminders.listInbox()[0]), "dismissed");
});

test("dueGroups 合併同時提醒，markShown 再原子更新每一筆", async () => {
  const rows = ["一", "二"].map((title, index) => ({
    id: `0000000${index + 1}-0000-4000-8000-000000000000`,
    user_id: USER,
    fingerprint: `due-${index}`,
    notification_type: "packing-reminder",
    title,
    scheduled_for: "2026-08-01T00:00:00.000Z",
    entity_type: "things",
    entity_id: THING,
    revision: 1,
  }));
  const repository = fakeRepository({ notification_inbox: rows });
  const reminders = service(repository);
  const groups = reminders.dueGroups();
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);
  const result = await reminders.markShown(groups[0]);
  assert.equal(result.shownCount, 2);
  assert.ok(reminders.listInbox().every((row) => reminderState(row) === "shown"));
});

test("稍後提醒、再次顯示與確認具有明確狀態轉換", async () => {
  const repository = fakeRepository();
  const reminders = service(repository);
  await reminders.schedule(reminderInput({
    targetDate: "2026-08-01",
    targetTime: "08:00",
    offsetsMinutes: [0],
  }));
  const row = reminders.listInbox()[0];
  const snoozed = await reminders.snooze(row.id, "2026-08-01T02:00:00.000Z");
  assert.equal(snoozed.state, "snoozed");
  assert.equal(reminders.dueGroups({ reference: new Date("2026-08-01T01:00:00.000Z") }).length, 0);
  const due = reminders.dueGroups({ reference: new Date("2026-08-01T02:00:00.000Z") });
  assert.equal(due.length, 1);
  await reminders.markShown(due[0], { reference: new Date("2026-08-01T02:00:00.000Z") });
  assert.equal(reminderState(reminders.listInbox()[0]), "shown");
  await reminders.acknowledge(row.id, { reference: new Date("2026-08-01T02:01:00.000Z") });
  assert.equal(reminderState(reminders.listInbox()[0]), "acknowledged");
});

test("提醒服務不宣稱背景 Web Push 已完成", () => {
  const reminders = service();
  assert.equal(reminders.capability().backgroundWebPush, false);
});
