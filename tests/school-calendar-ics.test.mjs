import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  __icsInternals,
  buildSchoolCalendarIcs,
  downloadSchoolCalendarIcs,
  stableSchoolCalendarUid,
} from "../js/school-calendar/ics.js";

const dataset = JSON.parse(await readFile(
  new URL("../data/school-calendars/stust-115.json", import.meta.url),
  "utf8",
));
const stamp = new Date("2026-07-25T00:00:00Z");

function sample({ id, startDate, endDate, title = "測試事件" }) {
  return {
    ...dataset.events[0],
    id,
    title,
    startDate,
    endDate,
    reminderPreset: [7, 0],
  };
}

test("單日全天 ICS 的 DTEND 使用次日", () => {
  const ics = buildSchoolCalendarIcs([
    sample({ id: "single", startDate: "2026-09-14", endDate: "2026-09-14" }),
  ], { dtstamp: stamp });
  assert.match(ics, /DTSTART;VALUE=DATE:20260914/);
  assert.match(ics, /DTEND;VALUE=DATE:20260915/);
});

test("跨月全天 ICS 不少一天也不多一天", () => {
  const ics = buildSchoolCalendarIcs([
    sample({ id: "cross-month", startDate: "2026-08-27", endDate: "2026-09-01" }),
  ], { dtstamp: stamp });
  assert.match(ics, /DTSTART;VALUE=DATE:20260827/);
  assert.match(ics, /DTEND;VALUE=DATE:20260902/);
});

test("跨年全天 ICS 的 DTEND 正確進到次年", () => {
  const ics = buildSchoolCalendarIcs([
    sample({ id: "cross-year", startDate: "2026-12-31", endDate: "2027-01-03" }),
  ], { dtstamp: stamp });
  assert.match(ics, /DTSTART;VALUE=DATE:20261231/);
  assert.match(ics, /DTEND;VALUE=DATE:20270104/);
});

test("ICS UID 對相同事件保持穩定", () => {
  const event = dataset.events[0];
  assert.equal(stableSchoolCalendarUid(event), stableSchoolCalendarUid(structuredClone(event)));
  assert.equal(stableSchoolCalendarUid(event), `${event.id}@flowday.local`);
});

test("ICS 包含 VCALENDAR、VEVENT 與官方來源", () => {
  const ics = buildSchoolCalendarIcs([dataset.events[0]], { dtstamp: stamp });
  const unfolded = ics.replace(/\r\n /g, "");
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /\r\nBEGIN:VEVENT\r\n/);
  assert.match(unfolded, /Flowday 校務行事曆/);
  assert.match(unfolded, /academic\.stust\.edu\.tw/);
  assert.match(unfolded, /官方更新日期：2026-06-10/);
});

test("VALARM 依提醒設定輸出", () => {
  const ics = buildSchoolCalendarIcs([
    sample({ id: "alarm", startDate: "2026-09-14", endDate: "2026-09-14" }),
  ], { dtstamp: stamp });
  assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length, 2);
  assert.match(ics, /TRIGGER:-P7D/);
  assert.match(ics, /TRIGGER:-PT0M/);
});

test("關閉事件提醒後 ICS 不輸出 VALARM", () => {
  const event = {
    ...sample({ id: "no-alarm", startDate: "2026-09-14", endDate: "2026-09-14" }),
    remindersEnabled: false,
  };
  assert.doesNotMatch(buildSchoolCalendarIcs([event], { dtstamp: stamp }), /BEGIN:VALARM/);
});

test("整學期 ICS 只包含選定學期事件", () => {
  const events = dataset.events.filter((event) => event.semester === "115-1");
  const ics = buildSchoolCalendarIcs(events, { dtstamp: stamp });
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, events.length);
  assert.doesNotMatch(ics, /第二學期結束/);
});

test("整學年 ICS 事件數與官方 JSON 一致", () => {
  const ics = buildSchoolCalendarIcs(dataset.events, { dtstamp: stamp });
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, dataset.events.length);
});

test("重複事件 ID 在 ICS 中只輸出一次", () => {
  const event = dataset.events[0];
  const ics = buildSchoolCalendarIcs([event, structuredClone(event)], { dtstamp: stamp });
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 1);
});

test("ICS 不包含私人作業與使用者稱呼", () => {
  const ics = buildSchoolCalendarIcs(dataset.events.slice(0, 2), { dtstamp: stamp });
  assert.doesNotMatch(ics, /小海|assignment|老師公告全文|displayName/i);
});

test("長中文 ICS 行以 UTF-8 安全折行", () => {
  const event = sample({
    id: "long-title",
    startDate: "2026-09-14",
    endDate: "2026-09-14",
    title: "這是一個用來確認中文 UTF-8 行事曆折行不會切斷字元的很長校務事件名稱",
  });
  const lines = buildSchoolCalendarIcs([event], { dtstamp: stamp }).split("\r\n");
  lines.filter(Boolean).forEach((line) => {
    assert.equal(new TextEncoder().encode(line).length <= 75, true, line);
  });
});

test("不支援下載時提供可手動儲存的完整 ICS", () => {
  const result = downloadSchoolCalendarIcs([dataset.events[0]], {
    documentObject: null,
    urlObject: null,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "download-unsupported");
  assert.match(result.content, /BEGIN:VCALENDAR/);
});

test("內部日期工具正確處理月底與年底", () => {
  assert.equal(__icsInternals.addDays("2026-08-31", 1), "2026-09-01");
  assert.equal(__icsInternals.addDays("2026-12-31", 1), "2027-01-01");
});
