import test from "node:test";
import assert from "node:assert/strict";
import {
  dateFromOffset,
  getDayDistance,
  isToday,
  isTomorrow,
  localDateKey,
  parseLocalDate,
  todayKey,
  tomorrowKey,
} from "../js/utils/date.js";

test("本地日期鍵不經 UTC 轉換", () => {
  const taipeiMidnight = new Date("2026-07-24T00:05:00+08:00");
  assert.equal(localDateKey(taipeiMidnight), "2026-07-24");
});

test("今天、明天與後天", () => {
  const reference = new Date(2026, 6, 24, 23, 59);
  assert.equal(todayKey(reference), "2026-07-24");
  assert.equal(tomorrowKey(reference), "2026-07-25");
  assert.equal(dateFromOffset(2, "12:00", reference), "2026-07-26T12:00");
});

test("月底、跨月與跨年", () => {
  assert.equal(tomorrowKey(new Date(2026, 6, 31, 23, 59)), "2026-08-01");
  assert.equal(tomorrowKey(new Date(2026, 11, 31, 23, 59)), "2027-01-01");
});

test("00:00 與 23:59 屬於同一本地工作日期", () => {
  assert.equal(localDateKey(parseLocalDate("2026-07-24T00:00")), "2026-07-24");
  assert.equal(localDateKey(parseLocalDate("2026-07-24T23:59")), "2026-07-24");
});

test("今天與明天判斷接受日期鍵及日期時間", () => {
  const reference = new Date(2026, 6, 24, 12, 0);
  assert.equal(isToday("2026-07-24", reference), true);
  assert.equal(isTomorrow("2026-07-25T23:59", reference), true);
  assert.equal(isTomorrow("2026-07-26", reference), false);
});

test("日距離跨月仍以本地日期計算", () => {
  const reference = new Date(2026, 6, 31, 23, 59);
  assert.equal(getDayDistance("2026-08-01T00:00", reference), 1);
  assert.equal(getDayDistance("2026-07-30T23:59", reference), -1);
});
