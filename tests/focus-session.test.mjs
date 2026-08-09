import test from "node:test";
import assert from "node:assert/strict";

import { buildFocusSessionPlan } from "../js/focus/session-plan.js";

const USER = "11111111-1111-4111-8111-111111111111";
const THING = "22222222-2222-4222-8222-222222222222";
const BLOCK = "33333333-3333-4333-8333-333333333333";

test("專注結果累加到 assignment detail 與關聯 block", () => {
  const plan = buildFocusSessionPlan({
    thing: { id: THING, user_id: USER, type: "assignment" },
    assignmentDetail: { id: THING, thing_id: THING, user_id: USER, actual_minutes: 20 },
    itemBlock: { id: BLOCK, thing_id: THING, user_id: USER, actual_minutes: 5 },
    result: { thingId: THING, itemBlockId: BLOCK, actualMinutes: 26 },
    accountId: USER,
    now: "2026-07-31T12:00:00.000Z",
  });
  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.operations.map((operation) => operation.entityType), [
    "assignment_details",
    "item_blocks",
  ]);
  assert.equal(plan.operations[0].value.actual_minutes, 46);
  assert.equal(plan.operations[1].value.actual_minutes, 31);
});

test("找不到可保存的專屬資料時不建立假紀錄", () => {
  const plan = buildFocusSessionPlan({
    thing: { id: THING, user_id: USER, type: "reminder" },
    result: { thingId: THING, itemBlockId: null, actualMinutes: 5 },
    accountId: USER,
  });
  assert.equal(plan.status, "unsupported");
  assert.equal(plan.operations.length, 0);
});

test("拒絕跨帳號或不相符的計時結果", () => {
  assert.throws(() => buildFocusSessionPlan({
    thing: { id: THING, user_id: USER, type: "assignment" },
    result: { thingId: "other", actualMinutes: 5 },
    accountId: USER,
  }), /invalid/);
  assert.throws(() => buildFocusSessionPlan({
    thing: { id: THING, user_id: USER, type: "assignment" },
    result: { thingId: THING, actualMinutes: 5 },
    accountId: "other",
  }), /owned/);
});
