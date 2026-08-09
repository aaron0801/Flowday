import test from "node:test";
import assert from "node:assert/strict";

import {
  AssignmentActionError,
  buildAssignmentHistoryPayload,
  buildAssignmentShareText,
  buildBatchAssignmentActionPlan,
} from "../js/assignments/action-domain.js";
import {
  assignmentActionRecord,
  executeAssignmentAction,
  planAssignmentAction,
} from "../js/assignments/action-service.js";

const ACCOUNT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ACCOUNT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ASSIGNMENT = "11111111-1111-4111-8111-111111111111";
const ASSIGNMENT_TWO = "22222222-2222-4222-8222-222222222222";
const DETAIL = "33333333-3333-4333-8333-333333333333";
const TASK = "44444444-4444-4444-8444-444444444444";
const DELIVERY = "55555555-5555-4555-8555-555555555555";
const LINK = "66666666-6666-4666-8666-666666666666";
const REMINDER = "77777777-7777-4777-8777-777777777777";

function baseEntity(id, userId = ACCOUNT) {
  return {
    id,
    user_id: userId,
    created_at: "2026-07-20T01:00:00.000Z",
    updated_at: "2026-07-20T01:00:00.000Z",
    revision: 3,
    deleted_at: null,
    client_mutation_id: "88888888-8888-4888-8888-888888888888",
    last_modified_device_id: null,
  };
}

function assignmentThing(overrides = {}) {
  return {
    ...baseEntity(ASSIGNMENT),
    title: "家具設計期末模型",
    type: "assignment",
    status: "in-progress",
    start_date: null,
    start_time: null,
    end_date: null,
    end_time: null,
    all_day: false,
    due_date: "2026-08-10",
    due_time: "23:59",
    course_id: null,
    location: null,
    notes: "不應預設分享的私人備註 user@example.com",
    priority: "high",
    source: "parser",
    source_text: "老師公告全文不可分享",
    source_image: null,
    completed_at: null,
    sync_status: "local",
    version: 1,
    pinned: false,
    sort_order: 0,
    legacy_payload: {
      next_action: TASK,
      assignment_actions: {},
    },
    ...overrides,
  };
}

function assignmentRecord(overrides = {}) {
  const thing = overrides.thing ?? assignmentThing();
  return {
    thing,
    detail: overrides.detail === undefined ? {
      ...baseEntity(DETAIL, thing.user_id),
      thing_id: thing.id,
      assignment_type: "作品",
      delivery_specification: "A3 展板",
    } : overrides.detail,
    blocks: overrides.blocks ?? [
      {
        ...baseEntity(TASK, thing.user_id),
        thing_id: thing.id,
        block_type: "task",
        content: "完成模型上色",
        completed: true,
        scheduled_date: "2026-08-01",
        planned_start_time: "14:00",
        plan_order: 2,
        actual_minutes: 45,
        sort_order: 0,
      },
      {
        ...baseEntity(DELIVERY, thing.user_id),
        thing_id: thing.id,
        block_type: "deliverable",
        content: "PDF <script>alert(1)</script>",
        completed: true,
        scheduled_date: null,
        sort_order: 0,
      },
    ],
    links: overrides.links ?? [{
      ...baseEntity(LINK, thing.user_id),
      thing_id: thing.id,
      label: "Figma 共用檔",
      url: "https://www.figma.com/file/example",
      sort_order: 0,
    }],
    reminders: overrides.reminders ?? [{
      ...baseEntity(REMINDER, thing.user_id),
      thing_id: thing.id,
      trigger_type: "absolute",
      offset_minutes: null,
      scheduled_for: "2026-08-09T15:59:00.000Z",
      enabled: true,
      acknowledged_at: "2026-07-30T00:00:00.000Z",
      snoozed_until: "2026-08-02T00:00:00.000Z",
    }],
  };
}

const TYPES = [
  "things",
  "assignment_details",
  "item_blocks",
  "item_links",
  "thing_reminders",
];

class FakeRepository {
  constructor(records = [], { accountId = ACCOUNT, fail = false } = {}) {
    this.accountId = accountId;
    this.fail = fail;
    this.calls = [];
    this.rows = new Map(TYPES.map((type) => [type, new Map()]));
    records.forEach((record) => {
      this.rows.get("things").set(record.thing.id, structuredClone(record.thing));
      if (record.detail) this.rows.get("assignment_details").set(record.detail.id, structuredClone(record.detail));
      (record.blocks ?? []).forEach((row) => this.rows.get("item_blocks").set(row.id, structuredClone(row)));
      (record.links ?? []).forEach((row) => this.rows.get("item_links").set(row.id, structuredClone(row)));
      (record.reminders ?? []).forEach((row) => this.rows.get("thing_reminders").set(row.id, structuredClone(row)));
    });
  }

  get(type, id, { includeDeleted = false } = {}) {
    const row = this.rows.get(type)?.get(id) ?? null;
    if (!row || (!includeDeleted && row.deleted_at)) return null;
    return structuredClone(row);
  }

  list(type, { includeDeleted = false } = {}) {
    return [...(this.rows.get(type)?.values() ?? [])]
      .filter((row) => includeDeleted || !row.deleted_at)
      .map((row) => structuredClone(row));
  }

  async mutateBatch(mutations) {
    this.calls.push(structuredClone(mutations));
    if (this.fail) throw new Error("模擬 IndexedDB transaction abort");
    const now = "2026-08-01T12:00:00.000Z";
    const persisted = mutations.map((mutation) => {
      const current = this.rows.get(mutation.entityType)?.get(mutation.entity.id);
      const row = {
        ...structuredClone(mutation.entity),
        deleted_at: mutation.operation === "delete" ? now : mutation.entity.deleted_at ?? null,
        revision: current?.revision ?? mutation.entity.revision ?? 0,
      };
      this.rows.get(mutation.entityType).set(row.id, row);
      return structuredClone(row);
    });
    return persisted;
  }
}

test("批次置頂以單一原子 transaction 寫入，重複 assignment id 不重複操作", async () => {
  const second = assignmentRecord({
    thing: assignmentThing({ id: ASSIGNMENT_TWO, title: "英文口說簡報" }),
    detail: null,
    blocks: [],
    links: [],
    reminders: [],
  });
  const repository = new FakeRepository([assignmentRecord(), second]);
  const result = await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT, ASSIGNMENT, ASSIGNMENT_TWO],
    action: "pin",
    operationId: "batch-pin-1",
  });
  assert.equal(result.ok, true);
  assert.equal(repository.calls.length, 1);
  assert.equal(repository.calls[0].length, 2);
  assert.equal(repository.get("things", ASSIGNMENT).pinned, true);
  assert.equal(repository.get("things", ASSIGNMENT_TWO).pinned, true);
  assert.equal(result.history.length, 2);
});

test("收藏只寫入 Thing 的 assignment_actions，不建立第二份正式資料", () => {
  const plan = buildBatchAssignmentActionPlan({
    records: [assignmentRecord()],
    action: "favorite",
    accountId: ACCOUNT,
    operationId: "favorite-1",
    now: "2026-08-01T09:00:00.000Z",
  });
  assert.equal(plan.operations.length, 1);
  assert.equal(plan.operations[0].entityType, "things");
  assert.equal(plan.operations[0].value.legacy_payload.assignment_actions.favorite, true);
  assert.deepEqual(
    plan.operations[0].value.legacy_payload.assignment_actions.action_history.map((entry) => entry.label),
    ["收藏作業"],
  );
  assert.equal(plan.history[0].entityId, ASSIGNMENT);
  assert.doesNotMatch(JSON.stringify(plan.history), /老師公告|user@example\.com/);
});

test("草稿保留原狀態，發布後恢復狀態且不冒用完成狀態", () => {
  const draft = buildBatchAssignmentActionPlan({
    records: [assignmentRecord()],
    action: "mark-draft",
    accountId: ACCOUNT,
    operationId: "draft-1",
  });
  const draftThing = draft.operations[0].value;
  assert.equal(draftThing.status, "inbox");
  assert.equal(draftThing.legacy_payload.assignment_actions.is_draft, true);
  assert.equal(draftThing.legacy_payload.assignment_actions.draft_previous_status, "in-progress");

  const publish = buildBatchAssignmentActionPlan({
    records: [assignmentRecord({ thing: draftThing })],
    action: "publish-draft",
    accountId: ACCOUNT,
    operationId: "draft-2",
  });
  assert.equal(publish.operations[0].value.status, "in-progress");
  assert.equal(publish.operations[0].value.completed_at, null);
  assert.equal(publish.operations[0].value.legacy_payload.assignment_actions.is_draft, false);
});

test("加入今天只設定本地計畫日期，不改動原截止日期", () => {
  const plan = buildBatchAssignmentActionPlan({
    records: [assignmentRecord()],
    action: "add-today",
    accountId: ACCOUNT,
    operationId: "today-1",
    today: "2026-08-01",
  });
  const thing = plan.operations[0].value;
  assert.equal(thing.start_date, "2026-08-01");
  assert.equal(thing.all_day, true);
  assert.equal(thing.status, "in-progress");
  assert.equal(thing.due_date, "2026-08-10");
  assert.equal(thing.legacy_payload.assignment_actions.today_date, "2026-08-01");
});

test("延期會原子更新截止與提醒，絕對提醒維持相對於截止的時間差", () => {
  const plan = buildBatchAssignmentActionPlan({
    records: [assignmentRecord()],
    action: "postpone",
    accountId: ACCOUNT,
    operationId: "postpone-1",
    now: "2026-08-01T09:00:00.000Z",
    dueDate: "2026-08-13",
    dueTime: "18:00",
  });
  assert.equal(plan.operations.length, 2);
  const thing = plan.operations.find((item) => item.entityType === "things").value;
  const reminder = plan.operations.find((item) => item.entityType === "thing_reminders").value;
  assert.equal(thing.due_date, "2026-08-13");
  assert.equal(thing.due_time, "18:00");
  assert.equal(reminder.scheduled_for, "2026-08-12T10:00:00.000Z");
  assert.equal(reminder.acknowledged_at, null);
  assert.equal(reminder.snoozed_until, null);
  assert.equal(plan.history[0].changeSummary.remindersUpdated, 1);
});

test("延期拒絕無效本地日期，不會建立可執行 plan", () => {
  assert.throws(() => buildBatchAssignmentActionPlan({
    records: [assignmentRecord()],
    action: "postpone",
    accountId: ACCOUNT,
    operationId: "postpone-invalid",
    dueDate: "2026-02-30",
  }), (error) => error instanceof AssignmentActionError && error.code === "invalid-date");
});

test("複製使用 stable 新 id，保留內容但清除完成、排程、置頂與收藏狀態", () => {
  const input = {
    records: [assignmentRecord({
      thing: assignmentThing({
        status: "completed",
        completed_at: "2026-07-31T00:00:00.000Z",
        pinned: true,
        legacy_payload: { assignment_actions: { favorite: true } },
      }),
    })],
    action: "copy",
    accountId: ACCOUNT,
    operationId: "copy-1",
    now: "2026-08-01T09:00:00.000Z",
  };
  const first = buildBatchAssignmentActionPlan(input);
  const second = buildBatchAssignmentActionPlan(input);
  assert.deepEqual(first.targetThingIds, second.targetThingIds);
  assert.notEqual(first.targetThingId, ASSIGNMENT);
  const thing = first.operations.find((item) => item.entityType === "things").value;
  assert.equal(thing.status, "not-started");
  assert.equal(thing.completed_at, null);
  assert.equal(thing.pinned, false);
  assert.equal(thing.legacy_payload.assignment_actions.favorite, false);
  assert.deepEqual(
    thing.legacy_payload.assignment_actions.action_history.map((entry) => entry.type),
    ["copy"],
  );
  const blocks = first.operations.filter((item) => item.entityType === "item_blocks");
  assert.equal(blocks.every((item) => !item.value.completed), true);
  assert.equal(blocks.every((item) => item.value.scheduled_date === null), true);
  assert.equal(blocks.every((item) => item.value.planned_start_time === null), true);
  assert.equal(blocks.every((item) => item.value.plan_order === null), true);
  assert.equal(new Set(blocks.map((item) => item.id)).size, blocks.length);
});

test("操作歷史保留最近 30 筆且不帶入作業私人內容", () => {
  const actionHistory = Array.from({ length: 35 }, (_, index) => ({
    id: `history-${index}`,
    type: "pin",
    label: "置頂作業",
    at: `2026-07-${String(index + 1).padStart(2, "0")}T09:00:00.000Z`,
    sourceText: "不應保留的老師公告",
  }));
  const plan = buildBatchAssignmentActionPlan({
    records: [assignmentRecord({
      thing: assignmentThing({
        legacy_payload: { assignment_actions: { action_history: actionHistory } },
      }),
    })],
    action: "favorite",
    accountId: ACCOUNT,
    operationId: "history-cap-1",
    now: "2026-08-01T09:00:00.000Z",
  });
  const history = plan.operations[0].value.legacy_payload.assignment_actions.action_history;
  assert.equal(history.length, 30);
  assert.equal(history.at(-1).type, "favorite");
  assert.doesNotMatch(JSON.stringify(history), /老師公告|sourceText/);
});

test("相同 operation id 重試複製時視為已套用，不重複建立作業", async () => {
  const repository = new FakeRepository([assignmentRecord()]);
  const input = {
    assignmentIds: [ASSIGNMENT],
    action: "copy",
    operationId: "copy-retry-1",
    now: "2026-08-01T09:00:00.000Z",
  };
  const first = await executeAssignmentAction(repository, input);
  const second = await executeAssignmentAction(repository, input);
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(repository.calls.length, 1);
  assert.equal(repository.list("things").length, 2);
});

test("分享輸出為安全純文字，只包含明確選擇欄位與安全網址", () => {
  const record = assignmentRecord({
    links: [
      ...assignmentRecord().links,
      {
        ...baseEntity("99999999-9999-4999-8999-999999999999"),
        thing_id: ASSIGNMENT,
        label: "危險連結",
        url: "javascript:alert(1)",
      },
    ],
  });
  const text = buildAssignmentShareText(record, { courseName: "家具設計" });
  assert.match(text, /家具設計期末模型/);
  assert.match(text, /完成模型上色/);
  assert.match(text, /https:\/\/www\.figma\.com/);
  assert.doesNotMatch(text, /<script>|javascript:|老師公告全文|user@example\.com/);
  assert.match(text, /‹script›alert\(1\)‹\/script›/);
});

test("移至回收桶會先 Tombstone 子資料再 Tombstone Thing，絕不 hard delete", async () => {
  const repository = new FakeRepository([assignmentRecord()]);
  const result = await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "trash",
    operationId: "trash-1",
    now: "2026-08-01T09:00:00.000Z",
  });
  assert.equal(result.ok, true);
  const mutations = repository.calls[0];
  assert.equal(mutations.at(-1).entityType, "things");
  assert.equal(mutations.every((item) => item.operation === "delete"), true);
  assert.equal(typeof repository.permanentlyDelete, "undefined");
  assert.equal(repository.get("things", ASSIGNMENT), null);
  assert.ok(repository.get("things", ASSIGNMENT, { includeDeleted: true }).deleted_at);

  const retry = await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "trash",
    operationId: "trash-1",
  });
  assert.equal(retry.duplicate, true);
  assert.equal(repository.calls.length, 1);
});

test("回收桶復原以單一 transaction 清除父子 Tombstone，重試不重複寫入", async () => {
  const repository = new FakeRepository([assignmentRecord()]);
  await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "trash",
    operationId: "trash-before-restore",
  });
  const restored = await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "restore",
    operationId: "restore-1",
  });
  assert.equal(restored.ok, true);
  assert.equal(repository.calls.length, 2);
  assert.equal(repository.calls[1][0].entityType, "things");
  assert.equal(repository.calls[1].every((item) => item.operation === "upsert"), true);
  assert.ok(repository.get("things", ASSIGNMENT));
  assert.ok(repository.get("item_blocks", TASK));

  const retry = await executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "restore",
    operationId: "restore-1",
  });
  assert.equal(retry.duplicate, true);
  assert.equal(repository.calls.length, 2);
});

test("不存在、跨帳號與錯誤子資料關聯都會在 transaction 前停止", () => {
  const repository = new FakeRepository([assignmentRecord()]);
  assert.throws(() => planAssignmentAction(repository, {
    assignmentIds: ["00000000-0000-4000-8000-000000000000"],
    action: "pin",
  }), (error) => error.code === "entity-missing");

  assert.throws(() => buildBatchAssignmentActionPlan({
    records: [assignmentRecord({ thing: assignmentThing({ user_id: OTHER_ACCOUNT }) })],
    action: "pin",
    accountId: ACCOUNT,
    operationId: "wrong-account",
  }), (error) => error.code === "account-mismatch");

  assert.throws(() => buildBatchAssignmentActionPlan({
    records: [assignmentRecord({
      blocks: [{ ...assignmentRecord().blocks[0], thing_id: ASSIGNMENT_TWO }],
    })],
    action: "pin",
    accountId: ACCOUNT,
    operationId: "wrong-relation",
  }), (error) => error.code === "invalid-relation");
});

test("Repository transaction 失敗時不改 cache，輸入與既有資料保持完整", async () => {
  const repository = new FakeRepository([assignmentRecord()], { fail: true });
  const before = repository.get("things", ASSIGNMENT);
  await assert.rejects(executeAssignmentAction(repository, {
    assignmentIds: [ASSIGNMENT],
    action: "pin",
    operationId: "abort-1",
  }), /transaction abort/);
  assert.deepEqual(repository.get("things", ASSIGNMENT), before);
  assert.equal(repository.calls.length, 1);
});

test("完成、重新開啟與批次優先度使用中央 Thing 狀態規則", () => {
  const complete = buildBatchAssignmentActionPlan({
    records: [assignmentRecord()],
    action: "complete",
    accountId: ACCOUNT,
    operationId: "complete-1",
    now: "2026-08-01T09:00:00.000Z",
  });
  assert.equal(complete.operations[0].value.status, "completed");
  assert.equal(complete.operations[0].value.completed_at, "2026-08-01T09:00:00.000Z");

  const reopen = buildBatchAssignmentActionPlan({
    records: [assignmentRecord({ thing: complete.operations[0].value })],
    action: "reopen",
    accountId: ACCOUNT,
    operationId: "reopen-1",
  });
  assert.equal(reopen.operations[0].value.status, "in-progress");
  assert.equal(reopen.operations[0].value.completed_at, null);

  const priority = buildBatchAssignmentActionPlan({
    records: [assignmentRecord()],
    action: "set-priority",
    accountId: ACCOUNT,
    operationId: "priority-1",
    priority: "critical",
  });
  assert.equal(priority.operations[0].value.priority, "critical");
});

test("未完成交付項目需由使用者明確確認後才能完成作業", () => {
  const record = assignmentRecord({
    blocks: assignmentRecord().blocks.map((block) => (
      block.block_type === "deliverable" ? { ...block, completed: false } : block
    )),
  });
  assert.throws(() => buildBatchAssignmentActionPlan({
    records: [record],
    action: "complete",
    accountId: ACCOUNT,
    operationId: "complete-pending",
  }), (error) => error.code === "incomplete-deliverables");
  const confirmed = buildBatchAssignmentActionPlan({
    records: [record],
    action: "complete",
    accountId: ACCOUNT,
    operationId: "complete-confirmed",
    allowIncompleteDeliverables: true,
  });
  assert.equal(confirmed.operations[0].value.status, "completed");
});

test("歷史 payload 僅含可理解摘要，不攜帶公告、備註或完整內容", () => {
  const before = assignmentThing();
  const after = { ...before, due_date: "2026-08-20" };
  const history = buildAssignmentHistoryPayload({
    before,
    after,
    action: "postpone",
    operationId: "history-1",
    now: "2026-08-01T09:00:00.000Z",
    affectedChildren: 2,
    remindersUpdated: 1,
  });
  assert.deepEqual(history.changedFields, ["due_date"]);
  assert.equal(history.changeSummary.previousDueDate, "2026-08-10");
  assert.equal(history.changeSummary.nextDueDate, "2026-08-20");
  assert.equal(history.changeSummary.affectedChildren, 2);
  assert.doesNotMatch(JSON.stringify(history), /老師公告|私人備註|家具設計期末模型/);
});

test("Service 讀取 canonical Thing、detail、block、link、reminder 且不跨帳號", () => {
  const repository = new FakeRepository([assignmentRecord()]);
  const record = assignmentActionRecord(repository, ASSIGNMENT);
  assert.equal(record.thing.id, ASSIGNMENT);
  assert.equal(record.detail.id, DETAIL);
  assert.deepEqual(record.blocks.map((row) => row.id), [TASK, DELIVERY]);
  assert.equal(record.links[0].id, LINK);
  assert.equal(record.reminders[0].id, REMINDER);
});
