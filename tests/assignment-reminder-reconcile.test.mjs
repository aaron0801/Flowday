import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

import {
  executeAssignmentAction,
  planAssignmentAction,
} from "../js/assignments/action-service.js";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { buildReminderOccurrences } from "../js/reminders/domain.js";

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;

const ACCOUNT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ASSIGNMENT = "11111111-1111-4111-8111-111111111111";
const REMINDER = "22222222-2222-4222-8222-222222222222";
const RULE = "33333333-3333-4333-8333-333333333333";
const NOW = "2026-08-01T00:00:00.000Z";

function assignment(overrides = {}) {
  return {
    id: ASSIGNMENT,
    user_id: ACCOUNT,
    title: "家具設計期末模型",
    type: "assignment",
    status: "in-progress",
    start_date: null,
    start_time: null,
    end_date: null,
    end_time: null,
    all_day: false,
    due_date: "2026-08-10",
    due_time: "20:00",
    course_id: null,
    location: null,
    notes: null,
    priority: "high",
    source: "manual",
    source_text: null,
    source_image: null,
    completed_at: null,
    sync_status: "local",
    version: 1,
    pinned: false,
    sort_order: 0,
    legacy_payload: { assignment_actions: {} },
    ...overrides,
  };
}

function thingReminder(overrides = {}) {
  return {
    id: REMINDER,
    user_id: ACCOUNT,
    thing_id: ASSIGNMENT,
    trigger_type: "absolute",
    offset_minutes: null,
    scheduled_for: "2026-08-09T12:00:00.000Z",
    enabled: true,
    acknowledged_at: null,
    snoozed_until: null,
    ...overrides,
  };
}

function deadlineRule() {
  return {
    id: RULE,
    user_id: ACCOUNT,
    rule_type: "deadline",
    enabled: true,
    offsets: [1_440, 0],
    quiet_hours: { enabled: false, start: null, end: null },
  };
}

function occurrenceRows({ dueDate = "2026-08-10", dueTime = "20:00" } = {}) {
  return buildReminderOccurrences({
    kind: "deadline",
    entityType: "things",
    entityId: ASSIGNMENT,
    title: "家具設計期末模型",
    body: "作業截止提醒",
    targetDate: dueDate,
    targetTime: dueTime,
    offsetsMinutes: [1_440, 0],
    quietHours: { enabled: false },
  }).map((row, index) => ({
    id: `4444444${index}-4444-4444-8444-44444444444${index}`,
    user_id: ACCOUNT,
    fingerprint: row.fingerprint,
    notification_type: row.notificationType,
    title: row.title,
    body: row.body,
    scheduled_for: row.scheduledFor,
    shown_at: null,
    read_at: null,
    acknowledged_at: null,
    snoozed_until: null,
    dismissed_at: null,
    entity_type: "things",
    entity_id: ASSIGNMENT,
  }));
}

async function clearOutbox(local) {
  for (const row of await local.listOutbox()) await local.removeOutbox(row.sequence);
}

async function fixture(label) {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `assignment-reminder-${label}-${crypto.randomUUID()}`,
    accountId: ACCOUNT,
    deviceId: "55555555-5555-4555-8555-555555555555",
  });
  const repository = new FlowdayRepository(local, { accountId: ACCOUNT });
  await repository.initialize();
  await repository.mutateBatch([
    { entityType: "things", entity: assignment() },
    { entityType: "thing_reminders", entity: thingReminder() },
    { entityType: "notification_rules", entity: deadlineRule() },
    ...occurrenceRows().map((entity) => ({ entityType: "notification_inbox", entity })),
  ]);
  await clearOutbox(local);
  const originalWriteBatch = local.writeMutationBatch.bind(local);
  const batches = [];
  local.writeMutationBatch = async (mutations) => {
    batches.push(structuredClone(mutations));
    return originalWriteBatch(mutations);
  };
  return { local, repository, batches };
}

test("完成作業以單一真實 IndexedDB transaction 停止 Thing 與 Inbox 後續提醒", async () => {
  const { local, repository, batches } = await fixture("complete");
  const result = await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "complete",
    operationId: "complete-reminders-1",
    now: NOW,
  });

  assert.equal(result.ok, true);
  assert.equal(batches.length, 1);
  assert.deepEqual(
    batches[0].map((row) => row.entityType).sort(),
    ["notification_inbox", "notification_inbox", "thing_reminders", "things"].sort(),
  );
  assert.equal(repository.get("things", ASSIGNMENT).status, "completed");
  assert.equal(repository.get("thing_reminders", REMINDER).enabled, false);
  assert.ok(repository.get("thing_reminders", REMINDER).acknowledged_at);
  assert.ok(repository.list("notification_inbox").every((row) => row.dismissed_at));
  local.close();
});

test("重新開啟只恢復因完成停止的提醒，並在同一 transaction 重建排程", async () => {
  const { local, repository, batches } = await fixture("reopen");
  await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "complete",
    operationId: "complete-before-reopen",
    now: NOW,
  });
  batches.length = 0;
  await clearOutbox(local);

  const result = await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "reopen",
    operationId: "reopen-reminders-1",
    now: "2026-08-01T01:00:00.000Z",
  });

  assert.equal(result.ok, true);
  assert.equal(batches.length, 1);
  assert.equal(repository.get("things", ASSIGNMENT).status, "not-started");
  assert.equal(repository.get("thing_reminders", REMINDER).enabled, true);
  assert.equal(repository.get("thing_reminders", REMINDER).acknowledged_at, null);
  const inbox = repository.list("notification_inbox");
  assert.equal(inbox.length, 2);
  assert.ok(inbox.every((row) => !row.dismissed_at && !row.acknowledged_at));
  assert.equal(
    repository.get("things", ASSIGNMENT).legacy_payload.assignment_actions.reminder_resume_state,
    null,
  );
  local.close();
});

test("延期原子撤銷舊排程、重建新排程，使用相同 operation id 重試不重複", async () => {
  const { local, repository, batches } = await fixture("postpone");
  const input = {
    assignmentIds: [ASSIGNMENT],
    action: "postpone",
    operationId: "postpone-reminders-1",
    dueDate: "2026-08-13",
    dueTime: "18:00",
    now: NOW,
  };
  const first = await executeAssignmentAction(repository, input);
  const second = await executeAssignmentAction(repository, input);

  assert.equal(first.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(batches.length, 1);
  assert.equal(repository.get("things", ASSIGNMENT).due_date, "2026-08-13");
  assert.equal(
    repository.get("thing_reminders", REMINDER).scheduled_for,
    "2026-08-12T10:00:00.000Z",
  );
  const inbox = repository.list("notification_inbox");
  const active = inbox.filter((row) => !row.dismissed_at);
  const dismissed = inbox.filter((row) => row.dismissed_at);
  assert.equal(active.length, 2);
  assert.equal(dismissed.length, 2);
  assert.equal(new Set(active.map((row) => row.fingerprint)).size, 2);
  assert.ok(active.every((row) => row.entity_type === "things"));
  local.close();
});

test("提醒批次寫入失敗會由真實 IndexedDB transaction 回滾所有作業與提醒變更", async () => {
  const { local, repository } = await fixture("rollback");
  const input = {
    assignmentIds: [ASSIGNMENT],
    action: "postpone",
    operationId: "postpone-reminders-rollback",
    dueDate: "2026-08-14",
    dueTime: "18:00",
    now: NOW,
  };
  const plan = planAssignmentAction(repository, input);
  const collidingMutationId = plan.operations[0].value.client_mutation_id;
  await local.writeMutation({
    entityType: "courses",
    entity: {
      id: "66666666-6666-4666-8666-666666666666",
      user_id: ACCOUNT,
      name: "製造 Outbox 唯一鍵衝突",
    },
    clientMutationId: collidingMutationId,
  });

  await assert.rejects(() => executeAssignmentAction(repository, input));
  assert.equal(repository.get("things", ASSIGNMENT).due_date, "2026-08-10");
  assert.equal(
    repository.get("thing_reminders", REMINDER).scheduled_for,
    "2026-08-09T12:00:00.000Z",
  );
  assert.ok(repository.list("notification_inbox").every((row) => !row.dismissed_at));
  const storedThing = await local.getEntity("things", ASSIGNMENT);
  const storedReminder = await local.getEntity("thing_reminders", REMINDER);
  assert.equal(storedThing.due_date, "2026-08-10");
  assert.equal(storedReminder.scheduled_for, "2026-08-09T12:00:00.000Z");
  local.close();
});
