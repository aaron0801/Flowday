import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { matchRoute, REQUIRED_ROUTE_NAMES } from "../js/route-definitions.js";

globalThis.window ??= {
  location: { hash: "#/", href: "http://localhost/#/" },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.history ??= { state: null };
const { courseSchedulePageMarkup } = await import("../js/views/course-schedule.js");

const course = { id: "course-1", name: "資訊設計<script>", teacher: "王老師" };
const rule = {
  id: "rule-1",
  course_id: "course-1",
  weekday: 2,
  start_time: "09:00",
  end_time: "11:00",
  week_pattern: "odd",
  week_numbers: [],
  location: "T0101",
};

test("課表設定 route 為課程子頁且列入必要 route", () => {
  const route = matchRoute("#/courses/course-1/schedule");
  assert.deepEqual(route, {
    name: "course-schedule",
    id: "course-1",
    hash: "#/courses/course-1/schedule",
  });
  assert.equal(REQUIRED_ROUTE_NAMES.includes("course-schedule"), true);
});

test("課表頁清楚分開固定規則與指定日期異動", () => {
  const markup = courseSchedulePageMarkup(course, [rule], [{
    id: "exception-1",
    schedule_rule_id: "rule-1",
    occurrence_date: "2026-09-08",
    exception_type: "room-change",
    replacement_location: "T0202",
  }], [], { kind: "", id: "" });
  assert.match(markup, /上課規則/);
  assert.match(markup, /臨時異動/);
  assert.match(markup, /更換教室/);
  assert.match(markup, /只影響這一天|T0202/);
  assert.doesNotMatch(markup, /<script>/);
});

test("新增規則表單支援單雙週、指定週次、日期與教室", () => {
  const markup = courseSchedulePageMarkup(course, [], [], [], { kind: "rule", id: "" });
  assert.match(markup, /name="startPeriod"/);
  assert.match(markup, /name="endPeriod"/);
  assert.match(markup, /第 1 節・08:10－09:00/);
  assert.match(markup, /第 9 節・16:50－17:40/);
  assert.match(markup, /name="weekPattern"/);
  assert.match(markup, /單週/);
  assert.match(markup, /雙週/);
  assert.match(markup, /指定週次/);
  assert.match(markup, /name="validFrom"/);
  assert.match(markup, /name="validUntil"/);
  assert.match(markup, /name="location"/);
});

test("既有非標準時間不會因節次表單而被靜默改寫", () => {
  const markup = courseSchedulePageMarkup(course, [rule], [], [], { kind: "rule", id: rule.id });
  assert.match(markup, /保留自訂時間 09:00/);
  assert.match(markup, /<option value="3" selected>[\s\S]*第 3 節・10:10－11:00/);
  assert.match(markup, /name="startTime" type="hidden" value="09:00"/);
  assert.match(markup, /name="endTime" type="hidden" value="11:00"/);
});

test("臨時異動表單涵蓋停課、補課、改教室與線上", () => {
  const markup = courseSchedulePageMarkup(course, [rule], [], [], { kind: "exception", id: "" });
  assert.match(markup, /停課/);
  assert.match(markup, /補課／改期/);
  assert.match(markup, /更換教室/);
  assert.match(markup, /改為線上/);
  assert.match(markup, /name="occurrenceDate"/);
});

test("課表設定使用既有 token、安全區與 320px 回退", async () => {
  const css = await readFile(new URL("../css/agenda.css", import.meta.url), "utf8");
  assert.match(css, /\.fullscreen-inline-editor/);
  assert.match(css, /100dvh/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /var\(--touch-target\)/);
  assert.match(css, /max-width: 21\.25rem/);
});
