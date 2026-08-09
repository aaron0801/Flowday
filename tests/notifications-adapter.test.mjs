import test from "node:test";
import assert from "node:assert/strict";

import {
  createNotificationAdapter,
  notificationTargetRoute,
} from "../js/notifications/service.js";
import {
  groupDueReminders,
  localDateTimeParts,
  reminderState,
} from "../js/reminders/domain.js";

const USER = "11111111-1111-4111-8111-111111111111";
const THING = "22222222-2222-4222-8222-222222222222";
const RULE = "33333333-3333-4333-8333-333333333333";

function fakeRepository(seed = {}) {
  const maps = new Map(Object.entries(seed).map(([type, rows]) => [
    type,
    new Map(rows.map((row) => [row.id, structuredClone(row)])),
  ]));
  const ensure = (type) => {
    if (!maps.has(type)) maps.set(type, new Map());
    return maps.get(type);
  };
  const persist = (item) => {
    const previous = ensure(item.entityType).get(item.entity.id);
    const row = {
      ...structuredClone(item.entity),
      user_id: USER,
      revision: Number(previous?.revision ?? 0) + 1,
      created_at: previous?.created_at ?? "2026-08-01T00:00:00.000Z",
      updated_at: "2026-08-01T00:00:00.000Z",
      deleted_at: item.operation === "delete" ? "2026-08-01T00:00:00.000Z" : null,
    };
    ensure(item.entityType).set(row.id, row);
    return structuredClone(row);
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
    async mutate(type, entity, options = {}) {
      const mutation = {
        entityType: type,
        entity,
        operation: options.operation ?? "upsert",
        baseRevision: options.baseRevision ?? 0,
      };
      this.batches.push([structuredClone(mutation)]);
      return persist(mutation);
    },
    async mutateBatch(mutations) {
      this.batches.push(structuredClone(mutations));
      return mutations.map(persist);
    },
  };
}

function idGenerator() {
  let value = 0;
  return () => `${String(++value).padStart(8, "0")}-0000-4000-8000-000000000000`;
}

function deadlineRule(quietHours = { enabled: false, start: null, end: null }) {
  return {
    id: RULE,
    user_id: USER,
    rule_type: "deadline",
    enabled: true,
    offsets: [0],
    quiet_hours: quietHours,
    revision: 1,
  };
}

function assignment(reference, extra = {}) {
  const parts = localDateTimeParts(reference);
  return {
    id: THING,
    title: "期末模型",
    status: "進行中",
    dueAt: `${parts.date}T${parts.time}`,
    ...extra,
  };
}

function adapter(repository, assignmentsRef, reference) {
  return createNotificationAdapter(repository, {
    assignmentSource: () => assignmentsRef.value,
    now: () => new Date(reference),
    generateId: idGenerator(),
  });
}

test("assignment adapter 重複檢查依 fingerprint 去重", async () => {
  const reference = new Date(2026, 7, 1, 10, 0, 0, 0);
  const repository = fakeRepository({ notification_rules: [deadlineRule()] });
  const assignments = { value: [assignment(reference)] };
  const notifications = adapter(repository, assignments, reference);

  const first = await notifications.checkAssignmentNotifications(reference);
  const batchCount = repository.batches.length;
  const second = await notifications.checkAssignmentNotifications(reference);

  assert.equal(first.length, 1);
  assert.equal(second.length, 0);
  assert.equal(repository.list("notification_inbox").length, 1);
  assert.equal(repository.batches.length, batchCount);
  assert.equal(reminderState(repository.list("notification_inbox")[0]), "shown");
});

test("安靜時段延後實際顯示時間且 adapter 不回傳到期群組", async () => {
  const reference = new Date(2026, 7, 1, 23, 0, 0, 0);
  const repository = fakeRepository({
    notification_rules: [deadlineRule({ enabled: true, start: "22:00", end: "08:00" })],
  });
  const assignments = { value: [assignment(reference)] };
  const notifications = adapter(repository, assignments, reference);

  const groups = await notifications.checkAssignmentNotifications(reference);
  const row = repository.list("notification_inbox")[0];
  const delivered = localDateTimeParts(row.scheduled_for);

  assert.deepEqual(groups, []);
  assert.equal(delivered.time, "08:00");
  assert.notEqual(delivered.date, localDateTimeParts(reference).date);
  assert.equal(row.shown_at, null);
});

test("完成作業同時取消 canonical things 與 legacy assignments 未送達提醒", async () => {
  const reference = new Date(2026, 7, 1, 10, 0, 0, 0);
  const rows = ["things", "assignments"].map((entityType, index) => ({
    id: `0000000${index + 1}-0000-4000-8000-000000000000`,
    user_id: USER,
    fingerprint: `future-${entityType}`,
    notification_type: "deadline-reminder",
    title: "期末模型",
    scheduled_for: new Date(2026, 7, 2, 10, 0, 0, 0).toISOString(),
    shown_at: null,
    read_at: null,
    acknowledged_at: null,
    snoozed_until: null,
    dismissed_at: null,
    entity_type: entityType,
    entity_id: THING,
    revision: 1,
  }));
  const repository = fakeRepository({
    notification_rules: [deadlineRule()],
    notification_inbox: rows,
  });
  const assignments = {
    value: [assignment(reference, { status: "已完成" })],
  };
  const notifications = adapter(repository, assignments, reference);

  await notifications.checkAssignmentNotifications(reference);

  assert.ok(repository.list("notification_inbox").every((row) => row.dismissed_at));
  assert.ok(repository.list("notification_inbox").every((row) => row.read_at));
});

test("稍後提醒後開啟通知只標已讀，不會中斷 snoozed 重新提醒", async () => {
  const reference = new Date(2026, 7, 1, 10, 0, 0, 0);
  const id = "00000001-0000-4000-8000-000000000000";
  const repository = fakeRepository({
    notification_inbox: [{
      id,
      user_id: USER,
      fingerprint: "snooze-source",
      notification_type: "deadline-reminder",
      title: "期末模型",
      scheduled_for: reference.toISOString(),
      shown_at: reference.toISOString(),
      read_at: null,
      acknowledged_at: null,
      snoozed_until: null,
      dismissed_at: null,
      entity_type: "things",
      entity_id: THING,
      revision: 1,
    }],
  });
  const notifications = adapter(repository, { value: [] }, reference);
  const snoozedUntil = new Date(2026, 7, 2, 10, 0, 0, 0).toISOString();

  assert.equal(await notifications.snoozeNotification(id, snoozedUntil), true);
  assert.equal(await notifications.markNotificationRead(id), true);
  const row = repository.get("notification_inbox", id);

  assert.equal(row.snoozed_until, snoozedUntil);
  assert.equal(row.dismissed_at, null);
  assert.ok(row.read_at);
  assert.equal(row.acknowledged_at, null);
  assert.equal(reminderState(row), "snoozed");
  // read_at 不會阻擋稍後提醒；只有 acknowledged_at 才代表真正完成確認。
  assert.equal(groupDueReminders([row], { reference: new Date(snoozedUntil) }).length, 1);
});

test("開啟一般已顯示通知會同時寫入 read 與 acknowledged", async () => {
  const reference = new Date(2026, 7, 1, 10, 0, 0, 0);
  const id = "00000001-0000-4000-8000-000000000000";
  const repository = fakeRepository({
    notification_inbox: [{
      id,
      user_id: USER,
      fingerprint: "shown-source",
      notification_type: "deadline-reminder",
      title: "期末模型",
      scheduled_for: reference.toISOString(),
      shown_at: reference.toISOString(),
      read_at: null,
      acknowledged_at: null,
      snoozed_until: null,
      dismissed_at: null,
      entity_type: "things",
      entity_id: THING,
      revision: 1,
    }],
  });
  const notifications = adapter(repository, { value: [] }, reference);

  await notifications.markNotificationRead(id);
  const row = repository.get("notification_inbox", id);
  assert.ok(row.read_at);
  assert.ok(row.acknowledged_at);
  assert.equal(reminderState(row), "acknowledged");
});

test("閱讀已關閉通知不會復活通知，標示未讀亦不改寫 dismissed", async () => {
  const reference = new Date(2026, 7, 1, 10, 0, 0, 0);
  const id = "00000001-0000-4000-8000-000000000000";
  const dismissedAt = new Date(2026, 7, 1, 9, 0, 0, 0).toISOString();
  const repository = fakeRepository({
    notification_inbox: [{
      id,
      user_id: USER,
      fingerprint: "dismissed-source",
      notification_type: "deadline-reminder",
      title: "期末模型",
      scheduled_for: reference.toISOString(),
      shown_at: reference.toISOString(),
      read_at: null,
      acknowledged_at: null,
      snoozed_until: null,
      dismissed_at: dismissedAt,
      entity_type: "things",
      entity_id: THING,
      revision: 1,
    }],
  });
  const notifications = adapter(repository, { value: [] }, reference);

  await notifications.markNotificationRead(id);
  assert.equal(repository.get("notification_inbox", id).dismissed_at, dismissedAt);
  await notifications.markNotificationRead(id, false);
  const row = repository.get("notification_inbox", id);
  assert.equal(row.dismissed_at, dismissedAt);
  assert.equal(row.read_at, null);
  assert.equal(row.acknowledged_at, null);
  assert.equal(reminderState(row), "dismissed");
});

test("canonical things 與 legacy assignments 通知都導向同一作業詳情", () => {
  assert.equal(
    notificationTargetRoute({ entity_type: "things", entity_id: THING }),
    `/assignments/${THING}`,
  );
  assert.equal(
    notificationTargetRoute({ entity_type: "assignments", entity_id: THING }),
    `/assignments/${THING}`,
  );
  assert.equal(notificationTargetRoute({ entity_type: "courses", entity_id: THING }), null);
  assert.equal(notificationTargetRoute({ entity_type: "things", entity_id: "" }), null);
});
