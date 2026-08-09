import test from "node:test";
import assert from "node:assert/strict";

import {
  parseCommandQuery,
  selectCommandResults,
  thingDateForCommandCenter,
} from "../js/command-center/query.js";

const REFERENCE = new Date(2026, 6, 28, 12);
const things = [
  {
    id: "overdue",
    type: "assignment",
    title: "家具模型",
    status: "in-progress",
    due_date: "2026-07-27",
    priority: "high",
    course_id: "course-design",
  },
  {
    id: "today-exam",
    type: "exam",
    title: "英文期中考",
    status: "planned",
    start_date: "2026-07-28",
    start_time: "10:00",
    priority: "critical",
    course_id: "course-english",
  },
  {
    id: "tomorrow-assignment",
    type: "assignment",
    title: "飲料分類簡報",
    status: "not-started",
    due_date: "2026-07-29",
    priority: "normal",
    course_id: "course-english",
  },
  {
    id: "next-week-course",
    type: "course-session",
    title: "家具設計課",
    status: "planned",
    start_date: "2026-08-04",
    priority: "normal",
    course_id: "course-design",
  },
  {
    id: "undated",
    type: "assignment",
    title: "讀書心得",
    status: "not-started",
    due_date: null,
    priority: "low",
  },
  {
    id: "completed-overdue",
    type: "assignment",
    title: "已交報告",
    status: "completed",
    due_date: "2026-07-20",
    priority: "normal",
  },
  {
    id: "deleted",
    type: "exam",
    title: "已刪除考試",
    status: "planned",
    start_date: "2026-07-28",
    deleted_at: "2026-07-27T12:00:00.000Z",
  },
];
const courses = [
  { id: "course-design", name: "家具設計", teacher: "林老師" },
  { id: "course-english", name: "英文", teacher: "陳老師" },
];

test("Command Center 可解析今天、明天、三天內與本週範圍", () => {
  assert.deepEqual(parseCommandQuery("今天", { reference: REFERENCE }).dateRange, {
    kind: "range",
    start: "2026-07-28",
    end: "2026-07-28",
  });
  assert.deepEqual(parseCommandQuery("明天", { reference: REFERENCE }).dateRange, {
    kind: "range",
    start: "2026-07-29",
    end: "2026-07-29",
  });
  assert.equal(
    parseCommandQuery("三天內", { reference: REFERENCE }).dateRange.end,
    "2026-07-30",
  );
  assert.deepEqual(parseCommandQuery("本週", { reference: REFERENCE }).dateRange, {
    kind: "range",
    start: "2026-07-27",
    end: "2026-08-02",
  });
});

test("Command Center 正確處理跨月的下週與本月", () => {
  assert.deepEqual(parseCommandQuery("下週", { reference: REFERENCE }).dateRange, {
    kind: "range",
    start: "2026-08-03",
    end: "2026-08-09",
  });
  assert.deepEqual(parseCommandQuery("本月", { reference: REFERENCE }).dateRange, {
    kind: "range",
    start: "2026-07-01",
    end: "2026-07-31",
  });
});

test("自然語言日期與類型可組合查詢", () => {
  const result = selectCommandResults(things, "今天 考試", {
    courses,
    reference: REFERENCE,
  });
  assert.deepEqual(result.items.map((thing) => thing.id), ["today-exam"]);
  assert.equal(result.items[0], things[1], "selector 應保留 canonical Thing 參照");
  assert.deepEqual(result.query.appliedLabels, ["今天", "考試"]);
});

test("Command Center 會移除查詢口吻，不把「的／幫我找」誤當關鍵字", () => {
  const result = selectCommandResults(things, "幫我找今天的考試", {
    courses,
    reference: REFERENCE,
  });
  assert.deepEqual(result.items.map((thing) => thing.id), ["today-exam"]);

  const recent = selectCommandResults(things, "最近有什麼考試", {
    courses,
    reference: REFERENCE,
  });
  assert.deepEqual(recent.items.map((thing) => thing.id), ["today-exam"]);
});

test("『今天有哪些課』會辨識為課程日期查詢", () => {
  const parsed = parseCommandQuery("今天有哪些課", { reference: REFERENCE });
  assert.equal(parsed.type, "course-session");
  assert.equal(parsed.text, "");
  assert.deepEqual(parsed.dateRange, {
    kind: "range",
    start: "2026-07-28",
    end: "2026-07-28",
  });
});

test("同時出現課程與作業語意時優先保留作業類型", () => {
  const parsed = parseCommandQuery("明天 英文課程作業", { reference: REFERENCE });
  assert.equal(parsed.type, "assignment");
  assert.equal(parsed.text, "英文");
  const result = selectCommandResults(things, parsed, {
    courses,
    reference: REFERENCE,
  });
  assert.deepEqual(result.items.map((thing) => thing.id), ["tomorrow-assignment"]);
});

test("「課程」查詢只回傳 course-session", () => {
  const result = selectCommandResults(things, "課程", {
    courses,
    reference: REFERENCE,
  });
  assert.deepEqual(result.items.map((thing) => thing.id), ["next-week-course"]);
});

test("逾期不包含已完成項目，無日期不會被漏掉", () => {
  const overdue = selectCommandResults(things, "逾期", {
    reference: REFERENCE,
  });
  assert.deepEqual(overdue.items.map((thing) => thing.id), ["overdue"]);

  const undated = selectCommandResults(things, "無日期", {
    reference: REFERENCE,
  });
  assert.deepEqual(undated.items.map((thing) => thing.id), ["undated"]);
});

test("全文搜尋涵蓋課程名稱但不建立正式資料副本", () => {
  const original = structuredClone(things);
  const result = selectCommandResults(things, "英文", {
    courses,
    reference: REFERENCE,
  });
  assert.deepEqual(result.items.map((thing) => thing.id), [
    "today-exam",
    "tomorrow-assignment",
  ]);
  assert.equal(result.items[0], things[1]);
  assert.deepEqual(things, original);

  const colloquial = selectCommandResults(things, "英文課", {
    courses,
    reference: REFERENCE,
  });
  assert.deepEqual(colloquial.items.map((thing) => thing.id), [
    "today-exam",
    "tomorrow-assignment",
  ]);
});

test("全文搜尋可找到 canonical item block 的實體交付內容", () => {
  const result = selectCommandResults(things, "需要帶實體作品的事情", {
    courses,
    reference: REFERENCE,
    itemBlocks: [{
      id: "block-physical",
      thing_id: "tomorrow-assignment",
      block_type: "deliverable",
      content: "實體作品",
    }],
  });
  assert.deepEqual(result.items.map((thing) => thing.id), ["tomorrow-assignment"]);
});

test("考試使用開始日期、作業使用截止日期", () => {
  assert.equal(thingDateForCommandCenter(things[1]), "2026-07-28");
  assert.equal(thingDateForCommandCenter(things[2]), "2026-07-29");
});

test("空結果提供可理解原因且刪除項目永不出現", () => {
  const result = selectCommandResults(things, "不存在的內容", {
    courses,
    reference: REFERENCE,
  });
  assert.equal(result.total, 0);
  assert.equal(result.emptyReason, "沒有符合這個查詢的內容");
  assert.equal(result.items.some((thing) => thing.id === "deleted"), false);
});

test("limit 只限制回傳數量，不扭曲符合結果總數", () => {
  const result = selectCommandResults(things, "", {
    courses,
    reference: REFERENCE,
    limit: 2,
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.total, 6);
});
