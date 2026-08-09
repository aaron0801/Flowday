import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("作業頁提供可操作的批次入口且不把選取塞進卡片事件", async () => {
  const source = await read("../js/views/assignments.js");
  assert.match(source, /data-action="batch-assignments"/);
  assert.match(source, /openBatchAssignmentActions/);
  assert.match(source, /assignments: selectAssignmentList\(\)\.assignments/);
  assert.match(source, /state\.assignments\.length[\s\S]*data-action="batch-assignments"/);
  assert.match(source, /qs\("\[data-action='batch-assignments'\]", root\)\?\.addEventListener/);
});

test("單筆與批次操作共用 canonical assignment action service", async () => {
  const source = await read("../js/modals/assignment-actions.js");
  assert.match(source, /executeAssignmentAction\(repository\(\)/);
  assert.match(source, /action: "postpone"/);
  assert.match(source, /action: "set-priority"/);
  assert.match(source, /action: "trash"/);
  assert.match(source, /data-domain-action="copy"/);
  assert.match(source, /data-ui-action="history"/);
  assert.match(source, /buildAssignmentShareText/);
  assert.match(source, /pendingDeliverables/);
  assert.match(source, /仍有 \$\{summary\.itemCount\} 項交付內容未完成/);
  assert.match(source, /allowIncompleteDeliverables: true/);
  assert.doesNotMatch(source, /innerHTML\s*=/);
});

test("本週快速操作委派至同一個 durable action service", async () => {
  const modal = await read("../js/modals/assignment-actions.js");
  const week = await read("../js/views/week.js");
  const app = await read("../js/app.js");
  assert.match(modal, /export function openAssignmentQuickAction/);
  assert.match(modal, /action === "add-today"[\s\S]*runAssignmentAction/);
  assert.match(modal, /action === "postpone"[\s\S]*openPostponeSheet/);
  assert.match(modal, /action === "complete"[\s\S]*incompleteDeliverySummary/);
  assert.match(week, /data-week-item-action="add-today"/);
  assert.match(week, /data-week-item-action="postpone"/);
  assert.match(week, /data-week-item-action="complete"/);
  assert.match(app, /openAssignmentQuickAction/);
  assert.doesNotMatch(week, /repository\.mutate|localStorage|indexedDB/);
});

test("作業詳情選單委派至共用進階操作而非保留第二套刪除流程", async () => {
  const source = await read("../js/views/assignment-detail.js");
  assert.match(source, /openAssignmentActions/);
  assert.doesNotMatch(source, /function confirmDeleteAssignment/);
  assert.doesNotMatch(source, /deleteAssignment,/);
});

test("批次選取、歷史與分享預覽符合手機觸控與安全寬度", async () => {
  const css = await read("../css/pages.css");
  assert.match(css, /\.batch-assignment-row[\s\S]*min-height: 3\.75rem/);
  assert.match(css, /grid-template-columns: var\(--touch-target\) minmax\(0, 1fr\)/);
  assert.match(css, /\.share-preview-text[\s\S]*width: 100%/);
  assert.match(css, /@media \(max-width: 21\.25rem\)/);
});
