import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  SCHOOL_CALENDAR_DATA_VERSION,
  SCHOOL_CALENDAR_SCHEMA_VERSION,
  SCHOOL_EVENT_AUDIENCES,
  SCHOOL_EVENT_CATEGORIES,
} from "../js/school-calendar/constants.js";
import {
  isValidIsoDate,
  rocYearToGregorian,
  validateSchoolCalendarDataset,
} from "../js/school-calendar/schema.js";

const dataset = JSON.parse(await readFile(
  new URL("../data/school-calendars/stust-115.json", import.meta.url),
  "utf8",
));

test("官方 115 學年度 JSON 符合 schema", () => {
  const result = validateSchoolCalendarDataset(dataset);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.eventErrors, []);
});

test("民國 115 年轉為 2026 年", () => {
  assert.equal(rocYearToGregorian(115), 2026);
});

test("民國 116 年轉為 2027 年", () => {
  assert.equal(rocYearToGregorian("116"), 2027);
});

test("官方資料涵蓋 2026-08-01 到 2027-07-31", () => {
  assert.equal(dataset.coverageStart, "2026-08-01");
  assert.equal(dataset.coverageEnd, "2027-07-31");
  assert.equal(dataset.events[0].startDate, dataset.coverageStart);
  assert.equal(dataset.events.at(-1).endDate, dataset.coverageEnd);
});

test("所有校務事件都是有效全天日期區間", () => {
  dataset.events.forEach((event) => {
    assert.equal(event.allDay, true, event.id);
    assert.equal(isValidIsoDate(event.startDate), true, event.id);
    assert.equal(isValidIsoDate(event.endDate), true, event.id);
    assert.equal(event.startDate <= event.endDate, true, event.id);
  });
});

test("跨月選課區間保留官方起訖日期", () => {
  const event = dataset.events.find((item) =>
    item.id === "stust-115-semester-1-course-selection-stage-1"
  );
  assert.equal(event.startDate, "2026-08-27");
  assert.equal(event.endDate, "2026-09-01");
  assert.equal(event.sourceOccurrences.length, 2);
});

test("跨年在職專班期末考拆成不連續事件", () => {
  const events = dataset.events.filter((event) =>
    event.sourceText === "12/18, 1/2~3 期末考試(在職專班)"
  );
  assert.deepEqual(events.map((event) => [event.startDate, event.endDate]), [
    ["2026-12-18", "2026-12-18"],
    ["2027-01-02", "2027-01-03"],
  ]);
  assert.equal(events.every((event) => event.sourceDerivation === "split-non-contiguous-dates"), true);
});

test("所有事件可追溯至 PDF 頁碼與原文", () => {
  dataset.events.forEach((event) => {
    assert.equal([1, 2].includes(event.sourcePage), true, event.id);
    assert.equal(Boolean(event.sourcePosition), true, event.id);
    assert.equal(Boolean(event.sourceText), true, event.id);
    assert.equal(Boolean(event.sourceTextFingerprint), true, event.id);
    assert.equal(event.sourceUrl, dataset.sourceUrl);
  });
});

test("正式 JSON 不包含仍待確認的無日期項目", () => {
  assert.equal(dataset.events.some((event) => event.needsConfirmation), false);
  assert.equal(dataset.sourceAudit.unresolvedSourceItems.length, 2);
  assert.equal(dataset.sourceAudit.unresolvedSourceItems.every((item) =>
    item.needsConfirmation && item.sourceText.includes("原住民族歲時祭儀")
  ), true);
});

test("PDF 稽核計數與正式事件計數有明確拆分紀錄", () => {
  assert.equal(dataset.sourceAudit.printedDatedItemCount, 75);
  assert.equal(dataset.sourceAudit.uniqueDatedSourceItemCount, 69);
  assert.equal(dataset.sourceAudit.duplicatePrintedOccurrences, 6);
  assert.equal(dataset.sourceAudit.splitSourceItems.length, 3);
  assert.equal(dataset.events.length, 72);
});

test("事件 category 僅使用校務行事曆允許值", () => {
  dataset.events.forEach((event) => {
    assert.equal(SCHOOL_EVENT_CATEGORIES.includes(event.category), true, event.id);
  });
});

test("不同學制 audience 完整保留", () => {
  const present = new Set(dataset.events.flatMap((event) => event.audience));
  SCHOOL_EVENT_AUDIENCES.forEach((audience) => {
    assert.equal(present.has(audience), true, audience);
  });
});

test("研究所、EMBA、進修部與畢業班專屬事件沒有被刪除", () => {
  for (const audience of ["graduate", "emba", "continuing-education", "graduating-student"]) {
    assert.equal(dataset.events.some((event) =>
      event.audience.includes(audience) && !event.audience.includes("all")
    ), true, audience);
  }
});

test("資料版本與官方更新日集中一致", () => {
  assert.equal(dataset.schemaVersion, SCHOOL_CALENDAR_SCHEMA_VERSION);
  assert.equal(dataset.sourceRevision, SCHOOL_CALENDAR_DATA_VERSION);
  assert.equal(dataset.sourceUpdatedAt, "2026-06-10");
  assert.equal(dataset.events.every((event) =>
    event.sourceRevision === dataset.sourceRevision
    && event.sourceUpdatedAt === dataset.sourceUpdatedAt
  ), true);
});

test("重要第一、第二學期事件皆存在", () => {
  const titles = dataset.events.map((event) => event.title);
  for (const title of [
    "第一學期開始",
    "第一學期正式上課",
    "第一學期期中考試",
    "第一學期期末考試",
    "第一學期結束",
    "第二學期開始",
    "第二學期正式上課",
    "第二學期期中考試",
    "畢業典禮",
    "第二學期期末考試",
    "第二學期結束",
  ]) {
    assert.equal(titles.some((value) => value.startsWith(title)), true, title);
  }
});
