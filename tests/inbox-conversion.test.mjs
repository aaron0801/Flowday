import test from "node:test";
import assert from "node:assert/strict";

import {
  buildInboxConversionPlan,
  inboxConversionFingerprint,
  stablePlanId,
} from "../js/inbox/conversion-plan.js";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE_ID = "22222222-2222-4222-8222-222222222222";
const INBOX_ID = "33333333-3333-4333-8333-333333333333";
const NOW = "2026-07-28T12:00:00.000Z";

function sourceThing(overrides = {}) {
  return {
    id: SOURCE_ID,
    user_id: ACCOUNT_ID,
    title: "家具設計期中考",
    type: "inbox-item",
    status: "inbox",
    source: "quick-add",
    source_text: "8/3 家具設計期中考",
    created_at: NOW,
    updated_at: NOW,
    revision: 0,
    client_mutation_id: "44444444-4444-4444-8444-444444444444",
    priority: "normal",
    ...overrides,
  };
}

test("stable plan id 對相同輸入固定，且符合 UUID 格式", () => {
  const first = stablePlanId("test", "家具設計", "2026-08-03");
  const second = stablePlanId("test", "家具設計", "2026-08-03");
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("draft 轉 assignment 產生純 transaction plan 且保留 stable id", () => {
  const source = sourceThing({ type: "draft" });
  const original = structuredClone(source);
  const plan = buildInboxConversionPlan({
    sourceThing: source,
    targetType: "assignment",
    overrides: {
      title: "家具設計期中作業",
      due_date: "2026-08-03",
      due_time: "23:59",
    },
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "ready");
  assert.equal(plan.targetThingId, SOURCE_ID);
  assert.equal(plan.operations.length, 1);
  assert.equal(plan.operations[0].entityType, "things");
  assert.equal(plan.operations[0].value.type, "assignment");
  assert.equal(plan.operations[0].value.status, "not-started");
  assert.equal(plan.operations[0].value.due_date, "2026-08-03");
  assert.deepEqual(source, original, "建立 plan 不可修改來源 draft");
});

test("inbox 轉 exam 同時規劃 exam detail 與 resolved inbox row", () => {
  const plan = buildInboxConversionPlan({
    sourceThing: sourceThing(),
    inboxItem: {
      id: INBOX_ID,
      thing_id: SOURCE_ID,
      raw_content: "8/3 家具設計期中考，範圍第一到第三章",
      parse_status: "review",
      revision: 1,
    },
    targetType: "exam",
    overrides: {
      start_date: "2026-08-03",
      start_time: "10:00",
      scope: "第一到第三章",
      question_types: ["選擇題", "申論題"],
      open_book: false,
    },
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.deepEqual(plan.operations.map((item) => item.entityType), [
    "things",
    "exam_details",
    "inbox_items",
  ]);
  assert.equal(plan.operations[0].value.type, "exam");
  assert.equal(plan.operations[0].value.start_date, "2026-08-03");
  assert.equal(plan.operations[1].value.thing_id, SOURCE_ID);
  assert.equal(plan.operations[1].value.scope, "第一到第三章");
  assert.equal(plan.operations[2].value.parse_status, "resolved");
  assert.equal(plan.operations[2].value.matched_thing_id, SOURCE_ID);
});

test("相同內容轉換可由 fingerprint 去重且不產生寫入操作", () => {
  const source = sourceThing({ title: "英文期中考" });
  const existing = [{
    id: "55555555-5555-4555-8555-555555555555",
    user_id: ACCOUNT_ID,
    title: "英文期中考",
    type: "exam",
    status: "planned",
    start_date: "2026-08-03",
    course_id: null,
    deleted_at: null,
  }];
  const plan = buildInboxConversionPlan({
    sourceThing: source,
    targetType: "exam",
    overrides: { start_date: "2026-08-03" },
    existingThings: existing,
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "duplicate");
  assert.equal(plan.duplicateThingId, existing[0].id);
  assert.deepEqual(plan.operations, []);
});

test("conversion plan 與 fingerprint 在快速重試時保持一致", () => {
  const args = {
    sourceThing: sourceThing(),
    targetType: "reminder",
    overrides: {
      title: "帶計算機",
      start_date: "2026-08-03",
      start_time: "08:00",
    },
    accountId: ACCOUNT_ID,
    now: NOW,
  };
  const first = buildInboxConversionPlan(args);
  const second = buildInboxConversionPlan(args);
  assert.equal(first.id, second.id);
  assert.equal(first.fingerprint, second.fingerprint);
  assert.equal(first.operations[0].value.client_mutation_id,
    second.operations[0].value.client_mutation_id);
  assert.equal(
    first.fingerprint,
    inboxConversionFingerprint({
      type: "reminder",
      title: "帶計算機",
      date: "2026-08-03",
    }),
  );
});

test("inbox 可轉為私人校務待辦，日期不會被推測", () => {
  const plan = buildInboxConversionPlan({
    sourceThing: sourceThing({ title: "學雜費減免申請" }),
    inboxItem: {
      id: INBOX_ID,
      thing_id: SOURCE_ID,
      raw_content: "學雜費減免申請 8/7 截止",
      parse_status: "review",
    },
    targetType: "school-event",
    overrides: {
      title: "學雜費減免申請",
      start_date: "2026-08-07",
    },
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "ready");
  assert.equal(plan.operations[0].value.type, "school-event");
  assert.equal(plan.operations[0].value.start_date, "2026-08-07");
  assert.equal(plan.operations[0].value.all_day, true);
  assert.equal(plan.operations[1].value.parse_status, "resolved");
});

test("拒絕將非 draft/inbox 來源或未知目標轉換", () => {
  assert.throws(() => buildInboxConversionPlan({
    sourceThing: sourceThing({ type: "assignment" }),
    targetType: "exam",
  }), /draft or inbox-item/);
  assert.throws(() => buildInboxConversionPlan({
    sourceThing: sourceThing(),
    targetType: "personal-event",
  }), /targetType/);
});
