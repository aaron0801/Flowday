import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { matchRoute, REQUIRED_ROUTE_NAMES } from "../js/route-definitions.js";

globalThis.window ??= {
  location: { hash: "#/semesters", href: "http://localhost/#/semesters" },
  addEventListener() {},
  removeEventListener() {},
  sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
};
globalThis.history ??= { state: null };

const { semesterManagementMarkup } = await import("../js/views/semesters.js");

const current = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "116-1<script>",
  start_date: "2027-09-06",
  end_date: "2028-01-16",
  is_active: true,
  archived_at: null,
  status: "current",
  courseCount: 5,
  scheduleRuleCount: 7,
};

const archived = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "115-2",
  start_date: "2027-02-22",
  end_date: "2027-06-27",
  is_active: false,
  archived_at: "2027-07-01T00:00:00.000Z",
  status: "archived",
  courseCount: 4,
  scheduleRuleCount: 6,
};

const draft = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "116-2 草稿",
  start_date: "2028-02-21",
  end_date: "2028-06-25",
  is_active: false,
  archived_at: null,
  status: "draft",
  courseCount: 3,
  scheduleRuleCount: 5,
};

test("學期管理 route 註冊為更多子功能", () => {
  assert.deepEqual(matchRoute("#/semesters"), {
    name: "semesters",
    id: null,
    hash: "#/semesters",
  });
  assert.equal(REQUIRED_ROUTE_NAMES.includes("semesters"), true);
});

test("學期頁分開目前、草稿與封存狀態並提供完整操作名稱", () => {
  const markup = semesterManagementMarkup({ current, drafts: [draft], archived: [archived] });
  assert.match(markup, /目前學期/);
  assert.match(markup, /id="semester-drafts-heading">草稿/);
  assert.match(markup, /id="semester-archived-heading">已封存/);
  assert.match(markup, /尚未啟用/);
  assert.match(markup, /封存不會刪除課程、課表或歷史資料/);
  assert.match(markup, /設為目前/);
  assert.match(markup, /複製課程/);
  assert.match(markup, /搜尋草稿、封存學期、課程或老師/);
  assert.match(markup, /aria-label="將 115-2 恢復為目前學期"/);
  assert.match(markup, /aria-label="將 116-2 草稿 設為目前學期"/);
  assert.doesNotMatch(markup, /<script>/);
  assert.match(markup, /116-1&lt;script&gt;/);
});

test("尚無目前學期與搜尋無結果都有友善狀態", () => {
  const empty = semesterManagementMarkup({ current: null, drafts: [], archived: [], query: "" });
  assert.match(empty, /尚未設定目前學期/);
  assert.match(empty, /目前沒有學期草稿/);
  assert.match(empty, /還沒有已封存學期/);
  const search = semesterManagementMarkup({ current, drafts: [], archived: [], query: "不存在" });
  assert.match(search, /找不到符合「不存在」的草稿/);
  assert.match(search, /找不到符合「不存在」的已封存學期/);
  assert.match(search, /改用學期名稱、課程或老師搜尋/);
  const unavailable = semesterManagementMarkup({
    current: null,
    drafts: [],
    archived: [],
    unavailable: true,
  });
  assert.match(unavailable, /本機資料尚未準備完成/);
  assert.doesNotMatch(unavailable, /data-semester-new/);
});

test("複製學期 UI 明示草稿與資料排除範圍", async () => {
  const source = await readFile(new URL("../js/views/semesters.js", import.meta.url), "utf8");
  assert.match(source, /新學期會以草稿建立/);
  assert.match(source, /作業、完成狀態與臨時停課／換教室異動/);
  assert.match(source, /createSemesterService/);
  assert.match(source, /runOperation/);
  assert.doesNotMatch(source, /repository\.mutate|localStorage|indexedDB/);
});

test("學期頁沿用觸控、安全區與 375px 回退", async () => {
  const css = await readFile(new URL("../css/pages.css", import.meta.url), "utf8");
  assert.match(css, /\.semester-page[\s\S]*safe-area-inset-bottom/);
  assert.match(css, /\.semester-card-actions button[\s\S]*min-height:\s*var\(--touch-target\)/);
  assert.match(css, /\.semester-search-control input[\s\S]*font-size:\s*max\(1rem, 16px\)/);
  assert.match(css, /max-width:\s*23\.4375rem/);
});
