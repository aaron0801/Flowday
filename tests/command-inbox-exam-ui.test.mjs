import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  executeTransactionPlan,
  transactionPlanMutations,
} from "../js/data/transaction-plans.js";
import { selectCommandResults } from "../js/command-center/query.js";
import { isKnownHash } from "../js/route-definitions.js";

globalThis.window ??= { location: { hash: "#/" } };

const [
  { commandResultRoute, commandResultsMarkup },
  { examsViewMarkup, examsViewModel },
  { inboxViewMarkup, inboxViewModel },
] = await Promise.all([
  import("../js/modals/command-center.js"),
  import("../js/views/exams.js"),
  import("../js/views/inbox.js"),
]);

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const THING_ID = "22222222-2222-4222-8222-222222222222";
const MUTATION_ID = "33333333-3333-4333-8333-333333333333";

function fakeRepository(existing = null) {
  const calls = [];
  return {
    calls,
    get: () => existing,
    async mutateBatch(mutations) {
      calls.push(mutations);
      return mutations.map((mutation) => mutation.entity);
    },
  };
}

function plan(status = "ready") {
  return {
    id: "plan-1",
    status,
    targetThingId: THING_ID,
    operations: [{
      action: "upsert",
      entityType: "things",
      id: THING_ID,
      value: {
        id: THING_ID,
        user_id: ACCOUNT_ID,
        client_mutation_id: MUTATION_ID,
        title: "英文期中考",
      },
    }],
  };
}

test("transaction executor 將 ready 與 inbox plan 各自原子寫入一次", async () => {
  for (const status of ["ready", "inbox"]) {
    const repository = fakeRepository({ revision: 7 });
    const mutations = transactionPlanMutations(repository, plan(status));
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].baseRevision, 7);
    assert.equal(mutations[0].clientMutationId, MUTATION_ID);
    const result = await executeTransactionPlan(repository, plan(status));
    assert.equal(result.ok, true);
    assert.equal(repository.calls.length, 1);
    assert.equal(repository.calls[0].length, 1);
  }
});

test("transaction executor 對 duplicate 不寫入，拒絕不完整或重複操作", async () => {
  const repository = fakeRepository();
  const duplicate = await executeTransactionPlan(repository, {
    status: "duplicate",
    duplicateThingId: THING_ID,
  });
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.targetThingId, THING_ID);
  assert.equal(repository.calls.length, 0);
  assert.throws(() => transactionPlanMutations(repository, {
    ...plan(),
    operations: [...plan().operations, ...plan().operations],
  }), /duplicate operation/);
  assert.throws(() => transactionPlanMutations(repository, {
    status: "failed",
    operations: plan().operations,
  }), /ready or inbox/);
});

test("Command Center 結果連到正式 route，且使用者文字會跳脫", () => {
  const things = [{
    id: THING_ID,
    type: "exam",
    title: '<img src=x onerror="alert(1)">期中考',
    status: "planned",
    start_date: "2026-08-03",
    priority: "normal",
  }];
  const result = selectCommandResults(things, "考試");
  const markup = commandResultsMarkup(result);
  assert.equal(commandResultRoute(things[0]), `/exams/${THING_ID}`);
  assert.match(markup, new RegExp(`data-command-result="${THING_ID}"`));
  assert.doesNotMatch(markup, /<img src=x/);
  assert.match(markup, /&lt;img src=x/);
});

test("收件匣只顯示未解析的 draft/inbox，resolved 不重複出現", () => {
  const snapshot = {
    things: [
      { id: "live", type: "inbox-item", status: "inbox", title: "待整理<script>alert(1)</script>", updated_at: "2026-07-31T10:00:00Z" },
      { id: "draft", type: "draft", status: "inbox", title: '<script>alert(1)</script>' },
      { id: "done", type: "assignment", status: "not-started", title: "已整理" },
    ],
    inbox_items: [
      { id: "inbox-live", thing_id: "live", raw_content: "老師公告", parse_status: "review" },
      { id: "inbox-resolved", thing_id: "draft", raw_content: "不再顯示", parse_status: "resolved" },
    ],
  };
  const model = inboxViewModel(snapshot);
  assert.deepEqual(model.items.map((item) => item.thing.id), ["live"]);
  assert.equal(model.items[0].rawContent, "老師公告");
  const markup = inboxViewMarkup(model);
  assert.doesNotMatch(markup, /<script>/);
  assert.match(markup, /&lt;script&gt;/);
  assert.doesNotMatch(markup, /不再顯示/);
  assert.match(markup, /data-inbox-add/);
  assert.match(markup, /data-inbox-merge/);
  assert.match(markup, /data-inbox-select/);
  assert.match(markup, /data-action="back"/);
  assert.match(markup, /data-fallback="\/more"/);
});

test("收件匣空狀態保留返回與單一新增入口", () => {
  const markup = inboxViewMarkup(inboxViewModel({ things: [], inbox_items: [] }));
  assert.match(markup, /收件匣已整理完成/);
  assert.equal((markup.match(/data-inbox-add/g) ?? []).length, 1);
  assert.match(markup, /data-action="back"/);
});

test("考試頁分開待準備與已完成，無日期排在最後", () => {
  const snapshot = {
    things: [
      { id: "later", type: "exam", title: "期末考", status: "planned", start_date: "2026-08-10" },
      { id: "soon", type: "exam", title: "期中考", status: "planned", start_date: "2026-08-01" },
      { id: "undated", type: "exam", title: "小考", status: "planned", start_date: null },
      { id: "done", type: "exam", title: "完成考試", status: "completed", completed_at: "2026-07-31T10:00:00Z" },
      { id: "assignment", type: "assignment", title: "不是考試", status: "not-started" },
    ],
  };
  const upcoming = examsViewModel(snapshot, { mode: "upcoming", reference: new Date(2026, 6, 31, 12) });
  assert.deepEqual(upcoming.items.map((item) => item.id), ["soon", "later", "undated"]);
  const completed = examsViewModel(snapshot, { mode: "completed" });
  assert.deepEqual(completed.items.map((item) => item.id), ["done"]);
  assert.match(examsViewMarkup(upcoming), /未設定日期/);
});

test("考試空狀態使用可理解文案且保留新增入口", () => {
  const markup = examsViewMarkup(examsViewModel({ things: [] }, { mode: "upcoming" }));
  assert.match(markup, /尚未安排考試/);
  assert.match(markup, /aria-label="新增考試"/);
  assert.doesNotMatch(markup, />✓</);
});

test("Command Center、收件匣與考試 routes 已由 App 真實 renderer 接線", async () => {
  for (const hash of ["#/inbox", "#/exams", `#/exams/${THING_ID}`]) {
    assert.equal(isKnownHash(hash), true, hash);
  }
  const [app, command] = await Promise.all([
    readFile(new URL("../js/app.js", import.meta.url), "utf8"),
    readFile(new URL("../js/modals/command-center.js", import.meta.url), "utf8"),
  ]);
  assert.match(app, /exams:\s*\(\) => renderExams/);
  assert.match(app, /"exam-detail":\s*\(\) => renderExamDetail/);
  assert.match(app, /inbox:\s*\(\) => renderInbox/);
  assert.match(command, /compositionstart/);
  assert.match(command, /compositionend/);
  assert.doesNotMatch(command, /from\s+["']\.\.\/state\.js/);
});
