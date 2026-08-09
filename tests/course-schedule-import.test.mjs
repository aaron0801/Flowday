import test from "node:test";
import assert from "node:assert/strict";

import {
  detectCourseImportCapability,
  parseDelimitedCourseRows,
  parseIcsCourseEvents,
} from "../js/courses/import-parsers.js";
import {
  buildPreviousSemesterScheduleDraft,
  confirmCourseScheduleDraft,
  previewCourseScheduleImport,
  stableCourseImportId,
} from "../js/courses/import-plans.js";
import { transactionPlanMutations } from "../js/data/transaction-plans.js";

const USER = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";
const OTHER_COURSE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SEMESTER = "33333333-3333-4333-8333-333333333333";
const NEXT_SEMESTER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const courses = Object.freeze([
  { id: COURSE, user_id: USER, name: "視覺設計", color: "blue" },
  { id: OTHER_COURSE, user_id: USER, name: "英文", color: "green" },
]);
const semesters = Object.freeze([{
  id: SEMESTER,
  user_id: USER,
  name: "115-1",
  start_date: "2026-09-07",
  end_date: "2027-01-17",
}, {
  id: NEXT_SEMESTER,
  user_id: USER,
  name: "115-2",
  start_date: "2027-02-22",
  end_date: "2027-06-27",
}]);

function options(extra = {}) {
  return {
    accountId: USER,
    courses,
    semesters,
    ...extra,
  };
}

function csv(lines) {
  return [
    "課程,學期,星期,開始時間,結束時間,週別,指定週,開始日期,結束日期,教室,線上連結",
    ...lines,
  ].join("\n");
}

test("格式偵測只允許 CSV、TSV 與 ICS，Excel 明確回報未支援", () => {
  assert.deepEqual(detectCourseImportCapability({ fileName: "schedule.csv" }), {
    supported: true,
    format: "csv",
    code: null,
    reason: "",
  });
  assert.equal(detectCourseImportCapability({ fileName: "schedule.tsv" }).format, "tsv");
  assert.equal(detectCourseImportCapability({ mimeType: "text/calendar" }).format, "ics");
  const excel = detectCourseImportCapability({
    fileName: "schedule.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  assert.equal(excel.supported, false);
  assert.equal(excel.code, "excel-parser-unavailable");
  assert.match(excel.reason, /另存為 CSV/);
});

test("Excel 預覽不建立假資料或 transaction plan", () => {
  const result = previewCourseScheduleImport({
    ...options(),
    fileName: "課表.xlsx",
    source: "不是可解析的 Excel",
  });
  assert.equal(result.status, "unsupported");
  assert.equal(result.records.length, 0);
  assert.equal(result.transactionPlan, null);
  assert.equal(result.requiresConfirmation, false);
});

test("缺少目前帳號或傳入其他帳號課程時不產生跨帳號 plan", () => {
  const source = csv(["視覺設計,115-1,三,09:00,10:00,每週,,2026-09-07,2027-01-17,N001,"]);
  const noAccount = previewCourseScheduleImport({
    courses,
    semesters,
    fileName: "schedule.csv",
    source,
  });
  assert.equal(noAccount.status, "invalid");
  assert.equal(noAccount.issues[0].code, "missing-active-account");
  assert.equal(noAccount.transactionPlan, null);

  const anotherAccount = previewCourseScheduleImport({
    ...options({
      courses: [{ id: COURSE, user_id: "other-user", name: "視覺設計" }],
      semesters,
    }),
    fileName: "schedule.csv",
    source,
  });
  assert.equal(anotherAccount.status, "invalid");
  assert.match(anotherAccount.rows[0].issues[0].message, /找不到課程/);
});

test("CSV parser 支援引號、逗號與欄位內換行並保留來源列", () => {
  const parsed = parseDelimitedCourseRows('name,room,note\n"視覺,設計",N001,"第一行\n第二行"');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[1].rowNumber, 2);
  assert.deepEqual(parsed.rows[1].values, ["視覺,設計", "N001", "第一行\n第二行"]);
  assert.match(parsed.rows[1].sourceText, /第一行\n第二行/);
});

test("未結束引號保留錯誤列且不建立可執行資料", () => {
  const source = "課程,星期,開始時間,結束時間\n視覺設計,三,09:00,\"10:00";
  const result = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source,
  });
  assert.equal(result.status, "invalid");
  assert.equal(result.rows[0].status, "error");
  assert.equal(result.records.length, 0);
  assert.equal(result.rows[0].issues[0].code, "unterminated-quoted-field");
});

test("CSV 產生正規化 canonical rule 與既有 transaction contract", () => {
  const result = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source: csv(["視覺設計,115-1,星期三,9:00,10:50,每週,,2026-09-07,2027-01-17,N001,"]),
  });
  assert.equal(result.status, "ready");
  assert.deepEqual(result.counts, {
    sourceRows: 1,
    ready: 1,
    updates: 0,
    duplicates: 0,
    errors: 0,
  });
  const rule = result.records[0].entity;
  assert.equal(rule.course_id, COURSE);
  assert.equal(rule.semester_id, SEMESTER);
  assert.equal(rule.weekday, 3);
  assert.equal(rule.start_time, "09:00");
  assert.equal(rule.end_time, "10:50");
  assert.equal(rule.week_pattern, "all");
  assert.equal(rule.location, "N001");
  assert.equal(result.transactionPlan.operations[0].entityType, "course_schedule_rules");
  const mutations = transactionPlanMutations({
    get: () => null,
    mutateBatch: async () => [],
  }, result.transactionPlan);
  assert.equal(mutations.length, 1);
  assert.equal(mutations[0].operation, "upsert");
});

test("TSV 與指定週匯入不建立第二套資料模型", () => {
  const result = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.tsv",
    source: [
      "course_id\tsemester_id\tweekday\tstart_time\tend_time\tweek_pattern\tweek_numbers",
      `${COURSE}\t${SEMESTER}\t5\t13:00\t15:00\tspecific\t1、3、5`,
    ].join("\n"),
  });
  assert.equal(result.status, "ready");
  assert.deepEqual(result.records[0].entity.week_numbers, [1, 3, 5]);
  assert.deepEqual(Object.keys(result.transactionPlan.operations[0]).sort(), [
    "action", "entityType", "id", "value",
  ]);
});

test("批次預覽保留錯誤列並允許有效列形成 partial plan", () => {
  const result = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source: csv([
      "視覺設計,115-1,三,09:00,10:00,每週,,2026-09-07,2027-01-17,N001,",
      "不存在課程,115-1,四,13:00,12:00,每週,,2026-09-07,2027-01-17,N002,",
    ]),
  });
  assert.equal(result.status, "partial");
  assert.equal(result.records.length, 1);
  assert.equal(result.rows[0].status, "ready");
  assert.equal(result.rows[1].status, "error");
  assert.match(result.rows[1].issues[0].message, /找不到課程/);
  assert.match(result.rows[1].sourceText, /不存在課程/);
  assert.equal(result.transactionPlan.operations.length, 1);
});

test("欄位驗證以使用者可理解文字回報，不直接暴露技術錯誤", () => {
  const result = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source: csv(["視覺設計,115-1,三,09:00,08:00,每週,,2026-09-07,2027-01-17,,"]),
  });
  assert.equal(result.status, "invalid");
  assert.match(result.rows[0].issues[0].message, /結束時間必須晚於開始時間/);
  assert.doesNotMatch(result.rows[0].issues[0].message, /end_time/);
});

test("缺少表頭或重複表頭時不猜欄位", () => {
  const missing = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source: "課程,星期,開始時間\n視覺設計,三,09:00",
  });
  assert.equal(missing.status, "invalid");
  assert.equal(missing.transactionPlan, null);
  assert.equal(missing.issues.some((item) => item.code === "missing-required-headers"), true);

  const duplicate = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source: "課程,星期,開始時間,start_time,結束時間\n視覺設計,三,09:00,09:30,10:00",
  });
  assert.equal(duplicate.status, "invalid");
  assert.equal(duplicate.issues.some((item) => item.code === "duplicate-course-import-headers"), true);
});

test("同名課程有多筆時要求明確 ID，不任意挑選", () => {
  const result = previewCourseScheduleImport({
    ...options({ courses: [...courses, { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "視覺設計" }] }),
    fileName: "schedule.csv",
    source: csv(["視覺設計,115-1,三,09:00,10:00,每週,,2026-09-07,2027-01-17,,"]),
  });
  assert.equal(result.status, "invalid");
  assert.equal(result.rows[0].issues[0].code, "ambiguous-course-name");
});

test("stable ID 為有效 UUID、相同輸入穩定且不同時段不同", () => {
  const first = stableCourseImportId("schedule", [USER, COURSE, "3", "09:00"]);
  const second = stableCourseImportId("schedule", [USER, COURSE, "3", "09:00"]);
  const changed = stableCourseImportId("schedule", [USER, COURSE, "3", "10:00"]);
  assert.equal(first, second);
  assert.notEqual(first, changed);
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("批次內相同規則只建立一次", () => {
  const row = "視覺設計,115-1,三,09:00,10:00,每週,,2026-09-07,2027-01-17,N001,";
  const result = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source: csv([row, row]),
  });
  assert.equal(result.records.length, 1);
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.transactionPlan.operations.length, 1);
  assert.equal(result.rows[1].status, "duplicate");
});

test("既有相同內容不建立 mutation，相同 identity 的教室變更則保留原 ID 更新", () => {
  const baseline = previewCourseScheduleImport({
    ...options(),
    fileName: "schedule.csv",
    source: csv(["視覺設計,115-1,三,09:00,10:00,每週,,2026-09-07,2027-01-17,N001,"]),
  }).records[0].entity;
  const existing = { ...baseline, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", revision: 7 };
  const duplicate = previewCourseScheduleImport({
    ...options({ existingRules: [existing] }),
    fileName: "schedule.csv",
    source: csv(["視覺設計,115-1,三,09:00,10:00,每週,,2026-09-07,2027-01-17,N001,"]),
  });
  assert.equal(duplicate.status, "duplicate");
  assert.equal(duplicate.transactionPlan, null);

  const updated = previewCourseScheduleImport({
    ...options({ existingRules: [existing] }),
    fileName: "schedule.csv",
    source: csv(["視覺設計,115-1,三,09:00,10:00,每週,,2026-09-07,2027-01-17,N009,"]),
  });
  assert.equal(updated.status, "ready");
  assert.equal(updated.counts.updates, 1);
  assert.equal(updated.records[0].entity.id, existing.id);
  assert.equal(updated.records[0].entity.location, "N009");
  assert.equal(updated.records[0].entity.revision, 7);
});

test("ICS 每週課程解析 Asia/Taipei、UNTIL、折行與教室", () => {
  const source = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:visual-design@example.edu",
    "SUMMARY:視覺設計",
    "DTSTART;TZID=Asia/Taipei:20260909T090000",
    "DTEND;TZID=Asia/Taipei:20260909T105000",
    "RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20270113T105000",
    "LOCATION:N00",
    " 1",
    `X-FLOWDAY-SEMESTER-ID:${SEMESTER}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const parsed = parseIcsCourseEvents(source);
  assert.equal(parsed.events.length, 1);
  assert.equal(parsed.events[0].properties.LOCATION[0].value, "N001");
  const result = previewCourseScheduleImport({ ...options(), fileName: "course.ics", source });
  assert.equal(result.status, "ready");
  const rule = result.records[0].entity;
  assert.equal(rule.course_id, COURSE);
  assert.equal(rule.weekday, 3);
  assert.equal(rule.start_time, "09:00");
  assert.equal(rule.valid_from, "2026-09-09");
  assert.equal(rule.valid_until, "2027-01-13");
  assert.equal(rule.location, "N001");
});

test("ICS 必須有完整 VCALENDAR，空行事曆有可理解錯誤", () => {
  const bareEvent = previewCourseScheduleImport({
    ...options(),
    fileName: "bare.ics",
    source: "BEGIN:VEVENT\nSUMMARY:視覺設計\nEND:VEVENT",
  });
  assert.equal(bareEvent.status, "invalid");
  assert.equal(bareEvent.issues[0].code, "invalid-ics-container");

  const empty = previewCourseScheduleImport({
    ...options(),
    fileName: "empty.ics",
    source: "BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR",
  });
  assert.equal(empty.status, "invalid");
  assert.equal(empty.issues[0].code, "empty-ics-calendar");
});

test("ICS 每兩週規則必須有學期 anchor 並精確映射單雙週", () => {
  const body = (semesterLine = "") => [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "SUMMARY:視覺設計",
    "DTSTART;TZID=Asia/Taipei:20260909T090000",
    "DTEND;TZID=Asia/Taipei:20260909T100000",
    "RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4",
    semesterLine,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean).join("\n");
  const valid = previewCourseScheduleImport({
    ...options(),
    fileName: "odd.ics",
    source: body(`X-FLOWDAY-SEMESTER-ID:${SEMESTER}`),
  });
  assert.equal(valid.records[0].entity.week_pattern, "odd");
  assert.equal(valid.records[0].entity.valid_until, "2026-10-21");

  const invalid = previewCourseScheduleImport({
    ...options(),
    fileName: "odd.ics",
    source: body(),
  });
  assert.equal(invalid.status, "invalid");
  assert.match(invalid.rows[0].issues[0].message, /缺少學期起始日/);
});

test("ICS 不轉換 UTC 或不明時區，也不接受非每週 recurrence", () => {
  const event = (startLine, rrule = "RRULE:FREQ=WEEKLY;COUNT=2") => [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "SUMMARY:視覺設計",
    startLine,
    "DTEND:20260909T100000",
    rrule,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const utc = previewCourseScheduleImport({
    ...options(),
    fileName: "utc.ics",
    source: event("DTSTART:20260909T090000Z"),
  });
  assert.equal(utc.status, "invalid");
  assert.match(utc.rows[0].issues[0].message, /UTC/);

  const daily = previewCourseScheduleImport({
    ...options(),
    fileName: "daily.ics",
    source: event("DTSTART:20260909T090000", "RRULE:FREQ=DAILY;COUNT=2"),
  });
  assert.equal(daily.status, "invalid");
  assert.match(daily.rows[0].issues[0].message, /每週/);
});

test("ICS 重複規則沒有 UNTIL、COUNT 或學期時保持錯誤", () => {
  const source = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "SUMMARY:視覺設計",
    "DTSTART:20260909T090000",
    "DTEND:20260909T100000",
    "RRULE:FREQ=WEEKLY",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const result = previewCourseScheduleImport({ ...options(), fileName: "open.ics", source });
  assert.equal(result.status, "invalid");
  assert.match(result.rows[0].issues[0].message, /缺少 UNTIL、COUNT/);
});

test("ICS EXDATE 產生 canonical 停課例外且 transaction 順序先規則後例外", () => {
  const source = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "SUMMARY:視覺設計",
    `X-FLOWDAY-SEMESTER-ID:${SEMESTER}`,
    "DTSTART:20260909T090000",
    "DTEND:20260909T100000",
    "RRULE:FREQ=WEEKLY;COUNT=4",
    "EXDATE;VALUE=DATE:20260923",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const result = previewCourseScheduleImport({ ...options(), fileName: "exceptions.ics", source });
  assert.equal(result.status, "ready");
  assert.deepEqual(result.records.map((record) => record.entityType), [
    "course_schedule_rules",
    "course_occurrence_exceptions",
  ]);
  assert.equal(result.records[1].entity.exception_type, "cancelled");
  assert.equal(result.records[1].entity.occurrence_date, "2026-09-23");
  assert.equal(result.records[1].entity.schedule_rule_id, result.records[0].entity.id);
});

test("ICS EXDATE 遇到既有手動 ID 規則會重新指向既有 ID", () => {
  const baseSource = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "SUMMARY:視覺設計",
    `X-FLOWDAY-SEMESTER-ID:${SEMESTER}`,
    "DTSTART:20260909T090000",
    "DTEND:20260909T100000",
    "RRULE:FREQ=WEEKLY;COUNT=4",
    "EXDATE:20260923T090000",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const first = previewCourseScheduleImport({ ...options(), fileName: "base.ics", source: baseSource });
  const existing = {
    ...first.records[0].entity,
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    revision: 2,
  };
  const result = previewCourseScheduleImport({
    ...options({ existingRules: [existing] }),
    fileName: "base.ics",
    source: baseSource,
  });
  const exception = result.records.find((record) => record.entityType === "course_occurrence_exceptions");
  assert.equal(exception.entity.schedule_rule_id, existing.id);
  assert.equal(result.duplicates.some((record) => record.entityType === "course_schedule_rules"), true);
});

test("複製上學期只建立待確認草稿，改用目標學期明確日期且不帶例外", () => {
  const sourceRules = [{
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    user_id: USER,
    course_id: COURSE,
    semester_id: SEMESTER,
    weekday: 3,
    start_time: "09:00",
    end_time: "10:50",
    week_pattern: "odd",
    week_numbers: [],
    valid_from: "2026-09-07",
    valid_until: "2027-01-17",
    location: "N001",
  }];
  const before = structuredClone(sourceRules);
  const draft = buildPreviousSemesterScheduleDraft({
    accountId: USER,
    sourceSemesterId: SEMESTER,
    targetSemester: semesters[1],
    sourceRules,
  });
  assert.equal(draft.status, "draft");
  assert.equal(draft.transactionPlan, null);
  assert.equal(draft.requiresConfirmation, true);
  assert.equal(draft.records[0].semester_id, NEXT_SEMESTER);
  assert.equal(draft.records[0].valid_from, "2027-02-22");
  assert.equal(draft.records[0].valid_until, "2027-06-27");
  assert.equal(draft.records[0].week_pattern, "odd");
  assert.deepEqual(sourceRules, before);
  const confirmed = confirmCourseScheduleDraft(draft);
  assert.equal(confirmed.status, "ready");
  assert.equal(confirmed.operations[0].entityType, "course_schedule_rules");
});

test("複製草稿對目標既有規則去重，無效學期日期不能確認", () => {
  const sourceRule = {
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    user_id: USER,
    course_id: COURSE,
    semester_id: SEMESTER,
    weekday: 3,
    start_time: "09:00",
    end_time: "10:50",
    week_pattern: "all",
    week_numbers: [],
    valid_from: "2026-09-07",
    valid_until: "2027-01-17",
  };
  const targetExisting = {
    ...sourceRule,
    id: "12121212-1212-4121-8121-121212121212",
    semester_id: NEXT_SEMESTER,
    valid_from: "2027-02-22",
    valid_until: "2027-06-27",
  };
  const duplicate = buildPreviousSemesterScheduleDraft({
    accountId: USER,
    sourceSemesterId: SEMESTER,
    targetSemester: semesters[1],
    sourceRules: [sourceRule],
    existingRules: [targetExisting],
  });
  assert.equal(duplicate.records.length, 0);
  assert.equal(duplicate.duplicates.length, 1);
  assert.equal(duplicate.transactionPlan, null);
  assert.throws(() => confirmCourseScheduleDraft(duplicate), /有效且經使用者確認/);

  const invalid = buildPreviousSemesterScheduleDraft({
    accountId: USER,
    sourceSemesterId: SEMESTER,
    targetSemester: { id: NEXT_SEMESTER, start_date: "2027-06-30", end_date: "2027-02-01" },
    sourceRules: [sourceRule],
  });
  assert.equal(invalid.status, "invalid");
  assert.equal(invalid.records.length, 0);
  assert.throws(() => confirmCourseScheduleDraft(invalid), /有效且經使用者確認/);
});

test("空來源學期回傳 empty，不產生看似可確認的假草稿", () => {
  const result = buildPreviousSemesterScheduleDraft({
    accountId: USER,
    sourceSemesterId: SEMESTER,
    targetSemester: semesters[1],
    sourceRules: [],
  });
  assert.equal(result.status, "empty");
  assert.equal(result.requiresConfirmation, false);
  assert.equal(result.draftOperations.length, 0);
  assert.throws(() => confirmCourseScheduleDraft(result), /有效且經使用者確認/);
});

test("複製同一學期或其他帳號學期時拒絕建立草稿", () => {
  const sourceRules = [{
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    user_id: USER,
    course_id: COURSE,
    semester_id: SEMESTER,
    weekday: 3,
    start_time: "09:00",
    end_time: "10:50",
    week_pattern: "all",
  }];
  const same = buildPreviousSemesterScheduleDraft({
    accountId: USER,
    sourceSemesterId: SEMESTER,
    targetSemester: semesters[0],
    sourceRules,
  });
  assert.equal(same.status, "invalid");
  assert.equal(same.issues.some((item) => item.code === "same-semester-copy"), true);

  const otherAccount = buildPreviousSemesterScheduleDraft({
    accountId: USER,
    sourceSemesterId: SEMESTER,
    targetSemester: { ...semesters[1], user_id: "other-user" },
    sourceRules,
  });
  assert.equal(otherAccount.status, "invalid");
  assert.equal(otherAccount.issues.some((item) => item.code === "target-semester-account-mismatch"), true);
});
