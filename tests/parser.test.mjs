import test from "node:test";
import assert from "node:assert/strict";
import { parseAssignmentText } from "../js/parser/assignment-parser.js";

const reference = new Date(2026, 6, 24, 20, 0);
const courses = [
  { id: "course-design", name: "家具設計" },
  { id: "course-english", name: "英文" },
  { id: "course-print", name: "3D 列印" },
];

const cases = [
  ["LINE 口語文字", "家具設計明天晚上 11:59 前交，完成模型拍攝", (r) => {
    assert.equal(r.dueDate.value, "2026-07-25");
    assert.equal(r.dueTime.value, "23:59");
  }],
  ["老師正式公告", "作業：期末提案\n截止日期：2026-07-30\n格式 PDF", (r) => {
    assert.equal(r.title.value, "期末提案");
    assert.equal(r.dueDate.value, "2026-07-30");
  }],
  ["多行條列", "期末模型\n- 製作草圖\n- 拍攝成品\n- 上傳 PDF", (r) => {
    assert.ok(r.subtasks.value.length >= 2);
    assert.ok(r.deliverables.value.length >= 1);
  }],
  ["無日期", "英文口說練習，請準備三分鐘講稿", (r) => {
    assert.equal(r.dueDate.value, "");
    assert.equal(r.dueDate.needsConfirmation, true);
  }],
  ["今天", "色彩作業今天交", (r) => assert.equal(r.dueDate.value, "2026-07-24")],
  ["明天", "模型明天繳交", (r) => assert.equal(r.dueDate.value, "2026-07-25")],
  ["後天", "提案後天以前完成", (r) => assert.equal(r.dueDate.value, "2026-07-26")],
  ["本週星期", "本週星期一交草圖", (r) => assert.equal(r.dueDate.value, "2026-07-20")],
  ["下週星期", "下週星期五前上傳", (r) => assert.equal(r.dueDate.value, "2026-07-31")],
  ["斜線日期", "7/30 交件", (r) => assert.equal(r.dueDate.value, "2026-07-30")],
  ["中文月日", "7 月 30 日繳交", (r) => assert.equal(r.dueDate.value, "2026-07-30")],
  ["西元日期", "2027 年 1 月 2 日截止", (r) => assert.equal(r.dueDate.value, "2027-01-02")],
  ["民國年", "民國 115 年 8 月 3 日上傳", (r) => assert.equal(r.dueDate.value, "2026-08-03")],
  ["星期五以前", "星期五以前完成報告", (r) => assert.equal(r.dueDate.value, "2026-07-24")],
  ["月底前", "月底前交件", (r) => assert.equal(r.dueDate.value, "2026-07-31")],
  ["上課前", "請在上課前完成", (r) => {
    assert.equal(r.dueDate.value, "");
    assert.equal(r.dueDate.needsConfirmation, true);
  }],
  ["下週上課前", "下週上課前上傳簡報", (r) => {
    assert.equal(r.dueDate.value, "");
    assert.equal(r.dueDate.needsConfirmation, true);
  }],
  ["晚上", "晚上 11:59 前繳交", (r) => assert.equal(r.dueTime.value, "23:59")],
  ["下午", "下午 3 點截止", (r) => assert.equal(r.dueTime.value, "15:00")],
  ["中午", "中午前上傳", (r) => assert.equal(r.dueTime.value, "12:00")],
  ["只有交付內容", "需附 PDF\n提供原始檔\n上傳照片", (r) => {
    assert.equal(r.deliverables.value.length, 3);
  }],
  ["混亂標點", "作業、、、模型；；明天！！晚上 8：30", (r) => {
    assert.equal(r.dueDate.value, "2026-07-25");
    assert.equal(r.dueTime.value, "20:30");
  }],
  ["全形半形", "7／30 晚上 8：00 交件", (r) => {
    assert.equal(r.dueTime.value, "20:00");
  }],
  ["老師要求", "不得使用網路圖片\n至少 600 字\n檔名格式：學號", (r) => {
    assert.equal(r.teacherRequirements.value.length, 3);
  }],
  ["評分重點", "評分重點：概念 40%\n配分：模型 60%", (r) => {
    assert.equal(r.gradingCriteria.value.length, 2);
  }],
  ["課程候選", "家具設計期末作業明天交", (r) => {
    assert.equal(r.courseId.value, "course-design");
    assert.equal(r.courseId.needsConfirmation, false);
  }],
  ["無課程", "期末報告明天交", (r) => {
    assert.equal(r.courseId.value, "");
    assert.equal(r.courseId.needsConfirmation, true);
  }],
  ["多個日期", "7/28 上課，7/30 截止", (r) => {
    assert.equal(r.dueDate.needsConfirmation, true);
    assert.match(r.dueDate.sourceText, /7\/28/);
  }],
  ["上課與截止同時存在", "下週上課前看資料，2026-08-02 截止", (r) => {
    assert.equal(r.dueDate.value, "2026-08-02");
    assert.equal(r.dueDate.needsConfirmation, true);
  }],
  ["錯字", "星其五以剪交作業", (r) => {
    assert.equal(r.dueDate.value, "");
    assert.equal(r.dueDate.needsConfirmation, true);
  }],
  ["空白文字", "   \n ", (r) => {
    assert.equal(r.title.value, "");
    assert.equal(r.originalText, "");
  }],
  ["超長文字", `作業：長文\n${"內容".repeat(3000)}`, (r) => {
    assert.equal(r.truncated, true);
    assert.ok(r.originalText.length <= 5000);
  }],
  ["HTML 文字", "<img src=x onerror=alert(1)>\n明天交", (r) => {
    assert.match(r.originalText, /<img/);
    assert.equal(r.dueDate.value, "2026-07-25");
  }],
  ["長段落", "社區營造期末提案，需要整理訪談、製作三個方向、準備簡報並於 8/10 上傳 PDF。", (r) => {
    assert.equal(r.dueDate.value, "2026-08-10");
    assert.ok(r.subtasks.value.length >= 1);
  }],
];

for (const [name, source, verify] of cases) {
  test(`中文解析：${name}`, () => {
    const result = parseAssignmentText(source, { reference, courses });
    verify(result);
    for (const key of [
      "title",
      "courseId",
      "dueDate",
      "dueTime",
      "subtasks",
      "deliverables",
      "teacherRequirements",
      "gradingCriteria",
      "notes",
    ]) {
      assert.ok("value" in result[key]);
      assert.ok("confidence" in result[key]);
      assert.ok("sourceText" in result[key]);
      assert.ok("needsConfirmation" in result[key]);
    }
  });
}
