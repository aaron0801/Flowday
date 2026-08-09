import test from "node:test";
import assert from "node:assert/strict";

import { MAX_SOURCE_LENGTH } from "../js/parser/parser-version.js";
import { createQuickAddPreview } from "../js/quick-add/preview.js";

const REFERENCE = new Date(2026, 6, 28, 12);
const NOW = "2026-07-28T12:00:00.000Z";

function preview(text, options = {}) {
  return createQuickAddPreview(text, {
    reference: REFERENCE,
    now: NOW,
    courses: [
      { id: "course-english", name: "英文" },
      { id: "course-design", name: "家具設計" },
    ],
    ...options,
  });
}

test("Quick Add 直接復用既有 Parser 並產生可編輯作業預覽", () => {
  const result = preview("英文課明天前完成飲料分類簡報");
  assert.equal(result.targetType, "assignment");
  assert.equal(result.operation, "create");
  assert.equal(result.disposition, "review");
  assert.equal(result.canConfirm, true);
  assert.equal(result.editable.date, "2026-07-29");
  assert.equal(result.draftThing.type, "draft");
  assert.equal(result.draftThing.source, "quick-add");
  assert.equal(result.parsed.parserVersion.length > 0, true);
});

test("考試與提醒只做薄層類型協調，日期仍由現有 Parser 日期工具提供", () => {
  const exam = preview("家具設計期中考 8/3 上午 10:00");
  assert.equal(exam.targetType, "exam");
  assert.equal(exam.editable.date, "2026-08-03");
  assert.equal(exam.editable.time, "10:00");
  assert.equal(exam.draftThing.start_date, "2026-08-03");

  const reminder = preview("提醒我明天記得帶模型");
  assert.equal(reminder.targetType, "reminder");
  assert.equal(reminder.editable.date, "2026-07-29");
});

test("空白與資訊不足內容留在 inbox，不會直接建立正式 Thing", () => {
  const empty = preview("");
  assert.equal(empty.disposition, "empty");
  assert.equal(empty.canConfirm, false);
  assert.equal(empty.draftThing.type, "inbox-item");

  const unknown = preview("大家辛苦了");
  assert.equal(unknown.disposition, "inbox");
  assert.equal(unknown.canConfirm, false);
  assert.equal(unknown.draftThing.type, "inbox-item");

  const undatedExam = preview("英文期中考範圍第一到第三章");
  assert.equal(undatedExam.targetType, "exam");
  assert.equal(undatedExam.disposition, "inbox");
  assert.equal(undatedExam.canConfirm, false);
});

test("多份作業與多日期必須確認，不直接寫入", () => {
  const multiple = preview("本週交英文簡報，下週交口說錄音，月底前交期末心得。");
  assert.equal(multiple.disposition, "inbox");
  assert.equal(multiple.canConfirm, false);
  assert.equal(
    multiple.warnings.some((warning) => warning.code === "quick-add-multiple-items"),
    true,
  );

  const dates = preview("7/30 公布題目，8/3 前繳交期中報告");
  assert.equal(dates.disposition, "inbox");
  assert.equal(dates.canConfirm, false);
});

test("更新／延期必須先比對既有作業，找不到時留在 inbox", () => {
  const noMatch = preview("飲料分類簡報延期到 8/5");
  assert.equal(noMatch.operation, "postpone");
  assert.equal(noMatch.disposition, "inbox");
  assert.equal(
    noMatch.warnings.some((warning) =>
      warning.code === "quick-add-existing-selection-required"),
    true,
  );
});

test("相同輸入重試不會產生不同 preview id", () => {
  const first = preview("英文課明天前完成飲料分類簡報");
  const second = preview("英文課明天前完成飲料分類簡報");
  assert.equal(first.id, second.id);
  assert.equal(first.draftThing.id, second.draftThing.id);
  assert.equal(
    first.draftThing.client_mutation_id,
    second.draftThing.client_mutation_id,
  );
});

test("建立預覽不修改既有作業資料", () => {
  const assignments = [{
    id: "existing-1",
    title: "飲料分類簡報",
    courseId: "course-english",
    status: "進行中",
  }];
  const original = structuredClone(assignments);
  preview("飲料分類簡報延期到 8/5", { assignments });
  assert.deepEqual(assignments, original);
});

test("超過 Parser 上限的內容保留既有截斷警告", () => {
  const result = preview(
    `英文作業 ${"補充內容".repeat(Math.ceil(MAX_SOURCE_LENGTH / 4) + 100)}`,
  );
  assert.equal(result.parsed.truncated, true);
  assert.equal(
    result.warnings.some((warning) => warning.code === "source-truncated"),
    true,
  );
  assert.equal(result.draftThing.source_text.length <= MAX_SOURCE_LENGTH, true);
});

test("Quick Add 會辨識可編輯的課程、時長與優先程度", () => {
  const result = preview("家具設計課週五交模型，約兩小時，重要");
  assert.equal(result.editable.courseId, "course-design");
  assert.equal(result.editable.priority, "high");
  assert.equal(result.editable.estimatedMinutes, 120);

  const numeric = preview("家具設計課週五交模型，2 小時，高優先");
  assert.equal(numeric.editable.courseId, "course-design");
  assert.equal(numeric.editable.estimatedMinutes, 120);
  assert.equal(numeric.editable.priority, "high");
});

test("Quick Add 日期開頭的小考仍可建立可編輯預覽", () => {
  const result = preview("下週三英文小考");
  assert.equal(result.targetType, "exam");
  assert.equal(result.operation, "create");
  assert.equal(result.disposition, "review");
  assert.equal(result.canConfirm, true);
  assert.equal(result.editable.title, "英文小考");
  assert.equal(result.editable.courseId, "course-english");
  assert.equal(result.editable.date, "2026-08-05");
});

test("Quick Add 中文時長只接受可明確換算的數字", () => {
  assert.equal(preview("英文作業明天交，半小時").editable.estimatedMinutes, 30);
  assert.equal(preview("英文作業明天交，一個半小時").editable.estimatedMinutes, 90);
  assert.equal(preview("英文作業明天交，二十分鐘").editable.estimatedMinutes, 20);
  assert.equal(preview("英文作業明天交，晚點處理").editable.estimatedMinutes, null);
});
