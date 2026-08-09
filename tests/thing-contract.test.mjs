import test from "node:test";
import assert from "node:assert/strict";

import {
  THING_TYPES,
  isValidLocalDate,
  legacyAssignmentRowToThing,
  legacyAssignmentToThing,
  normalizeThingEntity,
  thingToLegacyAssignment,
  validateThingEntity,
} from "../js/domain/thing-contract.js";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const THING_ID = "22222222-2222-4222-8222-222222222222";
const MUTATION_ID = "33333333-3333-4333-8333-333333333333";
const NOW = "2026-07-28T12:00:00.000Z";

function baseThing(overrides = {}) {
  return {
    id: THING_ID,
    user_id: ACCOUNT_ID,
    title: "期末模型",
    type: "assignment",
    status: "not-started",
    due_date: "2026-08-05",
    due_time: "23:59",
    client_mutation_id: MUTATION_ID,
    ...overrides,
  };
}

test("統一事情模型支援規格要求的所有主要類型", () => {
  assert.deepEqual(THING_TYPES, [
    "assignment",
    "exam",
    "course-session",
    "school-event",
    "reminder",
    "personal-event",
    "project-stage",
    "draft",
    "inbox-item",
  ]);
});

test("日期以本地 YYYY-MM-DD 驗證，不經 UTC 轉換", () => {
  assert.equal(isValidLocalDate("2026-02-28"), true);
  assert.equal(isValidLocalDate("2026-02-30"), false);
  const result = normalizeThingEntity(baseThing(), {
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(result.due_date, "2026-08-05");
  assert.equal(result.due_time, "23:59");
});

test("時間不能脫離日期存在", () => {
  const result = validateThingEntity(baseThing({
    due_date: null,
    due_time: "23:59",
  }), {
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(result.valid, false);
  assert.match(result.errors[0], /due_time requires due_date/);
});

test("全天事件不能同時保存開始或結束時間", () => {
  assert.throws(() => normalizeThingEntity(baseThing({
    type: "personal-event",
    all_day: true,
    start_date: "2026-08-05",
    start_time: "09:00",
  }), {
    accountId: ACCOUNT_ID,
    now: NOW,
  }), /all-day/);
});

test("結束日期不可早於開始日期", () => {
  assert.throws(() => normalizeThingEntity(baseThing({
    type: "exam",
    start_date: "2026-08-06",
    end_date: "2026-08-05",
  }), {
    accountId: ACCOUNT_ID,
    now: NOW,
  }), /end date/);
});

test("完成狀態會補上完成時間，未完成狀態不接受 completed_at", () => {
  const completed = normalizeThingEntity(baseThing({
    status: "completed",
  }), {
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(completed.completed_at, NOW);
  assert.throws(() => normalizeThingEntity(baseThing({
    completed_at: NOW,
  }), {
    accountId: ACCOUNT_ID,
    now: NOW,
  }), /completed_at requires completed status/);
});

test("舊記憶體作業轉換保留 UUID、截止日期與完成狀態", () => {
  const thing = legacyAssignmentToThing({
    id: THING_ID,
    user_id: ACCOUNT_ID,
    title: "飲料分類英文簡報",
    dueAt: "2026-08-05T17:00",
    priority: "高",
    completedAt: NOW,
    originalAnnouncement: "老師公告原文",
    createdAt: NOW,
    updatedAt: NOW,
    client_mutation_id: MUTATION_ID,
  }, {
    accountId: ACCOUNT_ID,
    now: NOW,
  });
  assert.equal(thing.id, THING_ID);
  assert.equal(thing.type, "assignment");
  assert.equal(thing.status, "completed");
  assert.equal(thing.due_date, "2026-08-05");
  assert.equal(thing.due_time, "17:00");
  assert.equal(thing.source_text, "老師公告原文");
});

test("Cloud Schema 1 作業列可無損建立統一事情基準", () => {
  const thing = legacyAssignmentRowToThing({
    id: THING_ID,
    user_id: ACCOUNT_ID,
    title: "期中報告",
    status: "in-progress",
    priority: "normal",
    due_date: "2026-11-12",
    due_time: "09:30:00",
    has_time: true,
    source_type: "manual",
    created_at: NOW,
    updated_at: NOW,
    revision: 4,
    client_mutation_id: MUTATION_ID,
  });
  assert.equal(thing.status, "in-progress");
  assert.equal(thing.due_time, "09:30");
  assert.equal(thing.revision, 4);
});

test("統一事情轉回舊作業投影時不改變正式識別碼", () => {
  const legacy = thingToLegacyAssignment(normalizeThingEntity(baseThing(), {
    accountId: ACCOUNT_ID,
    now: NOW,
  }));
  assert.equal(legacy.id, THING_ID);
  assert.equal(legacy.title, "期末模型");
  assert.equal(legacy.dueAt, "2026-08-05T23:59");
});

test("帳號 namespace 不接受其他使用者的資料", () => {
  assert.throws(() => normalizeThingEntity(baseThing({
    user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  }), {
    accountId: ACCOUNT_ID,
    now: NOW,
  }), /active account/);
});

test("本機預覽帳號可使用非 UUID namespace，仍不可跨帳號", () => {
  const value = normalizeThingEntity({
    ...baseThing(),
    user_id: "local-preview",
  }, {
    accountId: "local-preview",
    now: NOW,
  });
  assert.equal(value.user_id, "local-preview");
});
