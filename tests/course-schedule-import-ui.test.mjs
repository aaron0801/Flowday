import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

globalThis.window ??= {
  location: { hash: "#/courses/course-1/schedule", href: "http://localhost/#/courses/course-1/schedule" },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.history ??= { state: null };

const {
  courseImportInputMarkup,
  courseImportPreviewMarkup,
} = await import("../js/modals/course-schedule-import.js");

test("課表匯入輸入介面支援檔案與貼上，Excel 提供真實替代流程", () => {
  const markup = courseImportInputMarkup({
    course: { id: "course-1", name: "視覺設計" },
    semesters: [{ id: "semester-1", name: "115-1" }],
    format: "csv",
  });
  assert.match(markup, /type="file"/);
  assert.match(markup, /data-course-import-source/);
  assert.match(markup, /CSV／TSV／ICS/);
  assert.match(markup, /CSV UTF-8/);
  assert.match(markup, /ICS 預設學期/);
  assert.match(markup, /maxlength="500000"/);
});

test("匯入預覽顯示新增、更新、重複與錯誤並安全跳脫來源內容", () => {
  const markup = courseImportPreviewMarkup({
    status: "partial",
    format: "csv",
    transactionPlan: { status: "ready", operations: [{}] },
    counts: { ready: 1, updates: 1, duplicates: 1, errors: 1 },
    issues: [],
    rows: [{
      rowNumber: 2,
      status: "error",
      sourceText: '<img src=x onerror="alert(1)">',
      entities: [],
      issues: [{ message: "結束時間必須晚於開始時間" }],
    }],
  });
  assert.match(markup, /新增/);
  assert.match(markup, /將更新|更新/);
  assert.match(markup, /已存在/);
  assert.match(markup, /需要修正/);
  assert.match(markup, /部分列需要修正/);
  assert.doesNotMatch(markup, /<img src=x/);
  assert.match(markup, /&lt;img/);
});

test("課表匯入只有預覽確認後才呼叫單一 transaction plan", async () => {
  const source = await readFile(new URL("../js/modals/course-schedule-import.js", import.meta.url), "utf8");
  assert.match(source, /previewCourseScheduleImport/);
  assert.match(source, /executeTransactionPlan\(repository, state\.preview\.transactionPlan\)/);
  assert.match(source, /openConfirm\(/);
  assert.match(source, /runOperation\(/);
  assert.match(source, /state\.pending/);
  assert.match(source, /refreshStalePreview/);
  assert.doesNotMatch(source, /repository\.mutate\(/);
});

test("課表設定頁提供可存取匯入入口且不建立新 route", async () => {
  const source = await readFile(new URL("../js/views/course-schedule.js", import.meta.url), "utf8");
  assert.match(source, /data-schedule-import/);
  assert.match(source, /openCourseScheduleImport/);
  assert.match(source, /匯入 CSV／TSV／ICS 課表/);
});

test("匯入 Sheet 在 375px 回退、觸控與來源文字換行均安全", async () => {
  const css = await readFile(new URL("../css/agenda.css", import.meta.url), "utf8");
  assert.match(css, /course-schedule-import-sheet/);
  assert.match(css, /var\(--touch-target\)/);
  assert.match(css, /max-width: 23\.4375rem/);
  assert.match(css, /safe-area-inset-bottom|sheet-footer/);
  assert.match(css, /overflow-wrap: anywhere/);
});
