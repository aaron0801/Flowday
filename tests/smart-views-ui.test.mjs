import test from "node:test";
import assert from "node:assert/strict";

globalThis.window ??= { location: { hash: "#/" } };

const {
  COMMAND_CENTER_SHORTCUTS,
  commandResultRoute,
  commandResultsMarkup,
  commandSuggestionsMarkup,
  recordCommandShortcut,
  resetRecentCommandShortcuts,
} = await import("../js/modals/command-center.js");

test("Command Center 顯示十四個可操作智慧視圖與可刪除自訂視圖", () => {
  const markup = commandSuggestionsMarkup({
    savedSmartViews: [{
      id: "saved-1",
      label: "本週品牌設計作業",
      conditions: {},
    }],
  });
  assert.equal((markup.match(/data-smart-view=/g) ?? []).length, 14);
  assert.match(markup, /data-saved-smart-view="saved-1"/);
  assert.match(markup, /data-delete-smart-view="saved-1"/);
  assert.match(markup, /aria-label="刪除智慧視圖：本週品牌設計作業"/);
});

test("快速切換中心保留精簡分組與單一快速新增入口", () => {
  resetRecentCommandShortcuts();
  const markup = commandSuggestionsMarkup();
  for (const heading of ["常用功能", "時間範圍", "智慧視圖"]) {
    assert.match(markup, new RegExp(`>${heading}<`));
  }
  for (const route of ["/week", "/assignments", "/inbox", "/timetable"]) {
    assert.match(markup, new RegExp(`data-command-route=&quot;${route.replaceAll("/", "\\/")}&quot;|data-command-route="${route.replaceAll("/", "\\/")}"`));
  }
  assert.doesNotMatch(markup, />主要頁面</);
  assert.doesNotMatch(markup, />快速操作</);
  assert.equal(COMMAND_CENTER_SHORTCUTS.some((item) => item.value === "quick-add"), true);
  assert.equal(COMMAND_CENTER_SHORTCUTS.filter((item) => item.value === "quick-add").length, 1);
  assert.match(markup, /data-command-action=&quot;quick-add&quot;|data-command-action="quick-add"/);
  assert.doesNotMatch(markup, /data-command-route=&quot;\/quick-paste&quot;|data-command-route="\/quick-paste"/);
});

test("最近使用會去重並維持最近一次操作在最前", () => {
  resetRecentCommandShortcuts();
  recordCommandShortcut("calendar");
  recordCommandShortcut("inbox");
  recordCommandShortcut("calendar");
  const markup = commandSuggestionsMarkup();
  const recent = markup.match(/command-recent-heading[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(recent, /最近使用/);
  assert.ok(recent.indexOf("行事曆") < recent.indexOf("收件匣"));
  assert.equal((recent.match(/data-command-shortcut="calendar"/g) ?? []).length, 1);
  resetRecentCommandShortcuts();
});

test("使用者自訂視圖名稱安全跳脫，不可插入 HTML", () => {
  const markup = commandSuggestionsMarkup({
    savedSmartViews: [{
      id: "safe-id",
      label: '<img src=x onerror="alert(1)">',
      conditions: {},
    }],
  });
  assert.doesNotMatch(markup, /<img src=x/);
  assert.match(markup, /&lt;img src=x/);
});

test("全域搜尋結果可開啟課程與校務 route 且保留儲存入口", () => {
  const course = {
    searchResult: true,
    id: "course:course-a",
    entityId: "course-a",
    type: "course",
    typeLabel: "課程",
    title: "品牌設計",
    status: "",
    date: "",
    time: "",
    courseName: "品牌設計",
    route: "/courses/course-a",
  };
  assert.equal(commandResultRoute(course), "/courses/course-a");
  const markup = commandResultsMarkup({
    query: {
      query: "品牌",
      text: "品牌",
      appliedLabels: [],
    },
    items: [course],
    total: 1,
    emptyReason: "",
  });
  assert.match(markup, /data-command-result="course:course-a"/);
  assert.match(markup, /data-save-current-view/);
  assert.doesNotMatch(markup, />undefined</);
});

test("智慧視圖結果不重複顯示儲存按鈕", () => {
  const markup = commandResultsMarkup({
    query: {
      query: "今天",
      text: "",
      appliedLabels: ["今天"],
    },
    smartView: { id: "today", label: "今天" },
    items: [],
    total: 0,
    emptyReason: "「今天」目前沒有內容",
  });
  assert.doesNotMatch(markup, /data-save-current-view/);
  assert.match(markup, /「今天」目前沒有內容/);
});

test("目前沒有符合項目時仍可保存自訂條件", () => {
  const markup = commandResultsMarkup({
    query: { query: "尚未安排開始日", text: "尚未安排開始日", appliedLabels: [] },
    items: [],
    total: 0,
    emptyReason: "沒有符合這個查詢的內容",
  });
  assert.match(markup, /data-save-current-view/);
});

test("搜尋結果超過顯示上限時明確揭露截斷且提供縮小範圍提示", () => {
  const item = {
    searchResult: true,
    id: "thing-1",
    entityId: "thing-1",
    type: "assignment",
    title: "品牌作業",
    status: "in-progress",
    date: "2026-08-10",
    time: "23:59",
    route: "/assignments/thing-1",
  };
  const markup = commandResultsMarkup({
    query: { query: "作業", text: "作業", appliedLabels: ["作業"] },
    items: [item],
    total: 135,
    emptyReason: "",
  });
  assert.match(markup, /找到 135 項/);
  assert.match(markup, /目前先顯示前 1 項/);
  assert.match(markup, /縮小範圍/);
});
