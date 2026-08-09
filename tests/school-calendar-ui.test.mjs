import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  groupSchoolCalendarEvents,
  monthCalendarMatrix,
} from "../js/school-calendar/selectors.js";
import { isKnownHash, REQUIRED_ROUTE_NAMES } from "../js/route-definitions.js";

const root = new URL("../", import.meta.url);

test("校務行事曆主 route 已註冊", () => {
  assert.equal(isKnownHash("#/school-calendar"), true);
  assert.equal(REQUIRED_ROUTE_NAMES.includes("school-calendar"), true);
});

test("校務行事曆不獨占底部導覽，v0.4 維持五個主要入口", async () => {
  const html = await readFile(new URL("index.html", root), "utf8");
  assert.equal((html.match(/class="nav-item/g) ?? []).length, 5);
  assert.doesNotMatch(html, /data-route="school-calendar"/);
});

test("校務行事曆頁使用可讀按鈕與 VoiceOver 日期名稱", async () => {
  const view = await readFile(new URL("js/views/school-calendar.js", root), "utf8");
  assert.match(view, /aria-label="搜尋校務事件"/);
  assert.match(view, /aria-label="上一個月"/);
  assert.match(view, /schoolEventDateLabel\(event, \{ includeYear: true \}\)/);
  assert.match(view, /加入 Apple 行事曆/);
});

test("375px 版面使用 min-width 0、獨立橫向篩選與 44px 觸控", async () => {
  const css = [
    await readFile(new URL("css/tokens.css", root), "utf8"),
    await readFile(new URL("css/pages.css", root), "utf8"),
    await readFile(new URL("css/responsive.css", root), "utf8"),
  ].join("\n");
  assert.match(css, /--touch-target:\s*2\.75rem/);
  assert.match(css, /\.school-calendar-page[\s\S]*overflow-x:\s*clip/);
  assert.match(css, /\.school-calendar-filter-scroll[\s\S]*overflow-x:\s*auto/);
  assert.match(css, /\.school-month-grid[\s\S]*repeat\(7,\s*minmax\(0,\s*1fr\)\)/);
});

test("月曆模式正確處理跨月事件", () => {
  const days = monthCalendarMatrix("2026-09", [{
    startDate: "2026-08-27",
    endDate: "2026-09-01",
  }]);
  assert.equal(days.find((day) => day?.date === "2026-09-01").events.length, 1);
  assert.equal(days.find((day) => day?.date === "2026-09-02").events.length, 0);
});

test("列表模式依今天、本週、本月與稍後分組", () => {
  const groups = groupSchoolCalendarEvents([
    { id: "today", startDate: "2026-07-25", endDate: "2026-07-25" },
    { id: "week", startDate: "2026-07-26", endDate: "2026-07-26" },
    { id: "month", startDate: "2026-07-30", endDate: "2026-07-30" },
    { id: "later", startDate: "2026-08-01", endDate: "2026-08-01" },
  ], new Date(2026, 6, 25, 12));
  assert.deepEqual(groups.map((group) => group.label), ["今天", "本週", "本月", "稍後"]);
});

test("Service Worker App Shell 包含校務頁與靜態官方資料", async () => {
  const worker = await readFile(new URL("service-worker.js", root), "utf8");
  for (const path of [
    "./js/views/school-calendar.js",
    "./js/school-calendar/store.js",
    "./js/school-calendar/ics.js",
    "./data/school-calendars/stust-115.json",
  ]) {
    assert.match(worker, new RegExp(path.replace(/[./-]/g, "\\$&")));
  }
});

test("100、300、1000 筆事件 selector 維持線性可用", () => {
  for (const count of [100, 300, 1000]) {
    const events = Array.from({ length: count }, (_, index) => ({
      id: `event-${index}`,
      startDate: `2026-08-${String((index % 28) + 1).padStart(2, "0")}`,
      endDate: `2026-08-${String((index % 28) + 1).padStart(2, "0")}`,
    }));
    const startedAt = performance.now();
    const groups = groupSchoolCalendarEvents(events, new Date(2026, 6, 25, 12));
    const month = monthCalendarMatrix("2026-08", events);
    const elapsed = performance.now() - startedAt;
    assert.equal(groups.reduce((sum, group) => sum + group.events.length, 0), count);
    assert.equal(month.filter(Boolean).length, 31);
    assert.equal(elapsed < 250, true, `${count} 筆耗時 ${elapsed.toFixed(1)}ms`);
  }
});
