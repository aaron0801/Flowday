import test from "node:test";
import assert from "node:assert/strict";
import { createAgendaItemViewModel } from "../js/agenda/model.js";
import {
  agendaItemsForDate,
  agendaDaysForRange,
  agendaMonthMatrix,
  agendaRangeFor,
  agendaWeekDays,
  materializeTimetableEntries,
  selectAgendaNextThreeDays,
  selectAgendaNextWeek,
  selectAgendaThisMonth,
  selectAgendaThisWeek,
  selectAgendaToday,
  selectAgendaTomorrow,
  selectAgendaUndated,
  sortAgendaItems,
  startOfAgendaWeek,
} from "../js/agenda/selectors.js";

const reference = new Date(2026, 6, 29, 23, 59);

function item(id, startDate, endDate = startDate, extra = {}) {
  return createAgendaItemViewModel({
    id,
    title: extra.title ?? id,
    startDate,
    endDate,
    startTime: extra.startTime,
    priority: extra.priority,
    completed: extra.completed,
  });
}

const fixtures = [
  item("spanning", "2026-07-28", "2026-07-30"),
  item("today", "2026-07-29"),
  item("tomorrow", "2026-07-30"),
  item("third", "2026-07-31"),
  item("sunday", "2026-08-02"),
  item("next-week", "2026-08-03"),
  item("month-end", "2026-07-31"),
  item("undated", ""),
];

test("今天與多日事件使用日期交集，不只比對開始日", () => {
  assert.deepEqual(
    selectAgendaToday(fixtures, { reference }).map((entry) => entry.sourceId),
    ["spanning", "today"],
  );
});

test("明天與三天內的區間使用本地日期且包含端點", () => {
  assert.deepEqual(
    selectAgendaTomorrow(fixtures, { reference }).map((entry) => entry.sourceId),
    ["spanning", "tomorrow"],
  );
  assert.deepEqual(
    selectAgendaNextThreeDays(fixtures, { reference }).map((entry) => entry.sourceId),
    ["spanning", "today", "tomorrow", "month-end", "third"],
  );
});

test("本週以星期一開始並正確跨月，下週不重複", () => {
  const range = agendaRangeFor("this-week", reference, { weekStart: "monday" });
  assert.deepEqual(range, {
    key: "this-week",
    label: "本週",
    startDate: "2026-07-27",
    endDate: "2026-08-02",
    undated: false,
  });
  assert.deepEqual(
    selectAgendaThisWeek(fixtures, { reference }).map((entry) => entry.sourceId),
    ["spanning", "today", "tomorrow", "month-end", "third", "sunday"],
  );
  assert.deepEqual(
    selectAgendaNextWeek(fixtures, { reference }).map((entry) => entry.sourceId),
    ["next-week"],
  );
});

test("日期範圍可產生今天、明天、三日、本週、下週與本月的本地日期列", () => {
  assert.deepEqual(
    agendaDaysForRange("today", reference).map((entry) => entry.date),
    ["2026-07-29"],
  );
  assert.deepEqual(
    agendaDaysForRange("tomorrow", reference).map((entry) => entry.date),
    ["2026-07-30"],
  );
  assert.deepEqual(
    agendaDaysForRange("three-days", reference).map((entry) => entry.date),
    ["2026-07-29", "2026-07-30", "2026-07-31"],
  );
  assert.deepEqual(
    agendaDaysForRange("next-week", reference).map((entry) => entry.date),
    [
      "2026-08-03",
      "2026-08-04",
      "2026-08-05",
      "2026-08-06",
      "2026-08-07",
      "2026-08-08",
      "2026-08-09",
    ],
  );
  assert.equal(agendaDaysForRange("this-month", reference).length, 31);
});

test("星期日起始偏好會改變週範圍但不改動輸入", () => {
  const date = startOfAgendaWeek(reference, "sunday");
  assert.equal(date.getFullYear(), 2026);
  assert.equal(date.getMonth(), 6);
  assert.equal(date.getDate(), 26);
  assert.equal(agendaWeekDays(reference, "sunday")[0].date, "2026-07-26");
});

test("本月與無日期 selector 分離", () => {
  assert.deepEqual(
    selectAgendaThisMonth(fixtures, { reference }).map((entry) => entry.sourceId),
    ["spanning", "today", "tomorrow", "month-end", "third"],
  );
  assert.deepEqual(
    selectAgendaUndated(fixtures, { reference }).map((entry) => entry.sourceId),
    ["undated"],
  );
});

test("完成狀態可由 selector 排除，不改變來源陣列", () => {
  const values = [
    item("pending", "2026-07-29"),
    item("completed", "2026-07-29", "2026-07-29", { completed: true }),
  ];
  const before = [...values];
  assert.deepEqual(
    selectAgendaToday(values, {
      reference,
      includeCompleted: false,
    }).map((entry) => entry.sourceId),
    ["pending"],
  );
  assert.deepEqual(values, before);
});

test("同一天依時間、優先度與標題穩定排序", () => {
  const values = [
    item("all-day", "2026-07-29", "2026-07-29", { priority: "critical" }),
    item("late", "2026-07-29", "2026-07-29", { startTime: "15:00" }),
    item("early-b", "2026-07-29", "2026-07-29", {
      startTime: "09:00",
      title: "B",
    }),
    item("early-a", "2026-07-29", "2026-07-29", {
      startTime: "09:00",
      title: "A",
    }),
  ];
  assert.deepEqual(sortAgendaItems(values).map((entry) => entry.sourceId), [
    "early-a",
    "early-b",
    "late",
    "all-day",
  ]);
});

test("月底月曆矩陣不經 UTC 且多日事件每天可見", () => {
  const cells = agendaMonthMatrix("2026-07", fixtures, { weekStart: "monday" });
  assert.equal(cells.length % 7, 0);
  assert.equal(cells.find((cell) => cell?.date === "2026-07-29").items.length, 2);
  assert.equal(cells.find((cell) => cell?.date === "2026-07-30").items.length, 2);
  assert.equal(cells.find((cell) => cell?.date === "2026-07-31").items.length, 2);
});

test("單日查詢可找到跨日事件", () => {
  assert.deepEqual(
    agendaItemsForDate(fixtures, "2026-07-30").map((entry) => entry.sourceId),
    ["spanning", "tomorrow"],
  );
});

test("重複課表規則會物化到指定週且保留 stable source id", () => {
  const entries = materializeTimetableEntries([
    {
      id: "course-english",
      title: "英文",
      weekday: "wednesday",
      startTime: "10:10",
      endTime: "12:00",
      room: "N001",
      courseColor: "green",
    },
    {
      id: "invalid",
      title: "無效星期",
      weekday: "noday",
      startTime: "10:00",
    },
  ], { reference, weekStart: "monday" });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].startDate, "2026-07-29");
  assert.equal(entries[0].sourceId, "course-english");
  assert.equal(entries[0].metadata.room, "N001");
  assert.equal(entries[0].startTime, "10:10");
});

test("三天內跨年仍維持本地日期", () => {
  const yearEnd = new Date(2026, 11, 31, 23, 59);
  const values = [
    item("jan-1", "2027-01-01"),
    item("jan-2", "2027-01-02"),
    item("jan-3", "2027-01-03"),
  ];
  assert.deepEqual(
    selectAgendaNextThreeDays(values, { reference: yearEnd })
      .map((entry) => entry.sourceId),
    ["jan-1", "jan-2"],
  );
});
