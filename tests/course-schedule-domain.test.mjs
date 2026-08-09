import test from "node:test";
import assert from "node:assert/strict";

import {
  courseOccurrenceToTimetableEntry,
  courseWeekNumber,
  materializeCourseOccurrences,
  normalizeCourseOccurrenceException,
  normalizeCourseScheduleRule,
  scheduleRuleAppliesOnDate,
} from "../js/courses/schedule-domain.js";

const USER = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";
const SEMESTER = "33333333-3333-4333-8333-333333333333";
const RULE = "44444444-4444-4444-8444-444444444444";

const semester = Object.freeze({
  id: SEMESTER,
  user_id: USER,
  name: "115-1",
  start_date: "2026-09-07",
  end_date: "2027-01-17",
});

function rule(extra = {}) {
  return {
    id: RULE,
    user_id: USER,
    course_id: COURSE,
    semester_id: SEMESTER,
    weekday: 3,
    start_time: "10:10",
    end_time: "12:00",
    week_pattern: "all",
    location: "N001",
    ...extra,
  };
}

function exception(id, date, type, extra = {}) {
  return {
    id,
    user_id: USER,
    schedule_rule_id: RULE,
    occurrence_date: date,
    exception_type: type,
    ...extra,
  };
}

test("課程規則正規化 weekly、odd、even 與指定週，不修改輸入", () => {
  const input = {
    id: RULE,
    userId: USER,
    courseId: COURSE,
    semesterId: SEMESTER,
    weekday: "星期三",
    startTime: "10:10:00",
    endTime: "12:00:00",
    weekPattern: "weekly",
    room: "N001",
  };
  const before = structuredClone(input);
  const weekly = normalizeCourseScheduleRule(input, { accountId: USER });
  assert.equal(weekly.weekday, 3);
  assert.equal(weekly.week_pattern, "all");
  assert.deepEqual(weekly.week_numbers, []);
  assert.equal(weekly.start_time, "10:10");
  assert.equal(weekly.location, "N001");
  assert.deepEqual(input, before);

  assert.equal(normalizeCourseScheduleRule({ ...rule(), oddWeek: true, week_pattern: undefined }).week_pattern, "odd");
  assert.equal(normalizeCourseScheduleRule({ ...rule(), evenWeek: true, week_pattern: undefined }).week_pattern, "even");
  const specific = normalizeCourseScheduleRule({
    ...rule(),
    week_pattern: "specific",
    week_numbers: [4, 2, 2, 0, 61],
  });
  assert.deepEqual(specific.week_numbers, [2, 4]);
});

test("規則拒絕無效時間、日期與不完整指定週", () => {
  assert.throws(() => normalizeCourseScheduleRule({
    ...rule(),
    end_time: "09:00",
  }), /later/);
  assert.throws(() => normalizeCourseScheduleRule({
    ...rule(),
    valid_from: "2026-13-01",
  }), /valid local date/);
  assert.throws(() => normalizeCourseScheduleRule({
    ...rule(),
    week_pattern: "specific",
    week_numbers: [],
  }), /requires week_numbers/);
});

test("臨時異動可正規化停課、補課、換教室與換時間", () => {
  const cancelled = normalizeCourseOccurrenceException(
    exception("cancel", "2026-09-09", "停課"),
  );
  assert.equal(cancelled.exception_type, "cancelled");
  const makeup = normalizeCourseOccurrenceException(exception(
    "makeup",
    "2026-09-16",
    "補課",
    { replacement_date: "2026-09-18" },
  ));
  assert.equal(makeup.exception_type, "moved");
  assert.equal(makeup.replacement_date, "2026-09-18");
  const room = normalizeCourseOccurrenceException(exception(
    "room",
    "2026-09-23",
    "換教室",
    { replacement_location: "N002" },
  ));
  assert.equal(room.exception_type, "room-change");
  const time = normalizeCourseOccurrenceException(exception(
    "time",
    "2026-09-30",
    "time-change",
    { replacement_start_time: "13:00", replacement_end_time: "14:50" },
  ));
  assert.equal(time.exception_type, "moved");
  assert.equal(time.replacement_date, "2026-09-30");
  assert.throws(() => normalizeCourseOccurrenceException(exception(
    "room-invalid",
    "2026-09-23",
    "room-change",
  )), /replacement_location/);

  const changedToCancelled = normalizeCourseOccurrenceException({
    exception_type: "cancelled",
  }, {
    existing: {
      ...makeup,
      replacement_start_time: "13:00",
      replacement_end_time: "15:00",
      replacement_location: "N005",
    },
  });
  assert.equal(changedToCancelled.exception_type, "cancelled");
  assert.equal(changedToCancelled.replacement_date, null);
  assert.equal(changedToCancelled.replacement_start_time, null);
  assert.equal(changedToCancelled.replacement_location, null);
});

test("學期週次以本地日期計算，單雙週與指定週不互相混用", () => {
  assert.equal(courseWeekNumber("2026-09-07", semester.start_date), 1);
  assert.equal(courseWeekNumber("2026-09-13", semester.start_date), 1);
  assert.equal(courseWeekNumber("2026-09-14", semester.start_date), 2);
  assert.equal(courseWeekNumber("2026-09-06", semester.start_date), null);
  assert.equal(scheduleRuleAppliesOnDate(rule({ week_pattern: "odd" }), "2026-09-09", { semester }), true);
  assert.equal(scheduleRuleAppliesOnDate(rule({ week_pattern: "odd" }), "2026-09-16", { semester }), false);
  assert.equal(scheduleRuleAppliesOnDate(rule({ week_pattern: "even" }), "2026-09-16", { semester }), true);
  assert.equal(scheduleRuleAppliesOnDate(rule({
    week_pattern: "specific",
    week_numbers: [2, 4],
  }), "2026-09-30", { semester }), true);
});

test("weekly、odd、even、specific 物化為正確堂次", () => {
  const options = {
    semesters: [semester],
    courses: [{ id: COURSE, name: "視覺設計", color: "blue" }],
    startDate: "2026-09-07",
    endDate: "2026-10-04",
  };
  const weekly = materializeCourseOccurrences({ rules: [rule()], ...options });
  assert.deepEqual(weekly.occurrences.map((item) => item.date), [
    "2026-09-09",
    "2026-09-16",
    "2026-09-23",
    "2026-09-30",
  ]);
  const odd = materializeCourseOccurrences({ rules: [rule({ week_pattern: "odd" })], ...options });
  assert.deepEqual(odd.occurrences.map((item) => item.date), ["2026-09-09", "2026-09-23"]);
  const even = materializeCourseOccurrences({ rules: [rule({ week_pattern: "even" })], ...options });
  assert.deepEqual(even.occurrences.map((item) => item.date), ["2026-09-16", "2026-09-30"]);
  const specific = materializeCourseOccurrences({
    rules: [rule({ week_pattern: "specific", week_numbers: [2, 4] })],
    ...options,
  });
  assert.deepEqual(specific.occurrences.map((item) => item.date), ["2026-09-16", "2026-09-30"]);
});

test("例外優先順序為停課、改期、換教室、線上，並保留警示", () => {
  const exceptions = [
    exception("room-same", "2026-09-09", "room-change", {
      replacement_location: "N003",
      revision: 9,
    }),
    exception("cancel-same", "2026-09-09", "cancelled", { revision: 1 }),
    exception("moved", "2026-09-16", "moved", {
      replacement_date: "2026-09-18",
      replacement_start_time: "18:00",
      replacement_end_time: "20:00",
      replacement_location: "N005",
    }),
    exception("room", "2026-09-23", "room-change", {
      replacement_location: "N002",
    }),
    exception("time", "2026-09-30", "time-change", {
      replacement_start_time: "13:00",
      replacement_end_time: "14:50",
    }),
  ];
  const result = materializeCourseOccurrences({
    rules: [rule()],
    exceptions,
    semesters: [semester],
    courses: [{ id: COURSE, name: "視覺設計" }],
    startDate: "2026-09-07",
    endDate: "2026-10-01",
  });
  assert.equal(result.occurrences.length, 4);
  assert.equal(result.occurrences[0].cancelled, true);
  assert.equal(result.occurrences[0].exceptionId, "cancel-same");
  assert.equal(result.occurrences[1].date, "2026-09-18");
  assert.equal(result.occurrences[1].originalDate, "2026-09-16");
  assert.equal(result.occurrences[1].startTime, "18:00");
  assert.equal(result.occurrences[1].location, "N005");
  assert.equal(result.occurrences[2].location, "N002");
  assert.equal(result.occurrences[3].date, "2026-09-30");
  assert.equal(result.occurrences[3].startTime, "13:00");
  assert.equal(result.issues.some((item) => item.code === "duplicate-occurrence-exception"), true);
});

test("改期原日不在查詢範圍時，補課日仍可物化", () => {
  const result = materializeCourseOccurrences({
    rules: [rule()],
    exceptions: [exception("move-across", "2026-09-30", "moved", {
      replacement_date: "2026-10-02",
    })],
    semesters: [semester],
    startDate: "2026-10-02",
    endDate: "2026-10-02",
  });
  assert.equal(result.occurrences.length, 1);
  assert.equal(result.occurrences[0].date, "2026-10-02");
  assert.equal(result.occurrences[0].originalDate, "2026-09-30");
});

test("跨月與跨年物化不使用 UTC 工作日期", () => {
  const crossYearSemester = {
    ...semester,
    start_date: "2026-12-21",
    end_date: "2027-01-31",
  };
  const result = materializeCourseOccurrences({
    rules: [rule({ weekday: 5 })],
    semesters: [crossYearSemester],
    startDate: "2026-12-28",
    endDate: "2027-01-05",
  });
  assert.deepEqual(result.occurrences.map((item) => item.date), ["2027-01-01"]);
  assert.equal(result.occurrences[0].weekNumber, 2);
});

test("物化結果 stable id 且重複執行 idempotent", () => {
  const inputRules = [rule()];
  const inputExceptions = [exception("room", "2026-09-09", "room-change", {
    replacement_location: "N002",
  })];
  const before = structuredClone({ inputRules, inputExceptions });
  const options = {
    rules: inputRules,
    exceptions: inputExceptions,
    semesters: [semester],
    startDate: "2026-09-09",
    endDate: "2026-09-09",
  };
  const first = materializeCourseOccurrences(options);
  const second = materializeCourseOccurrences(options);
  assert.deepEqual(first, second);
  assert.equal(first.occurrences[0].id, `course-occurrence:${RULE}:2026-09-09`);
  assert.deepEqual({ inputRules, inputExceptions }, before);
});

test("取消堂次可依使用情境排除，Agenda 轉換不虛構課名", () => {
  const result = materializeCourseOccurrences({
    rules: [rule()],
    exceptions: [exception("cancel", "2026-09-09", "cancelled")],
    semesters: [semester],
    courses: [{ id: COURSE, name: "視覺設計", color: "blue" }],
    startDate: "2026-09-09",
    includeCancelled: false,
  });
  assert.equal(result.occurrences.length, 0);

  const visible = materializeCourseOccurrences({
    rules: [rule()],
    semesters: [semester],
    courses: [{ id: COURSE, name: "視覺設計", color: "blue" }],
    startDate: "2026-09-09",
  }).occurrences[0];
  const entry = courseOccurrenceToTimetableEntry(visible);
  assert.equal(entry.title, "視覺設計");
  assert.equal(entry.metadata.weekNumber, 1);
  assert.equal(entry.statusLabel, "正常上課");
  assert.equal(entry.type, "course-session");
  assert.deepEqual(entry.weeks, []);
  assert.throws(() => courseOccurrenceToTimetableEntry({
    ...visible,
    courseName: "",
  }), /verified course name/);
});

test("無學期 anchor 的單雙週不推測資料", () => {
  const result = materializeCourseOccurrences({
    rules: [{ ...rule({ week_pattern: "odd" }), semester_id: null }],
    startDate: "2026-09-07",
    endDate: "2026-09-30",
  });
  assert.equal(result.occurrences.length, 0);
  assert.equal(result.issues.some((item) => item.code === "missing-week-anchor"), true);
});
