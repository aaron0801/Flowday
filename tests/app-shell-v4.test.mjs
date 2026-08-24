import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  agendaRouteState,
  agendaRuntimeSnapshot,
  resetAgendaRouteState,
  updateAgendaRouteState,
} from "../js/agenda/runtime.js";
import {
  isKnownHash,
  REQUIRED_ROUTE_NAMES,
} from "../js/route-definitions.js";

const root = new URL("../", import.meta.url);

test("v0.4 App Shell 註冊本週、行事曆、課表與更多實際 route", () => {
  for (const [hash, routeName] of [
    ["#/week", "week"],
    ["#/calendar", "calendar"],
    ["#/timetable", "timetable"],
    ["#/more", "more"],
  ]) {
    assert.equal(isKnownHash(hash), true);
    assert.equal(REQUIRED_ROUTE_NAMES.includes(routeName), true);
  }
});

test("底部導覽固定為首頁、本週、作業、課表、更多五項", async () => {
  const source = await readFile(new URL("index.html", root), "utf8");
  const routes = [...source.matchAll(/class="nav-item"[^>]+data-route="([^"]+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(routes, ["home", "week", "assignments", "timetable", "more"]);
  assert.equal((source.match(/class="nav-item"/g) ?? []).length, 5);
  assert.match(source, /href="\.\/css\/agenda\.css"/);
});

test("頁面主容器不整頁播報，另以獨立 route status 通知", async () => {
  const [index, app] = await Promise.all([
    readFile(new URL("index.html", root), "utf8"),
    readFile(new URL("js/app.js", root), "utf8"),
  ]);
  assert.match(index, /id="route-status"[^>]+aria-live="polite"/);
  assert.doesNotMatch(index, /<main[^>]+aria-live=/);
  assert.match(app, /routeStatus\.textContent = `\$\{label\}已載入`/);
});

test("五欄導覽使用 minmax 防止 320px 橫向溢位", async () => {
  const source = await readFile(new URL("css/layouts.css", root), "utf8");
  assert.match(source, /grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
});

test("更多頁只連到已註冊且可載入的功能", async () => {
  const source = await readFile(new URL("js/views/more.js", root), "utf8");
  const routes = [...source.matchAll(/href:\s*"(#\/[^"]+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(routes, [
    "#/inbox",
    "#/exams",
    "#/calendar",
    "#/semesters",
    "#/courses",
    "#/school-calendar",
    "#/notifications",
    "#/settings",
  ]);
  routes.forEach((route) => assert.equal(isKnownHash(route), true, route));
  assert.match(source, /data-more-action="command-center"/);
  assert.match(source, /openCommandCenter/);
  assert.doesNotMatch(source, /disabled|稍後推出|即將推出/);
});

test("舊專注計時深連結安全導向更多，不保留功能 route", async () => {
  const definitions = await readFile(new URL("js/route-definitions.js", root), "utf8");
  assert.equal(isKnownHash("#/focus"), true);
  assert.equal(REQUIRED_ROUTE_NAMES.includes("focus"), false);
  assert.match(definitions, /"#\/focus": "#\/more"/);
});

test("Agenda runtime 使用正式 state 與校務 selector 且不建立資料副本", async () => {
  const source = await readFile(new URL("js/agenda/runtime.js", root), "utf8");
  assert.match(source, /getState/);
  assert.match(source, /selectSchoolCalendarEvents/);
  assert.match(source, /buildAgendaItems/);
  assert.doesNotMatch(source, /localStorage|indexedDB|createAssignment|updateAssignment/);

  const snapshot = agendaRuntimeSnapshot();
  assert.equal(snapshot.items.length > 0, true);
  assert.equal(snapshot.items.every((item) => item.agendaItem === true), true);
});

test("週、月與課表操作狀態在同一 App session 內分開保留", () => {
  resetAgendaRouteState();
  updateAgendaRouteState("week", {
    reference: "2026-08-03",
    selectedDate: "2026-08-05",
    rangeKey: "three-days",
    filterType: "exam",
    highPriorityOnly: "true",
    unfinishedOnly: "false",
    collapsedDates: "2026-08-04",
  });
  updateAgendaRouteState("calendar", {
    month: "2026-09",
    selectedDate: "2026-09-12",
    mode: "timeline",
  });
  updateAgendaRouteState("timetable", {
    reference: "2026-10-05",
    selectedDate: "2026-10-08",
    mode: "workweek",
  });
  assert.deepEqual(agendaRouteState("week"), {
    reference: "2026-08-03",
    selectedDate: "2026-08-05",
    rangeKey: "three-days",
    filterType: "exam",
    highPriorityOnly: "true",
    plannedTodayOnly: "false",
    unfinishedOnly: "false",
    collapsedDates: "2026-08-04",
  });
  assert.deepEqual(agendaRouteState("calendar"), {
    month: "2026-09",
    selectedDate: "2026-09-12",
    mode: "timeline",
    visibleTypes: "all",
    courseId: "",
  });
  assert.deepEqual(agendaRouteState("timetable"), {
    reference: "2026-10-05",
    selectedDate: "2026-10-08",
    mode: "workweek",
    weekSegment: "weekdays",
  });
});

test("深連結返回、排序 listbox 與新頁面 Design Token 有明確語意", async () => {
  const [router, courses, tokens, sheet, app, schoolCalendar, components, layouts, pages] = await Promise.all([
    readFile(new URL("js/router.js", root), "utf8"),
    readFile(new URL("js/views/courses.js", root), "utf8"),
    readFile(new URL("css/tokens.css", root), "utf8"),
    readFile(new URL("js/modals/sheet.js", root), "utf8"),
    readFile(new URL("js/app.js", root), "utf8"),
    readFile(new URL("js/views/school-calendar.js", root), "utf8"),
    readFile(new URL("css/components.css", root), "utf8"),
    readFile(new URL("css/layouts.css", root), "utf8"),
    readFile(new URL("css/pages.css", root), "utf8"),
  ]);
  assert.match(router, /\["exam-new", "exam-edit", "exam-detail"\][\s\S]*return "\/exams"/);
  assert.match(router, /\["calendar-item-new", "calendar-item-edit"\][\s\S]*return "\/calendar"/);
  assert.match(courses, /role="option"[^>]+data-course-sort/);
  for (const token of [
    "--color-surface-elevated",
    "--text-caption",
    "--shadow-subtle",
  ]) {
    assert.match(tokens, new RegExp(`${token}:`));
  }
  assert.match(sheet, /!element\.matches\("\.sheet-backdrop"\)/);
  assert.match(sheet, /setLayerInteractive\(layers\.at\(-1\), false\)/);
  assert.match(sheet, /setLayerInteractive\(remaining, true\)/);
  assert.match(app, /"school-calendar-export": "校務行事曆 → Apple 行事曆匯出"/);
  assert.match(schoolCalendar, /has-right-overflow/);
  assert.match(pages, /\.school-calendar-filter-strip\.has-right-overflow::after/);
  assert.match(components, /\.segmented label[\s\S]*min-height:\s*var\(--touch-target\)/);
  assert.match(layouts, /\.nav-item[\s\S]*font-size:\s*var\(--text-label\)/);
  assert.match(pages, /\.school-month-day small[\s\S]*font-size:\s*var\(--text-label\)/);
  assert.match(app, /"school-calendar-hidden": "校務行事曆 → 管理事件狀態"/);
});

test("每個註冊 route 都有 renderer 且系統自動主題會同步狀態列", async () => {
  const [app, theme] = await Promise.all([
    readFile(new URL("js/app.js", root), "utf8"),
    readFile(new URL("js/utils/theme.js", root), "utf8"),
  ]);
  const rendererBlock = app.match(/const renderers = \{([\s\S]*?)\n  \};/)?.[1] ?? "";
  for (const route of REQUIRED_ROUTE_NAMES) {
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(rendererBlock, new RegExp(`(?:^|\\n)\\s*(?:"${escaped}"|${escaped}):`), route);
  }
  assert.match(theme, /matchMedia\("\(prefers-color-scheme: dark\)"\)/);
  assert.match(theme, /addEventListener\("change", onChange\)/);
  assert.match(theme, /if \(activeTheme === "auto"\) updateThemeColor\(\)/);
});
