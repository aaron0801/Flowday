import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { parseAssignmentText } from "../js/parser/assignment-parser.js";
import { applyParserPersonalization } from "../js/parser/personalization.js";
import {
  configureDatePreferences,
  currentDatePreferences,
  formatLocalDate,
  greeting,
  localDateKey,
} from "../js/utils/date.js";

test("課程別名只在 Parser 外圍連結既有課程且保留來源文字", () => {
  const source = "視傳下週五前要交期末提案";
  const courses = [{ id: "course-design", name: "視覺傳達設計" }];
  const parsed = applyParserPersonalization(parseAssignmentText(source, {
    reference: new Date(2026, 6, 27, 12),
    courses,
  }), source, {
    courses,
    courseAliases: [{ alias: "視傳", courseId: "course-design" }],
  });
  assert.equal(parsed.assignments[0].courseCandidate.value, "course-design");
  assert.equal(parsed.assignments[0].courseCandidate.label, "視覺傳達設計");
  assert.equal(parsed.assignments[0].courseCandidate.sourceText, "視傳");
  assert.equal(parsed.assignments[0].courseCandidate.needsConfirmation, false);
  assert.equal(parsed.assignments[0].warnings.some((warning) => warning.code === "missing-course"), false);
});

test("Parser 個人規則只新增確認提示，不直接改寫解析項目", () => {
  const source = "英文課要做期末提案簡報";
  const base = parseAssignmentText(source, { courses: [{ id: "english", name: "英文" }] });
  const parsed = applyParserPersonalization(base, source, {
    courses: [{ id: "english", name: "英文" }],
    parserPersonalRules: [{ trigger: "期末提案", instruction: "確認是否需要紙本展板" }],
  });
  assert.deepEqual(parsed.assignments[0].tasks, base.assignments[0].tasks);
  assert.deepEqual(parsed.assignments[0].deliverables, base.assignments[0].deliverables);
  assert.equal(parsed.warnings.some((warning) => warning.message === "你的確認提醒：確認是否需要紙本展板"), true);
});

test("時區設定會影響 Date 型別的本地日期鍵但不改寫既有日期字串", () => {
  configureDatePreferences({ timeZone: "Asia/Taipei", dateFormat: "iso" });
  const instant = new Date("2026-07-30T17:00:00.000Z");
  assert.equal(localDateKey(instant), "2026-07-31");
  assert.equal(localDateKey("2026-07-30T23:59"), "2026-07-30");
  assert.equal(formatLocalDate("2026-07-30"), "2026-07-30");
  assert.equal(greeting(new Date("2026-07-30T23:30:00.000Z")), "早安");
  assert.deepEqual(currentDatePreferences(), { timeZone: "Asia/Taipei", dateFormat: "iso" });
  configureDatePreferences({ timeZone: "system", dateFormat: "month-day" });
});

test("設定 UI、首頁模組與快速新增截止時間均接上 durable preference", async () => {
  const [settings, home, form, theme, css, worker] = await Promise.all([
    readFile(new URL("../js/views/settings-sections.js", import.meta.url), "utf8"),
    readFile(new URL("../js/views/home.js", import.meta.url), "utf8"),
    readFile(new URL("../js/modals/assignment-form.js", import.meta.url), "utf8"),
    readFile(new URL("../js/utils/theme.js", import.meta.url), "utf8"),
    readFile(new URL("../css/base.css", import.meta.url), "utf8"),
    readFile(new URL("../service-worker.js", import.meta.url), "utf8"),
  ]);
  for (const field of [
    "fontSize",
    "reduceMotion",
    "timeZone",
    "dateFormat",
    "weekStart",
    "defaultDeadline",
    "courseColorMode",
    "courseAliases",
    "parserPersonalRules",
    "summaryNotifications",
  ]) assert.match(settings, new RegExp(field));
  assert.match(home, /preferences\.homeModules/);
  assert.match(form, /preferences\.defaultDeadline/);
  assert.match(theme, /data(?:set)?\.reduceMotion|dataset\.reduceMotion/);
  assert.match(css, /data-reduce-motion="true"/);
  assert.match(worker, /\.\/js\/parser\/personalization\.js/);
});
