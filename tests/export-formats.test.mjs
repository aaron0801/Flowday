import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFlowdayCsv,
  buildFlowdayIcs,
  buildReadableSemesterSummary,
  flowdayIcsEventCount,
} from "../js/data/export-formats.js";

function snapshot() {
  return {
    courses: [
      {
        id: "course-design",
        name: "家具設計",
        teacher: "林老師",
        room: "D301",
        semester_id: "semester-115-1",
      },
      {
        id: "course-english",
        name: "英文",
        teacher: "陳老師",
        semester_id: "semester-115-2",
      },
    ],
    things: [
      {
        id: "assignment-1",
        type: "assignment",
        title: "期末模型",
        course_id: "course-design",
        semester_id: "semester-115-1",
        status: "in-progress",
        due_date: "2026-12-30",
        due_time: "23:59",
      },
      {
        id: "exam-1",
        type: "exam",
        title: "材料學期末考",
        course_id: "course-design",
        semester_id: "semester-115-1",
        status: "planned",
        start_date: "2027-01-05",
        start_time: "09:00",
      },
      {
        id: "assignment-2",
        type: "assignment",
        title: "英文簡報",
        course_id: "course-english",
        semester_id: "semester-115-2",
        status: "not-started",
        due_date: "2027-05-01",
      },
    ],
    assignments: [
      {
        id: "assignment-1",
        title: "不可重複的舊投影",
        course_id: "course-design",
        status: "in-progress",
      },
      {
        id: "legacy-assignment",
        title: "舊版相容作業",
        course_id: "course-design",
        status: "not-started",
        due_date: "2026-11-01",
        has_time: false,
      },
    ],
    item_blocks: [
      { id: "block-1", thing_id: "assignment-1", completed: true },
      { id: "block-2", thing_id: "assignment-1", completed: false },
    ],
  };
}

test("CSV 包含課程、canonical 作業、考試與未投影的舊版作業", () => {
  const csv = buildFlowdayCsv(snapshot());
  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.match(csv, /"課程","家具設計"/);
  assert.match(csv, /"作業","期末模型"/);
  assert.match(csv, /"考試","材料學期末考"/);
  assert.match(csv, /"作業","舊版相容作業"/);
  assert.equal((csv.match(/期末模型/g) ?? []).length, 1);
  assert.doesNotMatch(csv, /不可重複的舊投影/);
});

test("CSV 中可能觸發試算表公式的內容會被中和", () => {
  const data = snapshot();
  data.courses[0].name = "=HYPERLINK(\"https://bad.example\")";
  const csv = buildFlowdayCsv(data);
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/bad\.example""\)"/);
  assert.doesNotMatch(csv, /,"=HYPERLINK/);
});

test("學期摘要只包含指定學期並呈現課程、老師、教室與進度", () => {
  const summary = buildReadableSemesterSummary(snapshot(), {
    semesterId: "semester-115-1",
    generatedAt: "2026-08-03T08:00:00.000Z",
  });
  assert.match(summary, /範圍：semester-115-1/);
  assert.match(summary, /課程：1 門/);
  assert.match(summary, /作業：2 份/);
  assert.match(summary, /考試：1 場/);
  assert.match(summary, /## 家具設計/);
  assert.match(summary, /老師：林老師/);
  assert.match(summary, /教室：D301/);
  assert.match(summary, /期末模型｜in-progress｜2026-12-30｜1\/2 項/);
  assert.doesNotMatch(summary, /英文簡報|陳老師/);
});

test("學期摘要會列出沒有課程的 canonical 項目", () => {
  const data = snapshot();
  data.things.push({
    id: "personal-reminder",
    type: "reminder",
    title: "準備學生證",
    status: "planned",
  });
  const summary = buildReadableSemesterSummary(data);
  assert.match(summary, /## 未分類內容/);
  assert.match(summary, /\[提醒\] 準備學生證/);
});

test("ICS 全天單日與跨月區間使用結束日次日", () => {
  const data = snapshot();
  data.things = [{
    id: "single-day",
    type: "personal-event",
    title: "作品拍攝",
    status: "planned",
    start_date: "2026-08-31",
    end_date: "2026-09-02",
    all_day: true,
  }];
  data.assignments = [];
  const ics = buildFlowdayIcs(data, { dtstamp: new Date("2026-08-01T00:00:00Z") });
  assert.match(ics, /DTSTART;VALUE=DATE:20260831/);
  assert.match(ics, /DTEND;VALUE=DATE:20260903/);
  assert.equal(flowdayIcsEventCount(data), 1);
});

test("ICS 定時事件、穩定 UID 與提醒不包含私人公告或備註", () => {
  const data = snapshot();
  data.things = [{
    id: "exam-timed",
    type: "exam",
    title: "期末考",
    course_id: "course-design",
    status: "planned",
    start_date: "2027-01-05",
    start_time: "09:00",
    end_date: "2027-01-05",
    end_time: "11:00",
    notes: "私人備註不可匯出",
    source_text: "老師公告全文不可匯出",
  }];
  data.assignments = [];
  data.thing_reminders = [{
    id: "reminder-1",
    thing_id: "exam-timed",
    trigger_type: "relative",
    offset_minutes: 1440,
    enabled: true,
  }];
  const options = { dtstamp: new Date("2026-08-01T00:00:00Z") };
  const first = buildFlowdayIcs(data, options);
  const second = buildFlowdayIcs(data, options);
  assert.equal(first, second);
  assert.match(first, /UID:flowday-exam-exam-timed@flowday\.local/);
  assert.match(first, /DTSTART;TZID=Asia\/Taipei:20270105T090000/);
  assert.match(first, /DTEND;TZID=Asia\/Taipei:20270105T110000/);
  assert.match(first, /TRIGGER:-P1D/);
  assert.doesNotMatch(first, /私人備註|老師公告全文/);
});

test("ICS 排除刪除或沒有日期的項目", () => {
  const data = snapshot();
  data.things = [
    { id: "no-date", type: "assignment", title: "無日期", status: "not-started" },
    {
      id: "deleted",
      type: "assignment",
      title: "已刪除",
      due_date: "2026-09-01",
      deleted_at: "2026-08-01T00:00:00Z",
    },
  ];
  data.assignments = [];
  const ics = buildFlowdayIcs(data);
  assert.equal(flowdayIcsEventCount(data), 0);
  assert.doesNotMatch(ics, /無日期|已刪除|BEGIN:VEVENT/);
});
