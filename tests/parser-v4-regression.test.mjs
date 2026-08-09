import test from "node:test";
import assert from "node:assert/strict";
import { parseAssignmentText } from "../js/parser/assignment-parser.js";
import { MAX_SOURCE_LENGTH } from "../js/parser/parser-version.js";

const reference = new Date(2026, 6, 31, 12);

function parse(source) {
  return parseAssignmentText(source, { reference });
}

function values(items = []) {
  return items.map((item) => item.value);
}

test("固定案例一：簡短作業只取名稱與當年度日期，不猜課程或時間", () => {
  const assignment = parse("視覺設計作業 8/5 前交").assignments[0];
  assert.equal(assignment.title.value, "視覺設計作業");
  assert.equal(assignment.dueDate.value, "2026-08-05");
  assert.equal(assignment.dueTime.value, "");
  assert.equal(assignment.courseCandidate.value, "");
  assert.equal(assignment.courseCandidate.label, "");
});

test("固定案例二：保留公告中的課程、老師、平台與準備方向", () => {
  const source = "陳老師提醒：品牌設計課的 LOGO 草圖作業，請在 8 月 12 日晚上 11:59 前上傳到 Moodle，至少準備三個方向。";
  const assignment = parse(source).assignments[0];
  assert.equal(assignment.title.value, "LOGO 草圖作業");
  assert.equal(assignment.courseCandidate.label, "品牌設計課");
  assert.equal(assignment.courseCandidate.value, "");
  assert.equal(assignment.dueDate.value, "2026-08-12");
  assert.equal(assignment.dueTime.value, "23:59");
  assert.equal(assignment.teacher.value, "陳老師");
  assert.equal(assignment.platform.value, "Moodle");
  assert.ok(
    [...values(assignment.notes), ...values(assignment.requirements)]
      .some((value) => value.includes("至少準備三個方向")),
  );
  const allStructuredValues = [
    ...values(assignment.tasks),
    ...values(assignment.requirements),
    ...values(assignment.notes),
  ];
  assert.equal(
    allStructuredValues.filter((value) => value.includes("準備三個方向")).length,
    1,
    "同一來源內容不可重複出現在步驟、要求與備註",
  );
});

test("固定案例三：完整保留專題交付、命名與扣分規則，不誤判數量", () => {
  const source = "各位同學好，期末視覺傳達專題請於 2026 年 9 月 18 日星期五下午 5 點以前完成繳交。本次內容包含 A2 展示海報一張、設計理念 500 字、三張情境模擬圖以及原始檔。檔案請統一命名為學號_姓名_期末專題，並上傳到課程平台。逾期一天扣總成績 10%，如有特殊情況請提前聯絡老師。";
  const assignment = parse(source).assignments[0];
  assert.equal(assignment.title.value, "期末視覺傳達專題");
  assert.equal(assignment.dueDate.value, "2026-09-18");
  assert.equal(assignment.dueTime.value, "17:00");
  assert.deepEqual(values(assignment.deliverables), [
    "A2 展示海報一張",
    "設計理念 500 字",
    "三張情境模擬圖",
    "原始檔",
  ]);
  assert.match(assignment.filenameRule.value, /學號_姓名_期末專題/);
  assert.match(assignment.penaltyRule.value, /逾期一天扣總成績 10%/);
  assert.equal(assignment.platform.value, "課程平台");
  assert.equal(assignment.secondaryDates.length, 0);
  assert.equal(assignment.warnings.some((warning) => warning.code === "multiple-dates"), false);
});

test("日期與書面星期不一致時提供可理解警告", () => {
  const assignment = parse("專題請於 2026 年 9 月 18 日星期四前交").assignments[0];
  const yearless = parse("專題請於 9/18 星期四前交").assignments[0];
  assert.equal(assignment.dueDate.value, "2026-09-18");
  assert.ok(assignment.warnings.some((warning) => warning.code === "weekday-mismatch"));
  assert.equal(yearless.secondaryDates.length, 0);
  assert.ok(yearless.warnings.some((warning) => warning.code === "weekday-mismatch"));
});

test("固定案例四：正式截止、討論與講評使用不同日期角色", () => {
  const source = "下週三先帶兩張草圖來討論，正式版本 9/28 23:00 前交。10/2 上課時會進行作品講評。課程是包裝設計（二），主題為地方特色伴手禮。";
  const assignment = parse(source).assignments[0];
  assert.equal(assignment.dueDate.value, "2026-09-28");
  assert.equal(assignment.dueTime.value, "23:00");
  assert.equal(assignment.courseCandidate.label, "包裝設計（二）");
  assert.equal(assignment.topic.value, "地方特色伴手禮");
  assert.ok(assignment.milestones.some((item) =>
    item.date === "2026-08-05" && item.milestoneType === "discussion"));
  assert.ok(assignment.milestones.some((item) =>
    item.date === "2026-10-02" && item.milestoneType === "critique"));
});

test("固定案例五：中英文公告保留網址與規格，否定日期不成為候選", () => {
  const source = `【Motion Design】HW#03｜Storyboard
Due: tomorrow 11:59 PM
Upload: https://example.com/class/hw3
規格：1920×1080、至少 12 格、需附 100–150 字說明。
注意：不是今天晚上，是明天晚上截止！！！`;
  const assignment = parse(source).assignments[0];
  assert.equal(assignment.title.value, "HW#03 Storyboard");
  assert.equal(assignment.courseCandidate.label, "Motion Design");
  assert.equal(assignment.dueDate.value, "2026-08-01");
  assert.equal(assignment.dueTime.value, "23:59");
  assert.deepEqual(values(assignment.urls), ["https://example.com/class/hw3"]);
  assert.ok(values(assignment.requirements).some((value) => value.includes("1920×1080")));
  assert.ok(values(assignment.requirements).some((value) => value.includes("至少 12 格")));
  assert.ok(values(assignment.requirements).some((value) => value.includes("100–150 字")));
  assert.equal(assignment.secondaryDates.some((item) => item.value === "2026-07-31"), false);
  assert.equal(assignment.warnings.some((warning) => warning.code === "multiple-dates"), false);
  assert.deepEqual(values(assignment.unknown), [], "標題、Due 與 Upload 欄位不應重複列為未分類");
});

test("多份日期開頭的作業會拆出可辨識短標題", () => {
  const result = parse("本週五交英文簡報，下週五交口說錄音，月底前交期末心得。");
  assert.equal(result.assignments.length, 3);
  assert.deepEqual(result.assignments.map((assignment) => assignment.title.value), [
    "英文簡報",
    "口說錄音",
    "期末心得",
  ]);
  assert.equal(result.warnings.some((warning) => warning.code === "multiple-assignments"), true);
});

test("多份作業會保留公告中唯一且明確的共用課程", () => {
  const result = parseAssignmentText(
    "本週五交簡報，下週五交口說錄音。課程是英文。",
    {
      reference,
      courses: [{ id: "course-english", name: "英文" }],
    },
  );
  assert.equal(result.assignments.length, 2);
  assert.deepEqual(
    result.assignments.map((assignment) => assignment.courseCandidate.value),
    ["course-english", "course-english"],
  );
});

test("否定交付不會吃掉同句後方明確補交內容", () => {
  const assignment = parse("PDF 已上傳不用重傳，只需補交設計理念。").assignments[0];
  assert.equal(values(assignment.deliverables).some((value) => /PDF/.test(value)), false);
  assert.deepEqual(values(assignment.deliverables), ["設計理念"]);
});

test("延期更正保留舊日期來源，但不拆成兩份作業", () => {
  const result = parse("【視覺設計】作業更新：截止從 8/5 更正為 8/12 晚上 11:59，原本 8/5 不算。");
  const assignment = result.assignments[0];
  assert.equal(result.intent.type, "postpone");
  assert.equal(result.assignments.length, 1);
  assert.equal(result.warnings.some((warning) => warning.code === "multiple-assignments"), false);
  assert.equal(assignment.title.value, "視覺設計作業");
  assert.equal(assignment.dueDate.value, "2026-08-12");
  assert.equal(assignment.dueTime.value, "23:59");
  assert.deepEqual(
    assignment.secondaryDates.map((item) => ({ value: item.value, role: item.category })),
    [{ value: "2026-08-05", role: "oldDate" }],
  );
});

test("舊日期作廢不會把整份作業誤判為取消", () => {
  const result = parse("品牌設計作業延期，新的截止日是民國１１５年８月２０日，舊日期 8/12 作廢。");
  const assignment = result.assignments[0];
  assert.equal(result.intent.type, "postpone");
  assert.equal(assignment.title.value, "品牌設計作業");
  assert.equal(assignment.dueDate.value, "2026-08-20");
  assert.ok(assignment.secondaryDates.some((item) =>
    item.value === "2026-08-12" && item.category === "oldDate"));
});

test("更正句中的討論、舊截止與新截止不互相覆蓋", () => {
  const result = parse("下週三先討論，9/1 前繳交；更正：不是 9/1，是 9/8 前交。");
  const assignment = result.assignments[0];
  assert.equal(result.assignments.length, 1);
  assert.equal(assignment.dueDate.value, "2026-09-08");
  assert.ok(assignment.secondaryDates.some((item) => item.category === "discussionDate"));
  assert.ok(assignment.secondaryDates.some((item) =>
    item.value === "2026-09-01" && item.category === "oldDate"));
});

test("否定上傳句只排除被否定項目，不吞掉前面的正向交付", () => {
  const assignment = parse("請上傳 PDF，不要上傳 Word，也不用再傳已上傳的照片。").assignments[0];
  assert.deepEqual(values(assignment.deliverables), ["PDF"]);
  assert.equal(values(assignment.tasks).some((value) => /Word|照片/.test(value)), false);
  assert.equal(values(assignment.deliverables).some((value) => /Word|照片/.test(value)), false);
});

test("校務系統維護的「暫停」不是取消或既有作業變更", () => {
  const result = parse("校務通知：下週一教務處將進行系統維護，選課服務暫停。");
  assert.equal(result.intent.type, "school-notice");
  assert.equal(result.shouldCreate, false);
  assert.equal(result.warnings.some((warning) => warning.code === "existing-assignment-not-found"), false);
});

test("攜帶學生證的句子優先保留為個人提醒，不誤報既有作業變更", () => {
  const result = parse("記得帶學生證 明天上午9點");
  assert.equal(result.intent.type, "reminder");
  assert.equal(result.shouldCreate, false);
  assert.equal(result.warnings.some((warning) => warning.code === "existing-assignment-not-found"), false);
  assert.ok(result.warnings.some((warning) => warning.code === "reminder-without-assignment"));
});

test("emoji 條列與全形數字會正規化，不污染作業名稱", () => {
  const source = "📌 作業：海報設計\n📅 截止：８／３１\n📦 繳交：Ａ２ 海報、ＰＤＦ";
  const assignment = parse(source).assignments[0];
  assert.equal(assignment.title.value, "海報設計");
  assert.equal(assignment.dueDate.value, "2026-08-31");
  assert.deepEqual(values(assignment.deliverables), ["A2 海報", "PDF"]);
});

test("HTML 與 script 只作為文字來源保留，不進入語意標題", () => {
  const source = "作業名稱：安全測試<script>alert(1)</script>。明天交 PDF。網址 https://example.com/a?x=1&y=2";
  const result = parse(source);
  const assignment = result.assignments[0];
  assert.equal(result.rawText, source);
  assert.equal(assignment.title.value, "安全測試");
  assert.equal(/[<>]|alert\s*\(/i.test(assignment.title.value), false);
  assert.deepEqual(values(assignment.deliverables), ["PDF"]);
  assert.deepEqual(values(assignment.urls), ["https://example.com/a?x=1&y=2"]);
});

test("無效日期與時間不會被校正成其他值，並提供明確警示", () => {
  const assignment = parse("題目：不存在日期。2026/2/30 前交，晚上 25:99。").assignments[0];
  assert.equal(assignment.dueDate.value, "");
  assert.equal(assignment.dueTime.value, "");
  assert.ok(assignment.warnings.some((warning) => warning.code === "invalid-date"));
  assert.ok(assignment.warnings.some((warning) => warning.code === "invalid-time"));
});

test("中英文混合的英文月份、12 小時時間與 URL 可同時保留", () => {
  const assignment = parse("Motion Design HW#04 due Aug 12 5:00 PM upload https://example.com/hw4").assignments[0];
  assert.equal(assignment.title.value, "Motion Design HW#04");
  assert.equal(assignment.dueDate.value, "2026-08-12");
  assert.equal(assignment.dueTime.value, "17:00");
  assert.deepEqual(values(assignment.urls), ["https://example.com/hw4"]);
});

test("數量、尺寸、版本與否定假日期不影響真正截止日", () => {
  const assignment = parse("請於 8/8 前交 3 張圖、500 字說明、1920x1080 影片、版本 v2.1，不是 3/500 截止。").assignments[0];
  assert.equal(assignment.dueDate.value, "2026-08-08");
  assert.equal(assignment.secondaryDates.length, 0);
  assert.equal(assignment.title.value, "");
  assert.deepEqual(values(assignment.deliverables), ["3 張圖", "500 字說明", "1920x1080 影片", "版本 v2.1"]);
});

test("固定 seed 的混合空白、全形與換行變體不改變核心結果", () => {
  let seed = 0x40d4;
  const separators = [" ", "  ", "\n", "，", "；"];
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return separators[seed % separators.length];
  };
  for (let index = 0; index < 32; index += 1) {
    const source = `作業：視覺海報${next()}截止：８／１２${next()}晚上１１：５９${next()}繳交：ＰＤＦ`;
    const assignment = parse(source).assignments[0];
    assert.equal(assignment.title.value, "視覺海報");
    assert.equal(assignment.dueDate.value, "2026-08-12");
    assert.equal(assignment.dueTime.value, "23:59");
    assert.ok(values(assignment.deliverables).includes("PDF"));
  }
});

test("空白、大量換行、10000 字上限與特殊 Unicode 都有穩定結果", () => {
  const blank = parse(" \n\n\t ");
  assert.equal(blank.assignments.length, 0);
  assert.ok(blank.warnings.some((warning) => warning.code === "empty-source"));

  const longSource = `作業名稱：長文測試。2026/8/31 前交 PDF。\n${"\n補充說明‍é。".repeat(1400)}`;
  const longResult = parse(longSource);
  assert.equal(longResult.truncated, true);
  assert.ok(longResult.normalizedText.length <= MAX_SOURCE_LENGTH);
  assert.equal(longResult.assignments[0].dueDate.value, "2026-08-31");
});

test("重複同一公告與快速連續整理不會累加候選或改變結果", () => {
  const source = "作業名稱：重複測試。明天晚上 11:59 前交 PDF。";
  const expected = parse(source).assignments;
  for (let index = 0; index < 120; index += 1) {
    const current = parse(source);
    assert.deepEqual(current.assignments, expected);
    assert.equal(current.assignments[0].deliverables.length, 1);
  }
});

test("明顯多份作業仍會拆分，更正規則不會過度合併", () => {
  const result = parse("明天交英文簡報，下週交口說錄音，月底前交期末心得。");
  assert.equal(result.assignments.length, 3);
  assert.ok(result.warnings.some((warning) => warning.code === "multiple-assignments"));
});
