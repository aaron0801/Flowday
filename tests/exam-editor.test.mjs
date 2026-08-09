import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildExamEditorPlan,
  examEditorValues,
} from "../js/exams/editor-plan.js";
import { matchRoute } from "../js/route-definitions.js";

const ACCOUNT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COURSE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EXAM_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function idFactory() {
  let cursor = 0;
  return () => {
    cursor += 1;
    return `${cursor.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
  };
}

test("新增考試以單一 transaction plan 寫入 Thing、專屬資料與結構化項目", () => {
  const plan = buildExamEditorPlan({
    accountId: ACCOUNT_ID,
    now: "2026-08-01T09:00:00.000Z",
    generateId: idFactory(),
    values: {
      title: "英文期中考",
      courseId: COURSE_ID,
      date: "2026-08-12",
      time: "10:30",
      priority: "high",
      room: "N302",
      scope: "第一到第三章",
      questionTypes: "選擇題、申論題",
      openBook: false,
      reviewTopics: [{ content: "整理第一章" }, { content: "練習申論題" }],
      packingItems: [{ content: "學生證" }],
    },
  });
  assert.equal(plan.status, "ready");
  assert.equal(plan.operations.filter((item) => item.entityType === "things").length, 1);
  assert.equal(plan.operations.filter((item) => item.entityType === "exam_details").length, 1);
  assert.equal(plan.operations.filter((item) => item.entityType === "item_blocks").length, 3);
  const thing = plan.operations[0].value;
  assert.equal(thing.type, "exam");
  assert.equal(thing.start_date, "2026-08-12");
  assert.equal(thing.start_time, "10:30");
  assert.equal(thing.due_date, null);
  assert.equal(thing.all_day, false);
  const detail = plan.operations.find((item) => item.entityType === "exam_details").value;
  assert.deepEqual(detail.question_types, ["選擇題", "申論題"]);
  assert.deepEqual(detail.allowed_items, ["學生證"]);
  assert.equal(detail.open_book, false);
});

test("編輯考試保留既有 stable id，刪除的攜帶物品產生 Tombstone 操作", () => {
  const record = {
    exam: {
      id: EXAM_ID,
      user_id: ACCOUNT_ID,
      title: "期中考",
      type: "exam",
      status: "planned",
      start_date: "2026-08-10",
      start_time: null,
      all_day: true,
      priority: "high",
      created_at: "2026-07-20T00:00:00.000Z",
      updated_at: "2026-07-20T00:00:00.000Z",
      revision: 3,
      client_mutation_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    },
    detail: {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      user_id: ACCOUNT_ID,
      thing_id: EXAM_ID,
      created_at: "2026-07-20T00:00:00.000Z",
      revision: 2,
    },
    blocks: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        user_id: ACCOUNT_ID,
        thing_id: EXAM_ID,
        block_type: "review-topic",
        content: "第一章",
        completed: true,
        revision: 2,
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        user_id: ACCOUNT_ID,
        thing_id: EXAM_ID,
        block_type: "packing-item",
        content: "計算機",
        completed: false,
        revision: 1,
      },
    ],
    reviewTopics: [],
    packingItems: [],
  };
  const plan = buildExamEditorPlan({
    accountId: ACCOUNT_ID,
    existingRecord: record,
    generateId: idFactory(),
    values: {
      title: "英文期中考",
      date: "2026-08-11",
      reviewTopics: [{ ...record.blocks[0], content: "第一至第三章" }],
      packingItems: [],
    },
  });
  assert.equal(plan.targetThingId, EXAM_ID);
  assert.equal(plan.operations[0].value.revision, 3);
  const topic = plan.operations.find((item) => item.id === record.blocks[0].id);
  assert.equal(topic.action, "upsert");
  assert.equal(topic.value.content, "第一至第三章");
  assert.equal(topic.value.completed, true);
  const removed = plan.operations.find((item) => item.id === record.blocks[1].id);
  assert.equal(removed.action, "delete");
});

test("考試必須有名稱與合法本地日期，不會建立不完整正式資料", () => {
  assert.throws(() => buildExamEditorPlan({
    accountId: ACCOUNT_ID,
    generateId: idFactory(),
    values: { title: "", date: "2026-08-12" },
  }), /考試名稱不可空白/);
  assert.throws(() => buildExamEditorPlan({
    accountId: ACCOUNT_ID,
    generateId: idFactory(),
    values: { title: "期中考", date: "2026-02-30" },
  }), /start_date must use YYYY-MM-DD/);
});

test("考試編輯值與 UI 保留所有專屬欄位並使用安全模板", () => {
  const values = examEditorValues({
    exam: { title: "<script>期中考</script>", priority: "high" },
    detail: { scope: "第一章", question_types: ["申論題"], open_book: true },
    reviewTopics: [{ id: "topic", content: "整理筆記" }],
    packingItems: [{ id: "pack", content: "學生證" }],
  });
  assert.equal(values.title, "<script>期中考</script>");
  assert.deepEqual(values.questionTypes, ["申論題"]);
  const source = readFileSync(new URL("../js/views/exam-editor.js", import.meta.url), "utf8");
  assert.match(source, /examEditorMarkup/);
  assert.match(source, /複習主題/);
  assert.match(source, /攜帶物品/);
  assert.match(source, /html`/);
  assert.doesNotMatch(source, /\.innerHTML\s*=/);
});

test("新增與編輯考試 route 不會被動態詳情 route 吞掉", () => {
  assert.equal(matchRoute("#/exams/new").name, "exam-new");
  assert.equal(matchRoute(`#/exams/${EXAM_ID}/edit`).name, "exam-edit");
  assert.equal(matchRoute(`#/exams/${EXAM_ID}`).name, "exam-detail");
});
