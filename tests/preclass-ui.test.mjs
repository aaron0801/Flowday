import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

globalThis.window ??= {
  location: { hash: "#/", href: "http://localhost/#/" },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.history ??= { state: null };

const { preclassCardMarkup } = await import("../js/views/home.js");

function preclass(overrides = {}) {
  return {
    courseId: "10000000-0000-4000-8000-000000000001",
    courseName: "視覺傳達設計",
    courseColor: "blue",
    teacher: "王老師",
    date: "2026-08-03",
    startTime: "09:00",
    endTime: "11:00",
    room: "T0101",
    onlineUrl: "https://example.edu/class",
    changed: true,
    carryItems: [{
      id: "carry-1",
      sourceItemId: "carry-1",
      content: "電腦與充電器",
      completed: false,
    }],
    assignments: [{
      id: "assignment-1",
      title: "品牌草圖",
      remainingTaskCount: 2,
    }],
    ...overrides,
  };
}

test("首頁課前卡片顯示課程、時間、老師、教室、作業與當次攜帶清單", () => {
  const markup = preclassCardMarkup(preclass());
  assert.match(markup, /下一堂課/);
  assert.match(markup, /視覺傳達設計/);
  assert.match(markup, /09:00－11:00/);
  assert.match(markup, /王老師/);
  assert.match(markup, /T0101/);
  assert.match(markup, /本次有異動/);
  assert.match(markup, /data-preclass-carry="carry-1"/);
  assert.match(markup, /品牌草圖/);
  assert.match(markup, /開啟課程網址/);
});

test("課前卡片拒絕不安全網址並跳脫使用者文字", () => {
  const markup = preclassCardMarkup(preclass({
    courseName: '<img src=x onerror="alert(1)">',
    onlineUrl: "javascript:alert(1)",
    carryItems: [{ id: "x", sourceItemId: "x", content: "<script>bad()</script>", completed: false }],
  }));
  assert.doesNotMatch(markup, /<img src=x|<script>|javascript:/);
  assert.match(markup, /&lt;img src=x/);
  assert.match(markup, /&lt;script&gt;bad/);
  assert.doesNotMatch(markup, /開啟課程網址/);
});

test("課程詳情固定攜帶清單與安全刪除流程都使用中央 durable service", async () => {
  const source = await readFile(new URL("../js/views/course-detail.js", import.meta.url), "utf8");
  assert.match(source, /createPreclassService/);
  assert.match(source, /saveCourseCarryItem/);
  assert.match(source, /setCarryCompleted|完成狀態只套用當次上課/);
  assert.match(source, /preserveRelated:\s*true/);
  assert.match(source, /保留內容並刪除課程/);
  assert.doesNotMatch(source, /請先移動或刪除作業/);
});

test("課前與固定攜帶 UI 使用 44px token 且不建立水平溢位", async () => {
  const css = await readFile(new URL("../css/pages.css", import.meta.url), "utf8");
  assert.match(css, /\.home-preclass-check-row[\s\S]*min-height:\s*var\(--touch-target\)/);
  assert.match(css, /\.course-carry-row[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\) var\(--touch-target\)/);
  assert.doesNotMatch(css, /\.home-preclass[^}]*transition:\s*all/);
});
