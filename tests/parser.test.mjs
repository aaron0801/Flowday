import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { parseAssignmentText } from "../js/parser/assignment-parser.js";
import { MAX_SOURCE_LENGTH } from "../js/parser/parser-version.js";

const reference = new Date(2026, 6, 24, 20, 0);
const courses = [
  { id: "course-design", name: "家具設計" },
  { id: "course-english", name: "英文" },
  { id: "course-print", name: "3D 列印" },
  { id: "course-community", name: "社區營造" },
  { id: "course-basic", name: "基礎設計" },
];

function parse(source) {
  return parseAssignmentText(source, { reference, courses });
}

function assertEntity(entity) {
  for (const key of [
    "id",
    "value",
    "normalizedValue",
    "sourceText",
    "sourceStart",
    "sourceEnd",
    "confidence",
    "needsConfirmation",
    "category",
  ]) {
    assert.ok(key in entity, `entity 缺少 ${key}`);
  }
  assert.ok(["high", "medium", "low"].includes(entity.confidence));
}

function assertResultShape(result) {
  assert.equal(result.parserVersion, "2.0.0");
  assert.equal(typeof result.rawText, "string");
  assert.ok(["plain-text", "multiline"].includes(result.sourceType));
  assert.ok(Array.isArray(result.assignments));
  assert.ok(Array.isArray(result.warnings));
  assert.ok(["high", "medium", "low"].includes(result.globalConfidence));
  assert.equal(typeof result.createdAt, "string");
  for (const assignment of result.assignments) {
    assertEntity(assignment.title);
    assertEntity(assignment.courseCandidate);
    assertEntity(assignment.dueDate);
    assertEntity(assignment.dueTime);
    for (const key of [
      "tasks",
      "deliverables",
      "requirements",
      "gradingCriteria",
      "notes",
      "reminders",
      "unknown",
      "sourceSegments",
      "warnings",
    ]) assert.ok(Array.isArray(assignment[key]), `${key} 必須是陣列`);
    for (const key of [
      "tasks",
      "deliverables",
      "requirements",
      "gradingCriteria",
      "notes",
      "reminders",
      "unknown",
      "sourceSegments",
    ]) assignment[key].forEach(assertEntity);
  }
}

test("真機回歸一：英文簡報會提取短標題與三個獨立步驟", () => {
  const result = parse("英文課要做飲料分類簡報，包含流程圖、英文口說稿和發音練習。");
  assertResultShape(result);
  const assignment = result.assignments[0];
  assert.equal(assignment.title.value, "飲料分類英文簡報");
  assert.deepEqual(
    assignment.tasks.map((item) => item.value),
    ["製作流程圖", "撰寫英文口說稿", "練習英文發音"],
  );
  assert.equal(assignment.deliverables.length, 0);
  assert.equal(assignment.tasks.some((item) => item.value.includes("英文課要做")), false);
});

test("真機回歸二：家具模型會拆分步驟、交付物、要求與下一步", () => {
  const source = "家具設計期末作業，下週三晚上 11:59 前完成模型，需繳交實體模型、正面照片、側面照片與 PDF。PDF 不超過 20MB，心得至少 600 字。請先完成模型上色、拍攝作品、情境圖排版與撰寫設計理念。";
  const result = parse(source);
  assertResultShape(result);
  const assignment = result.assignments[0];
  assert.equal(assignment.title.value, "家具設計期末模型");
  assert.equal(assignment.dueDate.value, "2026-07-29");
  assert.equal(assignment.dueTime.value, "23:59");
  assert.deepEqual(
    assignment.tasks.map((item) => item.value),
    ["完成模型", "模型上色", "拍攝作品", "完成情境圖排版", "撰寫設計理念"],
  );
  assert.deepEqual(
    assignment.deliverables.map((item) => item.value),
    ["實體模型", "正面照片", "側面照片", "PDF", "學習心得"],
  );
  assert.deepEqual(
    assignment.requirements.map((item) => item.value),
    ["PDF 不超過 20MB", "心得至少 600 字"],
  );
  assert.equal(
    assignment.nextTaskId,
    assignment.tasks.find((item) => item.value === "模型上色").id,
  );
  assert.equal(
    assignment.tasks.some((item) => item.value === source)
      || assignment.deliverables.some((item) => item.value === source),
    false,
  );
});

const formalAnnouncements = [
  "作業名稱：校園導視提案。家具設計 8/10 前繳交 PDF，格式需為 A3。",
  "題目：永續材料報告。3D 列印下週五以前上傳報告與原始檔。",
  "主題：社區入口改善。社區營造本月底前完成提案，需附場域分析圖。",
  "報告名稱：飲食文化英文簡報。英文 2026/8/3 以前完成簡報。",
  "基礎設計期中作業，明天完成海報，需繳交 A2 海報。",
  "家具設計期末作業，後天完成模型，必須使用 1:10 比例。",
  "英文口說作業，下週一下午 3 點前上傳錄音。",
  "3D 列印參數報告，7/30 前繳交 PDF 與 STL 原始檔。",
  "社區營造訪談整理，本週五以前完成逐字稿。",
  "基礎設計色彩提案，月底前提供色票與觀察報告。",
  "作業名稱：產品觀察影片。8/1 晚上 8:00 前上傳影片。",
  "題目：家具接合研究。下週三繳交報告，至少 8 頁。",
  "主題：英語新聞摘要。明天中午前完成報告。",
  "報告名稱：列印失敗分析。後天需繳交 Word 與照片。",
  "家具設計椅子提案，2026-08-12 前完成簡報。",
  "英文飲料分類簡報，下下週一以前上台報告。",
  "社區營造期中提案，本週星期五前繳交 PDF。",
  "基礎設計模型複製，下個月底前完成模型。",
  "3D 列印成品分析，民國 115 年 8 月 20 日前繳交。",
  "作業名稱：作品集。2026-09-01 前上傳 PDF，不超過 30MB。",
];

const lineMessages = [
  "英文明天交簡報 記得練發音",
  "家具下週三要交模型跟正面照",
  "3D列印後天晚上11:59傳pdf",
  "社造這週五前做完提案",
  "基設月底前交海報喔",
  "老師說英文口說下週一上課前要完成",
  "家具模型明天要拍照跟排版",
  "3D 列印報告 7/30 交，至少八頁",
  "社區訪談心得後天以前交",
  "基礎設計要做色票，明天中午交",
  "英文飲料簡報包含流程圖和口說稿",
  "家具期末模型需附正面照、側面照",
  "列印成品要傳原始檔跟PDF",
  "社造提案記得整理訪談",
  "基設海報要用A2格式",
  "英文今晚 8:30 上傳錄音",
  "家具下下週一完成展板",
  "3D列印月底前交成品",
  "社造明天交場域分析圖",
  "基設後天拍成品照",
];

const multilineCases = [
  "期末模型\n• 完成草圖\n• 模型上色\n• 拍攝作品\n• 繳交 PDF",
  "英文簡報\n1. 製作流程圖\n2. 撰寫口說稿\n3. 練習發音",
  "社區提案\n一、整理訪談\n二、製作分析圖\n三、準備簡報",
  "3D 列印報告\n- 整理參數\n- 拍攝成品\n- 上傳 PDF",
  "基礎設計海報\n（1）蒐集資料\n（2）完成排版",
  "作業：家具模型\n需繳交：實體模型、正面照片、PDF",
  "英文錄音\n截止：明天\n格式：MP3",
  "社區心得\n至少 600 字\n月底前繳交",
  "列印作品\n不得使用支撐材\n需附原始檔",
  "模型複製\n比例 1:5\n需附三視圖",
  "簡報\n• 內容架構\n• 製作投影片\n• 練習口說",
  "期末提案\n第一、整理資料\n第二、製作概念圖\n第三、完成簡報",
  "作品集\nPPT\nPDF\n原始檔",
  "海報作業\n尺寸 A2\n檔名格式：學號",
  "英文報告\n評分重點：內容、發音、時間控制",
];

const dateCases = [
  ["今天交模型", "2026-07-24"],
  ["明天交模型", "2026-07-25"],
  ["後天交模型", "2026-07-26"],
  ["大後天交模型", "2026-07-27"],
  ["本週五交模型", "2026-07-24"],
  ["下週三交模型", "2026-07-29"],
  ["下下週一交模型", "2026-08-03"],
  ["星期五前交模型", "2026-07-24"],
  ["本月底前交模型", "2026-07-31"],
  ["下個月底前交模型", "2026-08-31"],
  ["7/30 交模型", "2026-07-30"],
  ["7-30 交模型", "2026-07-30"],
  ["7 月 30 日交模型", "2026-07-30"],
  ["2026/8/1 交模型", "2026-08-01"],
  ["民國 115 年 8 月 3 日交模型", "2026-08-03"],
];

const multipleDateCases = [
  "7/20 公布題目，7/30 前繳交模型",
  "8/1 上課，8/5 截止簡報",
  "今天公告，明天交報告",
  "本週一說明，下週五繳交提案",
  "7/30 初稿，8/3 定稿截止",
  "民國115年7月20日公布，民國115年8月1日交件",
  "下週上課前看資料，2026/8/2 截止",
  "8/1 拍照，8/2 排版，8/3 繳交",
  "星期三討論，星期五前完成",
  "月底檢查，下個月底前交件",
];

const multiAssignmentCases = [
  "本週交英文簡報，下週交口說錄音，月底前交期末心得。",
  "明天交家具模型，下週交家具展板。",
  "本週五上傳 PDF，下週一上傳影片。",
  "今天交草圖，後天交模型。",
  "下週交英文報告，月底前交社區提案。",
  "7/30 交簡報，8/3 交錄音。",
  "明天繳交正面照片，下週繳交完整作品集。",
  "本週交期中報告，下下週交期末報告。",
  "後天上傳 Word，月底前上傳 PDF。",
  "下週三交海報，下週五交模型，下個月底交心得。",
];

const noDateCases = [
  "英文飲料分類簡報，包含流程圖與口說稿。",
  "家具設計模型上色與拍攝作品。",
  "3D 列印報告需附原始檔。",
  "社區營造整理訪談逐字稿。",
  "基礎設計製作 A2 海報。",
  "作業名稱：設計理念。",
  "請完成模型與展板。",
  "需繳交 PDF 與照片。",
  "老師要求至少 600 字。",
  "英文發音練習。",
];

const messyCases = [
  "作業、、、模型；；明天！！晚上8：30",
  "家具，，，下週三。。。交pdf檔",
  "英文/簡報/明天/交",
  "3D列印--報告--7／30",
  "社造    提案    後天交",
  "基設＊海報＊月底前",
  "模型（1）上色（2）拍照",
  "pdf檔、正面照、、側面照",
  "星其五以剪交作業",
  "!!!!!! 作業 😊 明天交",
];

const onlyRequirements = [
  "PDF 不超過 20MB。",
  "心得至少 600 字。",
  "檔名格式：學號_姓名。",
  "模型比例 1:10。",
  "不得使用網路圖片。",
];

const onlyDeliverables = [
  "需繳交 PDF、PPT 與 Word。",
  "需附正面照、側面照和背面照。",
  "提供實體模型與展板。",
  "上傳 ai檔、psd檔。",
  "交件內容：影片、音檔、原始檔。",
];

const noiseCases = [
  "大家辛苦了 😊",
  "下週記得準時。",
  "老師已上傳檔案。",
  "請群組回覆。",
  "https://example.com/",
];

const longCases = [
  `作業：長文報告\n${"內容".repeat(5500)}`,
  `英文簡報\n${"資料、".repeat(3500)}`,
  `家具模型\n${"模型上色。".repeat(2200)}`,
  `社區提案\n${"訪談紀錄\n".repeat(2200)}`,
  `<img src=x onerror=alert(1)>${"安全文字".repeat(2600)}`,
];

function addSchemaCases(label, cases, verify = () => {}) {
  cases.forEach((source, index) => {
    test(`${label} ${index + 1}`, () => {
      const result = parse(Array.isArray(source) ? source[0] : source);
      assertResultShape(result);
      verify(result, source, index);
    });
  });
}

addSchemaCases("正式公告", formalAnnouncements, (result) => {
  assert.ok(result.assignments.length >= 1);
  assert.ok(result.assignments[0].title.value.length <= 24);
});
addSchemaCases("LINE 口語", lineMessages, (result) => {
  assert.ok(result.assignments.length >= 1);
});
addSchemaCases("多行條列", multilineCases, (result) => {
  assert.equal(result.sourceType, "multiline");
});
addSchemaCases("日期複雜", dateCases, (result, source) => {
  assert.equal(result.assignments[0].dueDate.value, source[1]);
});
addSchemaCases("多日期", multipleDateCases, (result) => {
  assert.ok(
    result.assignments[0].warnings.some((warning) =>
      ["multiple-dates", "class-date-unavailable"].includes(warning.code),
    ),
  );
});
addSchemaCases("多份作業", multiAssignmentCases, (result) => {
  assert.ok(result.assignments.length >= 2);
  assert.ok(result.warnings.some((warning) => warning.code === "multiple-assignments"));
});
addSchemaCases("無日期", noDateCases, (result) => {
  assert.equal(result.assignments[0].dueDate.value, "");
  assert.ok(result.assignments[0].warnings.some((warning) => warning.code === "missing-due-date"));
});
addSchemaCases("錯字與混亂標點", messyCases);
addSchemaCases("只有要求", onlyRequirements, (result) => {
  assert.ok(result.assignments[0].requirements.length >= 1);
});
addSchemaCases("只有交付物", onlyDeliverables, (result) => {
  assert.ok(result.assignments[0].deliverables.length >= 1);
});
addSchemaCases("雜訊與非作業", noiseCases, (result) => {
  assert.equal(result.assignments.some((assignment) => assignment.tasks.length > 0), false);
});
addSchemaCases("超長內容", longCases, (result) => {
  assert.equal(result.truncated, true);
  assert.equal(result.normalizedText.length <= MAX_SOURCE_LENGTH, true);
});

test("空白文字不建立候選作業", () => {
  const result = parse(" \n ");
  assertResultShape(result);
  assert.equal(result.assignments.length, 0);
  assert.ok(result.warnings.some((warning) => warning.code === "empty-source"));
});

test("HTML 文字只作為純文字保留", () => {
  const result = parse("<img src=x onerror=alert(1)> 明天交報告");
  assert.match(result.rawText, /onerror/);
  assert.equal(result.assignments[0].dueDate.value, "2026-07-25");
});

test("同義詞正規化與去重", () => {
  const result = parse("需繳交 PDF、pdf檔、正面照、正面照片。");
  assert.deepEqual(
    result.assignments[0].deliverables.map((item) => item.value),
    ["PDF", "正面照片"],
  );
  assert.ok(result.assignments[0].deliverables.every((item) => item.sourceTexts.length >= 1));
});

test("10000 字 Parser 效能沒有明顯阻塞", () => {
  const source = `家具設計期末模型，明天交 PDF。${"整理資料、製作模型、拍攝作品。".repeat(500)}`.slice(0, MAX_SOURCE_LENGTH);
  const started = performance.now();
  const result = parse(source);
  const duration = performance.now() - started;
  assertResultShape(result);
  assert.ok(duration < 250, `解析耗時 ${duration.toFixed(1)}ms`);
});
