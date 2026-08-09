import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { createAgendaItemViewModel } from "../js/agenda/model.js";
import {
  agendaRouteState,
  resetAgendaRouteState,
  updateAgendaRouteState,
} from "../js/agenda/runtime.js";
import {
  calendarFilterSheetMarkup,
  calendarItemTypeKey,
  calendarViewMarkup,
  calendarViewModel,
  serializeCalendarTypeKeys,
} from "../js/views/calendar.js";

const reference = new Date(2026, 7, 3, 12);

function item(id, extra = {}) {
  return createAgendaItemViewModel({
    id,
    sourceType: extra.sourceType ?? "thing",
    title: extra.title ?? id,
    startDate: extra.startDate ?? "2026-08-03",
    startTime: extra.startTime,
    endTime: extra.endTime,
    allDay: extra.allDay,
    courseId: extra.courseId,
    courseName: extra.courseName,
    category: extra.category,
    categoryLabel: extra.categoryLabel,
    route: extra.route ?? "/calendar/items/example/edit",
    metadata: extra.metadata,
  });
}

const items = [
  item("assignment-a", {
    sourceType: "assignment",
    courseId: "course-a",
    courseName: "家具設計",
    allDay: true,
  }),
  item("exam-a", {
    courseId: "course-a",
    courseName: "家具設計",
    startTime: "10:10",
    endTime: "11:00",
    metadata: { thingType: "exam" },
  }),
  item("course-b", {
    sourceType: "timetable",
    courseId: "course-b",
    courseName: "英文",
    startTime: "13:00",
    metadata: { thingType: "course-session" },
  }),
  item("holiday", {
    sourceType: "school-event",
    category: "holiday",
    categoryLabel: "放假",
    allDay: true,
  }),
  item("personal", { metadata: { thingType: "personal-event" } }),
];

test("行事曆類型分類涵蓋作業、課程、考試、放假與個人行程", () => {
  assert.deepEqual(items.map(calendarItemTypeKey), [
    "assignment",
    "exam",
    "course",
    "holiday",
    "personal",
  ]);
});

test("多類型顯示與課程篩選互相獨立且不修改來源資料", () => {
  const before = structuredClone(items);
  const model = calendarViewModel({
    items,
    courses: [
      { id: "course-a", name: "家具設計" },
      { id: "course-b", name: "英文" },
    ],
    reference,
    selectedDate: "2026-08-03",
    visibleTypes: "assignment,exam,course",
    courseId: "course-a",
  });
  assert.deepEqual(model.selectedItems.map((entry) => entry.sourceId), [
    "exam-a",
    "assignment-a",
  ]);
  assert.equal(model.hiddenTypeCount, 6);
  assert.equal(model.activeFilterCount, 2);
  assert.equal(model.filterSummary, "顯示 3/9 種類型・家具設計");
  assert.deepEqual(items, before);
});

test("類型序列化保留全部顯示與全部隱藏的明確狀態", () => {
  assert.equal(serializeCalendarTypeKeys([
    "assignment", "course", "exam", "school", "holiday",
    "reminder", "personal", "project", "other",
  ]), "all");
  assert.equal(serializeCalendarTypeKeys([]), "none");
  assert.equal(serializeCalendarTypeKeys(["exam", "assignment"]), "assignment,exam");
});

test("行事曆篩選 Sheet 顯示類型數量、所有課程與清楚的非刪除說明", () => {
  const model = calendarViewModel({
    items,
    courses: [
      { id: "course-a", name: "家具設計" },
      { id: "course-b", name: "英文" },
    ],
    reference,
    visibleTypes: "assignment,exam",
  });
  const markup = calendarFilterSheetMarkup(model);
  assert.match(markup, /關閉類型只會暫時隱藏，不會修改或刪除行程/);
  assert.match(markup, /name="calendarType"/);
  assert.match(markup, /name="calendarCourse"/);
  assert.match(markup, /家具設計/);
  assert.match(markup, /恢復全部顯示/);
});

test("日檢視將全天與有時間事件分開且事件仍可點擊", () => {
  const model = calendarViewModel({
    items,
    reference,
    selectedDate: "2026-08-03",
    mode: "day",
  });
  const markup = calendarViewMarkup(model, {
    reference,
    onOpenItem: () => {},
  });
  assert.match(markup, /aria-label="全天行程"/);
  assert.match(markup, /aria-label="有時間行程"/);
  assert.match(markup, /10:10/);
  assert.equal((markup.match(/data-agenda-open=/g) ?? []).length, items.length);
});

test("週與時間軸在目前篩選沒有事件時顯示可復原空狀態", () => {
  for (const mode of ["week", "timeline"]) {
    const model = calendarViewModel({
      items,
      reference,
      selectedDate: "2026-08-03",
      mode,
      visibleTypes: "none",
    });
    const markup = calendarViewMarkup(model, { reference });
    assert.match(markup, /沒有符合篩選的行程/);
    assert.match(markup, /data-agenda-empty-action="reset-calendar-filters"/);
  }
});

test("返回行事曆保留 view、月份、日期、類型與課程篩選", () => {
  resetAgendaRouteState();
  updateAgendaRouteState("calendar", {
    mode: "timeline",
    month: "2026-10",
    selectedDate: "2026-10-16",
    visibleTypes: "assignment,exam",
    courseId: "course-a",
  });
  assert.deepEqual(agendaRouteState("calendar", reference), {
    mode: "timeline",
    month: "2026-10",
    selectedDate: "2026-10-16",
    visibleTypes: "assignment,exam",
    courseId: "course-a",
  });
  resetAgendaRouteState();
});

test("回今天、日期、事件與篩選控制均有實際 handler，iPhone 觸控使用共用 44px token", async () => {
  const source = await readFile(new URL("../js/views/calendar.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../css/agenda.css", import.meta.url), "utf8");
  assert.match(source, /data-agenda-today/);
  assert.match(source, /data-agenda-date/);
  assert.match(source, /data-agenda-open/);
  assert.match(source, /data-calendar-filter-open/);
  assert.match(css, /\.calendar-filter-button[\s\S]*min-height:\s*var\(--touch-target\)/);
  assert.match(css, /\.agenda-month-day[\s\S]*min-height:\s*var\(--touch-target\)/);
  assert.match(css, /\.agenda-day-chip[\s\S]*min-height:\s*calc\(var\(--touch-target\)/);
});
