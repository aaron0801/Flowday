import test from "node:test";
import assert from "node:assert/strict";

import { buildQuickAddCommitPlan } from "../js/quick-add/commit-plan.js";
import { createQuickAddPreview } from "../js/quick-add/preview.js";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-07-31T10:00:00.000Z";

function preview(text) {
  return createQuickAddPreview(text, {
    accountId: ACCOUNT_ID,
    reference: new Date(2026, 6, 31, 18),
    now: NOW,
    courses: [{ id: COURSE_ID, name: "品牌設計" }],
  });
}

test("Quick Add 作業預覽會產生可原子執行的 Thing 與 detail plan", () => {
  const parsed = preview("品牌設計作業 明天 23:59，2 小時，高優先");
  const plan = buildQuickAddCommitPlan({
    preview: parsed,
    editable: { title: "品牌設計作業", courseId: COURSE_ID },
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.operations.map((operation) => operation.entityType), [
    "things",
    "assignment_details",
  ]);
  assert.equal(plan.operations[0].value.type, "assignment");
  assert.equal(plan.operations[0].value.course_id, COURSE_ID);
  assert.equal(plan.operations[1].value.estimated_minutes, 120);
});

test("資料不足可原子保存為收件匣且保留原文", () => {
  const parsed = preview("老師說之後再補充");
  const plan = buildQuickAddCommitPlan({
    preview: parsed,
    disposition: "inbox",
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "inbox");
  assert.deepEqual(plan.operations.map((operation) => operation.entityType), [
    "things",
    "inbox_items",
  ]);
  assert.equal(plan.operations[0].value.type, "inbox-item");
  assert.equal(plan.operations[1].value.raw_content, "老師說之後再補充");
});

test("更新與延期不可由 Quick Add 靜默新增第二份資料", () => {
  const parsed = preview("品牌設計作業延期到 8/5");
  const plan = buildQuickAddCommitPlan({
    preview: parsed,
    editable: { title: "品牌設計作業" },
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "inbox");
  assert.equal(plan.operations[0].value.type, "inbox-item");
});

test("考試沒有日期時阻止建立但仍可存入收件匣", () => {
  const parsed = preview("品牌設計期中考範圍第一章");
  const invalid = buildQuickAddCommitPlan({
    preview: parsed,
    editable: { title: "品牌設計期中考", date: "" },
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(invalid.status, "invalid");
  assert.equal(invalid.reason, "date-required");

  const inbox = buildQuickAddCommitPlan({
    preview: parsed,
    disposition: "inbox",
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(inbox.status, "inbox");
});

test("沒有標題不可建立正式資料", () => {
  const parsed = preview("明天 23:59");
  const plan = buildQuickAddCommitPlan({
    preview: parsed,
    editable: { title: "" },
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(plan.status, "invalid");
  assert.equal(plan.operations.length, 0);
});
