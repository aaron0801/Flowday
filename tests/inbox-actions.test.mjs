import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { executeTransactionPlan } from "../js/data/transaction-plans.js";
import {
  buildInboxCreatePlan,
  buildInboxDeletePlan,
  buildInboxHandledPlan,
  buildInboxMergePlan,
  buildInboxParsePlan,
  buildInboxUpdatePlan,
  INBOX_IMAGE_CAPABILITY,
} from "../js/inbox/actions.js";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const FIRST_ID = "22222222-2222-4222-8222-222222222222";
const SECOND_ID = "33333333-3333-4333-8333-333333333333";
const FIRST_INBOX_ID = "44444444-4444-4444-8444-444444444444";
const SECOND_INBOX_ID = "55555555-5555-4555-8555-555555555555";
const NOW = "2026-08-03T08:00:00.000Z";

globalThis.IDBKeyRange = IDBKeyRange;

function thing(id = FIRST_ID, overrides = {}) {
  return {
    id,
    user_id: ACCOUNT_ID,
    title: "待整理內容",
    type: "inbox-item",
    status: "inbox",
    source: "inbox-manual",
    source_text: "英文報告 明天 23:59",
    priority: "normal",
    created_at: NOW,
    updated_at: NOW,
    revision: 1,
    deleted_at: null,
    client_mutation_id: "66666666-6666-4666-8666-666666666666",
    ...overrides,
  };
}

function inboxItem(id = FIRST_INBOX_ID, thingId = FIRST_ID, overrides = {}) {
  return {
    id,
    user_id: ACCOUNT_ID,
    thing_id: thingId,
    input_type: "text",
    raw_content: "英文報告 明天 23:59",
    parse_status: "review",
    parse_result: { title: "英文報告" },
    matched_thing_id: null,
    resolved_at: null,
    created_at: NOW,
    updated_at: NOW,
    revision: 1,
    deleted_at: null,
    client_mutation_id: "77777777-7777-4777-8777-777777777777",
    ...overrides,
  };
}

test("新增原文會建立同一 transaction 的 Thing 與 inbox item", () => {
  const plan = buildInboxCreatePlan({
    rawContent: "老師公告\n下週五繳交海報",
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.operations.map((row) => row.entityType), ["things", "inbox_items"]);
  assert.equal(plan.operations[0].value.type, "inbox-item");
  assert.equal(plan.operations[0].value.title, "老師公告");
  assert.equal(plan.operations[1].value.raw_content, "老師公告\n下週五繳交海報");
  assert.equal(plan.operations[1].value.thing_id, plan.operations[0].value.id);
  assert.equal(plan.operations[1].value.parse_result.originalRawContent, "老師公告\n下週五繳交海報");
});

test("編輯原文會保留 id 並使舊解析結果失效", () => {
  const plan = buildInboxUpdatePlan({
    sourceThing: thing(),
    inboxItem: inboxItem(),
    title: "英文海報",
    rawContent: "英文海報延後到下週五",
    now: NOW,
  });
  assert.equal(plan.operations[0].value.id, FIRST_ID);
  assert.equal(plan.operations[0].value.title, "英文海報");
  assert.equal(plan.operations[1].value.parse_status, "pending");
  assert.equal(plan.operations[1].value.parse_result.originalRawContent, "英文報告 明天 23:59");
});

test("解析原文只保存可追溯摘要，不直接建立正式事項", () => {
  const preview = {
    targetType: "assignment",
    operation: "create",
    editable: {
      title: "飲料分類英文簡報",
      courseId: null,
      courseCandidate: "英文",
      date: "2026-08-07",
      time: "23:59",
    },
    warnings: [{ code: "missing-course", message: "請確認課程" }],
    parsed: {
      parserVersion: "2.0.0",
      assignments: [{ id: "candidate" }],
      globalConfidence: "medium",
    },
  };
  const original = structuredClone(preview);
  const plan = buildInboxParsePlan({
    sourceThing: thing(),
    inboxItem: inboxItem(),
    rawContent: "英文課要做飲料分類簡報",
    preview,
    now: NOW,
  });
  assert.deepEqual(plan.operations.map((row) => row.entityType), ["things", "inbox_items"]);
  assert.equal(plan.operations[1].value.parse_status, "review");
  assert.equal(plan.parseResult.title, "飲料分類英文簡報");
  assert.equal(plan.parseResult.assignmentCount, 1);
  assert.equal(plan.parseResult.originalRawContent, "英文報告 明天 23:59");
  assert.equal(plan.parseResult.history.length, 1);
  assert.deepEqual(preview, original);
  assert.ok(plan.operations.every((row) => row.value.type !== "assignment"));
});

test("標記已處理保留資料但從待整理清單移除", () => {
  const plan = buildInboxHandledPlan({
    sourceThing: thing(),
    inboxItem: inboxItem(),
    now: NOW,
  });
  assert.equal(plan.operations[0].value.status, "archived");
  assert.equal(plan.operations[1].value.parse_status, "resolved");
  assert.equal(plan.operations[1].value.matched_thing_id, null);
  assert.equal(plan.operations[1].value.resolved_at, NOW);
});

test("刪除使用 tombstone transaction，不執行永久刪除", () => {
  const source = thing();
  const item = inboxItem();
  const plan = buildInboxDeletePlan({ sourceThing: source, inboxItem: item, now: NOW });
  assert.deepEqual(plan.operations.map((row) => [row.entityType, row.action]), [
    ["things", "delete"],
    ["inbox_items", "delete"],
  ]);
  assert.notEqual(plan.operations[0].value.client_mutation_id, source.client_mutation_id);
  assert.notEqual(plan.operations[1].value.client_mutation_id, item.client_mutation_id);
});

test("合併保留主要項目、去除重複原文並將次要項目移到垃圾桶", () => {
  const plan = buildInboxMergePlan({
    primaryThing: thing(),
    primaryInboxItem: inboxItem(FIRST_INBOX_ID, FIRST_ID, {
      raw_content: "共同公告\n\n第一段",
    }),
    secondaryThing: thing(SECOND_ID, { title: "另一筆" }),
    secondaryInboxItem: inboxItem(SECOND_INBOX_ID, SECOND_ID, {
      raw_content: "共同公告\n\n第二段",
    }),
    now: NOW,
  });
  assert.equal(plan.targetThingId, FIRST_ID);
  assert.equal(plan.operations[0].value.source_text, "共同公告\n\n第一段\n\n第二段");
  assert.equal(plan.operations[1].value.parse_status, "pending");
  assert.deepEqual(plan.operations.slice(2).map((row) => row.action), ["delete", "delete"]);
});

test("圖片附件能力誠實停用，不提供假的保存狀態", () => {
  assert.equal(INBOX_IMAGE_CAPABILITY.supported, false);
  assert.match(INBOX_IMAGE_CAPABILITY.message, /不會假裝已保存圖片/);
});

test("新增後刪除可通過真實 IndexedDB transaction 並留下可復原 tombstone", async () => {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `inbox-actions-${crypto.randomUUID()}`,
    accountId: ACCOUNT_ID,
    deviceId: crypto.randomUUID(),
  });
  const repository = new FlowdayRepository(local, { accountId: ACCOUNT_ID });
  await repository.initialize();
  const create = buildInboxCreatePlan({
    rawContent: "老師公告：下週帶實體模型",
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  await executeTransactionPlan(repository, create);
  const source = repository.get("things", create.targetThingId);
  const item = repository.list("inbox_items").find((row) => row.thing_id === source.id);
  await executeTransactionPlan(repository, buildInboxDeletePlan({
    sourceThing: source,
    inboxItem: item,
    now: "2026-08-03T08:01:00.000Z",
  }));
  assert.equal(repository.get("things", source.id), null);
  assert.equal(repository.get("inbox_items", item.id), null);
  assert.equal((await local.listTrash()).length, 2);
  assert.equal((await local.listOutbox()).length, 4);
  local.close();
});
