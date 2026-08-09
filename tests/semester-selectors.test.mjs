import test from "node:test";
import assert from "node:assert/strict";

import {
  searchSemesterHistory,
  selectCurrentSemester,
  selectCurrentSemesterData,
  selectSemesterData,
  selectSemesterSummaries,
} from "../js/semesters/selectors.js";

const CURRENT = "11111111-1111-4111-8111-111111111111";
const DRAFT = "22222222-2222-4222-8222-222222222222";
const ARCHIVED = "66666666-6666-4666-8666-666666666666";
const COURSE_CURRENT = "33333333-3333-4333-8333-333333333333";
const COURSE_ARCHIVED = "44444444-4444-4444-8444-444444444444";

function snapshot() {
  return {
    semesters: [
      { id: CURRENT, name: "115-1", start_date: "2026-09-07", end_date: "2027-01-17", is_active: true },
      { id: DRAFT, name: "116-1 草稿", start_date: "2027-09-06", end_date: "2028-01-16", is_active: false, archived_at: null },
      { id: ARCHIVED, name: "114-2", start_date: "2026-02-16", end_date: "2026-06-28", is_active: false, archived_at: "2026-07-01T00:00:00.000Z" },
      { id: "deleted", name: "已刪除", start_date: "2025-01-01", end_date: "2025-02-01", is_active: false, deleted_at: "2026-01-01T00:00:00Z" },
    ],
    courses: [
      { id: COURSE_CURRENT, semester_id: CURRENT, name: "視覺設計", teacher: "林老師" },
      { id: COURSE_ARCHIVED, semester_id: ARCHIVED, name: "攝影史", teacher: "陳老師" },
    ],
    course_schedule_rules: [
      { id: "r-current", semester_id: CURRENT, course_id: COURSE_CURRENT },
      { id: "r-old", semester_id: ARCHIVED, course_id: COURSE_ARCHIVED },
    ],
    things: [
      { id: "a-current", semester_id: CURRENT, course_id: COURSE_CURRENT, title: "海報", status: "in-progress" },
      { id: "a-completed", semester_id: CURRENT, course_id: COURSE_CURRENT, title: "草圖", status: "completed" },
      { id: "a-old", semester_id: ARCHIVED, course_id: COURSE_ARCHIVED, title: "期末攝影", status: "completed" },
    ],
  };
}

test("首頁 selector 只回傳目前學期且預設排除完成項目", () => {
  const data = selectCurrentSemesterData(snapshot(), { date: "2026-10-01" });
  assert.equal(data.semester.id, CURRENT);
  assert.deepEqual(data.courses.map((row) => row.id), [COURSE_CURRENT]);
  assert.deepEqual(data.things.map((row) => row.id), ["a-current"]);
  assert.equal(data.rules.length, 1);
});

test("草稿與封存不會出現在預設目前列表，但歷史搜尋仍分別找得到", () => {
  const summaries = selectSemesterSummaries(snapshot());
  assert.deepEqual(summaries.map((row) => row.id), [CURRENT]);
  assert.equal(selectSemesterData(snapshot(), ARCHIVED).semester, null);
  const archivedHistory = searchSemesterHistory(snapshot(), "攝影史");
  assert.equal(archivedHistory.length, 1);
  assert.equal(archivedHistory[0].id, ARCHIVED);
  assert.equal(archivedHistory[0].status, "archived");
  assert.equal(archivedHistory[0].courseCount, 1);
  const draftHistory = searchSemesterHistory(snapshot(), "草稿");
  assert.equal(draftHistory.length, 1);
  assert.equal(draftHistory[0].id, DRAFT);
  assert.equal(draftHistory[0].status, "draft");
  assert.deepEqual(
    new Set(searchSemesterHistory(snapshot()).map((row) => row.status)),
    new Set(["draft", "archived"]),
  );
});

test("草稿與封存資料必須用各自的 opt-in 才能讀取", () => {
  assert.equal(selectSemesterData(snapshot(), DRAFT, { includeArchived: true }).semester, null);
  assert.equal(selectSemesterData(snapshot(), ARCHIVED, { includeDraft: true }).semester, null);
  const draft = selectSemesterData(snapshot(), DRAFT, { includeDraft: true });
  assert.equal(draft.semester.id, DRAFT);
  const data = selectSemesterData(snapshot(), ARCHIVED, { includeArchived: true });
  assert.equal(data.semester.id, ARCHIVED);
  assert.deepEqual(data.things.map((row) => row.id), ["a-old"]);
});

test("多筆 active 時以涵蓋參考日的學期優先，排序結果固定", () => {
  const source = snapshot();
  source.semesters.push({
    id: "55555555-5555-4555-8555-555555555555",
    name: "116-1",
    start_date: "2027-09-01",
    end_date: "2028-01-20",
    is_active: true,
  });
  assert.equal(selectCurrentSemester(source, { date: "2026-12-01" }).id, CURRENT);
});
