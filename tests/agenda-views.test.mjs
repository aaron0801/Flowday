import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createAgendaItemViewModel } from "../js/agenda/model.js";
import {
  calendarOpenItemMap,
  calendarViewMarkup,
  calendarViewModel,
} from "../js/views/calendar.js";
import {
  timetableViewMarkup,
  timetableViewModel,
  timetableWorkweekRows,
} from "../js/views/timetable.js";
import { CLASS_PERIODS, classPeriodsForRange } from "../js/courses/class-periods.js";
import { weekViewMarkup, weekViewModel } from "../js/views/week.js";
import { calendarAgendaItems } from "../js/agenda/runtime.js";

const reference = new Date(2026, 6, 29, 12);

function agenda(id, date, extra = {}) {
  return createAgendaItemViewModel({
    id,
    sourceType: extra.sourceType ?? "thing",
    title: extra.title ?? id,
    startDate: date,
    endDate: extra.endDate,
    startTime: extra.startTime,
    endTime: extra.endTime,
    statusLabel: extra.statusLabel ?? "待處理",
    completed: extra.completed,
    route: extra.route ?? "/assignments/example",
    priority: extra.priority,
    metadata: extra.metadata,
  });
}

test("本週 View 收合空白日，只保留有資料與目前選取日", () => {
  const model = weekViewModel({
    items: [
      agenda("today", "2026-07-29"),
      agenda("friday", "2026-07-31"),
    ],
    reference,
    selectedDate: "2026-07-30",
  });
  assert.equal(model.groups.length, 7);
  assert.deepEqual(model.visibleGroups.map((group) => group.date), [
    "2026-07-29",
    "2026-07-30",
    "2026-07-31",
  ]);
  const markup = weekViewMarkup(model, { reference });
  assert.match(markup, /data-agenda-period="-1"/);
  assert.match(markup, /data-agenda-period="1"/);
  assert.match(markup, /aria-pressed="true"/);
  assert.match(markup, /空白日期不會佔用日期範圍列表/);
  assert.doesNotMatch(markup, /data-agenda-empty-action/);
});

test("本週分類、工作量與高優先條件由 ViewModel 集中推導", () => {
  const model = weekViewModel({
    items: [
      agenda("assignment", "2026-07-29", {
        sourceType: "assignment",
        priority: "high",
        metadata: { estimatedMinutes: 90 },
      }),
      agenda("exam", "2026-07-30", {
        metadata: { thingType: "exam", estimatedMinutes: 60 },
      }),
      agenda("school", "2026-07-31", { sourceType: "school-event" }),
    ],
    reference,
    filterType: "assignment",
    highPriorityOnly: true,
  });
  assert.equal(model.itemCount, 1);
  assert.equal(model.totalItemCount, 3);
  assert.equal(model.workload.knownMinutes, 90);
  assert.equal(model.filters.find((filter) => filter.key === "exam").count, 1);
  const markup = weekViewMarkup(model, { reference });
  assert.match(markup, /目前 1／本週 3 項/);
  assert.match(markup, /1 小時 30 分/);
  assert.match(markup, /data-week-filter="assignment"/);
  assert.match(markup, /data-week-option="high"/);
});

test("本週頁提供六種日期範圍並預設只顯示未完成項目", () => {
  const items = [
    agenda("today", "2026-07-29"),
    agenda("completed", "2026-07-29", { completed: true }),
    agenda("tomorrow", "2026-07-30"),
    agenda("next-week", "2026-08-03"),
  ];
  const today = weekViewModel({ items, reference, rangeKey: "today" });
  assert.equal(today.itemCount, 1);
  assert.equal(today.unfinishedOnly, true);
  assert.equal(today.ranges.length, 6);
  assert.deepEqual(today.days.map((day) => day.date), ["2026-07-29"]);

  const nextWeek = weekViewModel({ items, reference, rangeKey: "next-week" });
  assert.deepEqual(nextWeek.visibleGroups.map((group) => group.date), [
    "2026-08-03",
  ]);

  const withCompleted = weekViewModel({
    items,
    reference,
    rangeKey: "today",
    unfinishedOnly: false,
  });
  assert.equal(withCompleted.itemCount, 2);
  const markup = weekViewMarkup(today, { reference });
  ["today", "tomorrow", "three-days", "this-week", "next-week", "this-month"]
    .forEach((key) => assert.match(markup, new RegExp(`data-week-range="${key}"`)));
  assert.match(markup, /data-week-option="unfinished"/);
});

test("每日區段可獨立收合且保留可存取展開狀態", () => {
  const model = weekViewModel({
    items: [agenda("today", "2026-07-29")],
    reference,
    rangeKey: "today",
    collapsedDates: ["2026-07-29"],
  });
  assert.equal(model.visibleGroups[0].collapsed, true);
  const markup = weekViewMarkup(model, { reference });
  assert.match(markup, /data-agenda-collapse="2026-07-29"/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /展開.*的安排/);
  assert.doesNotMatch(markup, /data-agenda-open="thing:today"/);
});

test("作業日期列顯示完成、延期與加入今天的安全快速操作", () => {
  const model = weekViewModel({
    items: [agenda("assignment", "2026-07-29", { sourceType: "assignment" })],
    reference,
    rangeKey: "today",
  });
  const markup = weekViewMarkup(model, {
    reference,
    onItemAction: () => {},
  });
  assert.match(markup, /data-week-item-action="add-today"/);
  assert.match(markup, /data-week-item-action="postpone"/);
  assert.match(markup, /data-week-item-action="complete"/);
  assert.match(markup, /data-week-item-action="edit"/);
  assert.match(markup, /aria-label="將assignment加入今天"/);
});

test("只看排入今天同時辨識排程子任務與 canonical 作業計畫日期", () => {
  const model = weekViewModel({
    items: [
      agenda("planned-assignment", "2026-07-29", {
        sourceType: "assignment",
        metadata: { plannedDate: "2026-07-29" },
      }),
      agenda("due-only", "2026-07-29", { sourceType: "assignment" }),
      agenda("scheduled-task", "2026-07-29", { sourceType: "assignment-task" }),
    ],
    reference,
    rangeKey: "today",
    plannedTodayOnly: true,
  });
  assert.deepEqual(model.groups[0].items.map((item) => item.sourceId), [
    "planned-assignment",
    "scheduled-task",
  ]);
});

test("本週範圍列與快速操作符合 iPhone 捲動及 44px 觸控需求", async () => {
  const css = await readFile(new URL("../css/agenda.css", import.meta.url), "utf8");
  assert.match(css, /\.week-range-strip[\s\S]*overflow-x: auto/);
  assert.match(css, /\.agenda-day-collapse[\s\S]*min-height: var\(--touch-target\)/);
  assert.match(css, /\.week-item-actions button[\s\S]*min-height: var\(--touch-target\)/);
  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
});

test("加入今天後由 canonical start_date 投影安排，不修改截止日期", async () => {
  const source = await readFile(new URL("../js/agenda/runtime.js", import.meta.url), "utf8");
  assert.match(source, /const plannedAssignments = \(durableSnapshot\.things/);
  assert.match(source, /thing\.start_date !== thing\.due_date/);
  assert.match(source, /sourceId: thing\.id/);
  assert.match(source, /startDate: thing\.start_date/);
  assert.match(source, /subtitle: thing\.due_date \? `截止/);
});

test("有新增 callback 時空狀態才顯示可操作按鈕", () => {
  const model = weekViewModel({
    items: [],
    reference,
    selectedDate: "2026-07-29",
  });
  const markup = weekViewMarkup(model, {
    reference,
    onCreate: () => {},
  });
  assert.match(markup, /data-agenda-empty-action="create"/);
  assert.match(markup, />\s*新增安排\s*</);
});

test("月曆提供圖例、數量、今天與選取狀態的文字語意", () => {
  const model = calendarViewModel({
    items: [
      agenda("one", "2026-07-29"),
      agenda("range", "2026-07-28", { endDate: "2026-07-30" }),
    ],
    reference,
    selectedDate: "2026-07-29",
  });
  assert.equal(model.monthItemCount, 2);
  assert.equal(model.selectedItems.length, 2);
  const markup = calendarViewMarkup(model, { reference });
  assert.match(markup, /role="grid"/);
  assert.match(markup, /月曆圖例/);
  assert.match(markup, /aria-current="date"/);
  assert.match(markup, /2 項行程/);
  assert.match(markup, /data-calendar-mode="timeline"/);
});

test("行事曆的週、日與時間軸模式共用同一份 Agenda 資料", () => {
  const items = [
    agenda("all-day", "2026-07-29"),
    agenda("timed", "2026-07-29", { startTime: "10:10", endTime: "11:00" }),
  ];
  const week = calendarViewModel({ items, reference, mode: "week" });
  assert.equal(week.weekGroups.length, 7);
  assert.equal(week.weekGroups.flatMap((group) => group.items).length, 2);
  assert.match(calendarViewMarkup(week, { reference }), /calendar-week-groups/);

  const day = calendarViewModel({ items, reference, mode: "day" });
  assert.equal(day.selectedItems.length, 2);
  assert.match(calendarViewMarkup(day, { reference }), /2 項/);

  const timeline = calendarViewModel({ items, reference, mode: "timeline" });
  assert.equal(timeline.allDayItems.length, 1);
  assert.equal(timeline.timedItems.length, 1);
  const markup = calendarViewMarkup(timeline, { reference });
  assert.match(markup, /全天/);
  assert.match(markup, /依時間/);
  assert.match(markup, /10:10/);
  assert.equal((markup.match(/data-agenda-open=/g) ?? []).length, 2);
});

test("週模式可開啟整週任一天的可見項目", () => {
  const model = calendarViewModel({
    items: [
      agenda("monday-item", "2026-07-27"),
      agenda("selected-item", "2026-07-29"),
      agenda("friday-item", "2026-07-31"),
    ],
    reference,
    selectedDate: "2026-07-29",
    mode: "week",
  });
  const openItems = calendarOpenItemMap(model);
  assert.equal(openItems.size, 3);
  assert.equal(openItems.get("thing:monday-item")?.title, "monday-item");
  assert.equal(openItems.get("thing:friday-item")?.title, "friday-item");
});

test("所有 View 的使用者文字經 html helper 跳脫", () => {
  const malicious = agenda("xss", "2026-07-29", {
    title: '<img src=x onerror="alert(1)">',
  });
  const model = calendarViewModel({
    items: [malicious],
    reference,
    selectedDate: "2026-07-29",
  });
  const markup = calendarViewMarkup(model, { reference });
  assert.doesNotMatch(markup, /<img src=x/);
  assert.match(markup, /&lt;img src=x/);
});

test("今日課表依選取日顯示帳號課程，不建立空白大卡", () => {
  const model = timetableViewModel({
    entries: [
      {
        id: "english",
        title: "英文",
        weekday: 3,
        startTime: "10:10",
        endTime: "12:00",
        room: "N001",
      },
    ],
    reference,
    selectedDate: "2026-07-29",
  });
  assert.equal(model.selectedItems.length, 1);
  assert.equal(model.selectedItems[0].startTime, "10:10");
  const markup = timetableViewMarkup(model, { reference });
  assert.match(markup, /10:10/);
  assert.match(markup, /1 堂/);
  assert.doesNotMatch(markup, /empty-state card/);
  assert.match(markup, /data-timetable-mode="today"/);
  assert.match(markup, /data-timetable-mode="workweek"/);
  assert.doesNotMatch(markup, /data-timetable-mode="semester"/);
});

test("課表只保留今日與週一至週五模式，舊模式安全映射且不複製資料", () => {
  const entries = [{
    id: "visual",
    title: "視覺設計",
    weekday: 3,
    startTime: "13:00",
    endTime: "15:00",
    room: "T0101",
    oddWeek: true,
  }];
  const workweek = timetableViewModel({ entries, reference, mode: "workweek" });
  assert.equal(workweek.allItems.length, 1);
  assert.match(timetableViewMarkup(workweek, { reference }), /週一至週五完整課表/);
  assert.equal(workweek.groups.length, 5);
  assert.deepEqual(workweek.groups.map((group) => group.weekday), [1, 2, 3, 4, 5]);
  const today = timetableViewModel({ entries, reference, mode: "today" });
  assert.equal(today.selectedItems.length, 1);
  assert.equal(timetableViewModel({ entries, reference, mode: "week" }).mode, "workweek");
  assert.equal(timetableViewModel({ entries, reference, mode: "semester" }).mode, "workweek");
  assert.equal(timetableViewModel({ entries, reference, mode: "list" }).mode, "today");
});

test("有週末課時分開顯示工作日與週末，不長期占用空欄", () => {
  const entries = [{
    id: "saturday-course",
    title: "週末工作坊",
    weekday: 6,
    startTime: "09:10",
    endTime: "10:00",
  }];
  const weekdays = timetableViewModel({ entries, reference, mode: "workweek" });
  const weekend = timetableViewModel({
    entries,
    reference,
    mode: "workweek",
    weekSegment: "weekend",
  });
  assert.equal(weekdays.hasWeekend, true);
  assert.deepEqual(weekdays.groups.map((group) => group.weekday), [1, 2, 3, 4, 5]);
  assert.deepEqual(weekend.groups.map((group) => group.weekday), [6, 0]);
  assert.equal(weekend.allItems.length, 1);
  assert.match(timetableViewMarkup(weekend), /週末完整課表/);
});

test("固定課程不投影到一般行事曆，真實事件仍保留", () => {
  const course = agenda("course", "2026-07-29", {
    sourceType: "timetable",
    metadata: { thingType: "course-session" },
  });
  const assignment = agenda("assignment-calendar", "2026-07-29", { sourceType: "assignment" });
  const exam = agenda("exam-calendar", "2026-07-30", { metadata: { thingType: "exam" } });
  const school = agenda("school-calendar", "2026-07-31", { sourceType: "school-event" });
  assert.deepEqual(calendarAgendaItems([course, assignment, exam, school]).map((item) => item.id), [
    assignment.id,
    exam.id,
    school.id,
  ]);
});

test("課表頁不重複日期摘要，空課表的兩個新增課程入口都有事件綁定", async () => {
  const model = timetableViewModel({ items: [], entries: [], reference, mode: "today" });
  const markup = timetableViewMarkup(model);
  assert.match(markup, new RegExp(`<strong aria-live="polite">${model.periodLabel}</strong>`));
  assert.doesNotMatch(markup, new RegExp(`<h2[^>]*>${model.periodLabel}</h2>`));
  assert.match(markup, /完整第 1 至 9 節/);
  const editor = await readFile(new URL("../js/views/timetable-editor.js", import.meta.url), "utf8");
  assert.match(editor, /querySelectorAll\("\[data-timetable-add-course\]"\)/);
});

test("週課表以單一節次設定建立 1 至 9 節，課程資料仍來自帳號", () => {
  const groups = [
    { items: [{ id: "monday", startTime: "09:10", endTime: "10:00" }] },
    { items: [{ id: "tuesday", startTime: "09:10", endTime: "10:00" }] },
    { items: [] },
    { items: [{ id: "thursday", startTime: "13:50", endTime: "14:40" }] },
    { items: [] },
  ];
  const rows = timetableWorkweekRows(groups);
  assert.equal(rows.length, 9);
  assert.equal(rows[1].label, "第 2 節 09:10－10:00");
  assert.deepEqual(rows[1].cells.map((cell) => cell.map((item) => item.id)), [
    ["monday"], ["tuesday"], [], [], [],
  ]);
  assert.equal(rows[5].cells[3][0].id, "thursday");
  assert.equal(CLASS_PERIODS.length, 9);
  assert.deepEqual(classPeriodsForRange("10:10", "12:00").map((item) => item.number), [3, 4]);
});

test("課表以文字辨識正在上課、下一堂與課程異動", () => {
  const entries = [
    {
      id: "current-course",
      title: "資訊設計",
      startDate: "2026-07-29",
      endDate: "2026-07-29",
      startTime: "10:10",
      endTime: "12:00",
      status: "scheduled",
      statusLabel: "正常上課",
      metadata: { room: "T0101" },
    },
    {
      id: "next-course",
      title: "攝影實務",
      startDate: "2026-07-29",
      endDate: "2026-07-29",
      startTime: "13:00",
      endTime: "15:00",
      status: "room-change",
      statusLabel: "教室異動",
      metadata: { room: "W0502", exceptionType: "room-change" },
    },
  ];
  const model = timetableViewModel({
    entries,
    reference,
    now: new Date(2026, 6, 29, 10, 30),
    mode: "workweek",
  });
  assert.equal(model.currentItemIds.length, 1);
  assert.equal(model.nextItemId, "timetable:next-course");
  const markup = timetableViewMarkup(model, {
    reference: new Date(2026, 6, 29, 10, 30),
  });
  assert.match(markup, /正在上課/);
  assert.match(markup, /下一堂/);
  assert.match(markup, /教室異動/);
  assert.match(markup, /aria-label="正在上課，/);
});

test("已物化課程保留指定日期且週課表只顯示目前週", () => {
  const entries = [
    {
      id: "course-occurrence:rule-1:2026-07-28",
      sourceId: "rule-1",
      sourceType: "timetable",
      title: "資訊設計",
      startDate: "2026-07-28",
      endDate: "2026-07-28",
      startTime: "09:00",
      endTime: "11:00",
      weekday: 2,
      weekPattern: "odd",
      status: "scheduled",
      statusLabel: "正常上課",
      metadata: { recurringSourceId: "rule-1" },
    },
    {
      id: "course-occurrence:rule-1:2026-08-04",
      sourceId: "rule-1",
      sourceType: "timetable",
      title: "資訊設計",
      startDate: "2026-08-04",
      endDate: "2026-08-04",
      startTime: "09:00",
      endTime: "11:00",
      weekday: 2,
      weekPattern: "odd",
      status: "scheduled",
      statusLabel: "正常上課",
      metadata: { recurringSourceId: "rule-1" },
    },
  ];
  const model = timetableViewModel({ entries, reference, mode: "workweek" });
  assert.equal(model.allItems.length, 1);
  assert.equal(model.allItems[0].startDate, "2026-07-28");
  assert.equal(model.workweekRows.length, 9);
  assert.equal(model.workweekRows[1].cells[1][0].id, "timetable:course-occurrence:rule-1:2026-07-28");
});

test("新 View 不直接讀寫正式 state 或 Router", async () => {
  const sources = await Promise.all([
    "week.js",
    "calendar.js",
    "timetable.js",
  ].map((file) => readFile(new URL(`../js/views/${file}`, import.meta.url), "utf8")));
  sources.forEach((source) => {
    assert.doesNotMatch(source, /from\s+["']\.\.\/state\.js/);
    assert.doesNotMatch(source, /from\s+["']\.\.\/router\.js/);
    assert.doesNotMatch(source, /localStorage|indexedDB/);
  });
});

test("Agenda CSS 使用既有 token、44px 觸控 token與 320px 回退", async () => {
  const css = await readFile(new URL("../css/agenda.css", import.meta.url), "utf8");
  assert.match(css, /var\(--touch-target\)/);
  assert.match(css, /var\(--color-surface\)/);
  assert.match(css, /@media \(max-width: 21\.25rem\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(css, /transition:\s*all/);
});
