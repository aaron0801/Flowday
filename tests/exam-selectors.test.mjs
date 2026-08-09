import test from "node:test";
import assert from "node:assert/strict";

import {
  buildExamReviewPlan,
  selectExamRecord,
  selectUpcomingExams,
} from "../js/exams/selectors.js";

const EXAM_ID = "11111111-1111-4111-8111-111111111111";
const REFERENCE = new Date(2026, 6, 28, 12);
const exam = {
  id: EXAM_ID,
  type: "exam",
  title: "英文期中考",
  status: "planned",
  start_date: "2026-08-01",
  start_time: "10:00",
  course_id: "course-english",
};
const detail = {
  id: "detail-1",
  thing_id: EXAM_ID,
  scope: "第一到第三章",
  question_types: ["選擇題"],
  review_progress: 20,
};
const topics = [
  {
    id: "topic-2",
    thing_id: EXAM_ID,
    block_type: "review-topic",
    content: "第二章",
    completed: false,
    sort_order: 2,
  },
  {
    id: "topic-1",
    thing_id: EXAM_ID,
    block_type: "review-topic",
    content: "第一章",
    completed: true,
    sort_order: 1,
  },
  {
    id: "packing-1",
    thing_id: EXAM_ID,
    block_type: "packing-item",
    content: "計算機",
    completed: false,
    sort_order: 3,
  },
  {
    id: "topic-3",
    thing_id: EXAM_ID,
    block_type: "review-topic",
    content: "第三章",
    completed: false,
    sort_order: 3,
  },
];

test("exam detail selector 組合正式資料但保留來源參照", () => {
  const record = selectExamRecord({
    things: [exam],
    examDetails: [detail],
    itemBlocks: topics,
    courses: [{ id: "course-english", name: "英文" }],
  }, EXAM_ID);
  assert.equal(record.exam, exam);
  assert.equal(record.detail, detail);
  assert.equal(record.course.name, "英文");
  assert.deepEqual(record.reviewTopics.map((topic) => topic.id), [
    "topic-1",
    "topic-2",
    "topic-3",
  ]);
  assert.equal(record.reviewTopics[0], topics[1]);
  assert.deepEqual(record.packingItems.map((item) => item.id), ["packing-1"]);
});

test("找不到或已刪除 exam 時不產生假 detail", () => {
  assert.equal(selectExamRecord({ things: [] }, EXAM_ID), null);
  assert.equal(selectExamRecord({
    things: [{ ...exam, deleted_at: "2026-07-28T00:00:00.000Z" }],
  }, EXAM_ID), null);
});

test("review plan 依日期分配未完成主題並計算正式進度", () => {
  const record = selectExamRecord({
    things: [exam],
    examDetails: [detail],
    itemBlocks: topics,
  }, EXAM_ID);
  const plan = buildExamReviewPlan(record, { reference: REFERENCE });
  assert.equal(plan.daysUntilExam, 4);
  assert.equal(plan.progress, 33);
  assert.equal(plan.completedCount, 1);
  assert.equal(plan.remainingCount, 2);
  assert.deepEqual(plan.days.map((day) => day.date), [
    "2026-07-28",
    "2026-07-29",
    "2026-07-30",
    "2026-07-31",
    "2026-08-01",
  ]);
  assert.equal(plan.days[0].topics[0].topic, topics[0]);
  assert.equal(plan.days[1].topics[0].topic, topics[3]);
});

test("沒有 review topic 時可使用 exam detail 的既有進度", () => {
  const record = selectExamRecord({
    things: [exam],
    examDetails: [detail],
  }, EXAM_ID);
  const plan = buildExamReviewPlan(record, { reference: REFERENCE });
  assert.equal(plan.progress, 20);
  assert.equal(plan.totalTopics, 0);
});

test("未設定日期時明確標記 needsDate 且不虛構複習日期", () => {
  const record = selectExamRecord({
    things: [{ ...exam, start_date: null }],
    itemBlocks: topics,
  }, EXAM_ID);
  const plan = buildExamReviewPlan(record, { reference: REFERENCE });
  assert.equal(plan.needsDate, true);
  assert.equal(plan.daysUntilExam, null);
  assert.deepEqual(plan.days, []);
});

test("已過期考試不建立虛構的未來複習安排", () => {
  const record = selectExamRecord({
    things: [{ ...exam, start_date: "2026-07-27" }],
    itemBlocks: topics,
  }, EXAM_ID);
  const plan = buildExamReviewPlan(record, { reference: REFERENCE });
  assert.equal(plan.isPast, true);
  assert.deepEqual(plan.days, []);
});

test("upcoming exams 排除完成與刪除項目，無日期排最後", () => {
  const undated = { ...exam, id: "undated", title: "未定期小考", start_date: null };
  const result = selectUpcomingExams([
    undated,
    { ...exam, id: "later", start_date: "2026-08-03" },
    exam,
    { ...exam, id: "completed", status: "completed", completed_at: "2026-07-28T12:00:00Z" },
    { ...exam, id: "deleted", deleted_at: "2026-07-28T12:00:00Z" },
  ], { reference: REFERENCE });
  assert.deepEqual(result.map((item) => item.id), [EXAM_ID, "later", "undated"]);
});
