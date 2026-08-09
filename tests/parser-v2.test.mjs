import test from "node:test";
import assert from "node:assert/strict";
import { parseAssignmentText } from "../js/parser/assignment-parser.js";
import {
  detectAnnouncementIntent,
  isNegatedInstruction,
} from "../js/parser/intent-parser.js";
import {
  DisabledAiParserProvider,
  redactParserInput,
} from "../js/ai/parser-provider.js";

const reference = new Date(2026, 6, 27, 12);
const courses = [{ id: "course-furniture", name: "家具設計" }];
const existing = [{
  id: "assignment-model",
  title: "家具設計期末模型",
  courseId: "course-furniture",
  status: "進行中",
}];

test("Parser 2.0 intent 可區分新增、更新、延期、取消與通知", () => {
  assert.equal(detectAnnouncementIntent("英文作業要做飲料簡報").type, "create");
  assert.equal(detectAnnouncementIntent("補充要求：PDF 不超過 20MB").type, "update");
  assert.equal(detectAnnouncementIntent("家具模型延期到 8/3").type, "postpone");
  assert.equal(detectAnnouncementIntent("期末模型作業取消，不用做了").type, "cancel");
  assert.equal(detectAnnouncementIntent("明天停課，教室暫停使用").type, "course-notice");
  assert.equal(detectAnnouncementIntent("註冊繳費期限公告").type, "school-notice");
});

test("既有作業更新會先提供比對候選，不直接建立名為更新的新作業", () => {
  const result = parseAssignmentText("家具設計期末模型延期到 8/3", {
    reference,
    courses,
    assignments: existing,
  });
  assert.equal(result.intent.type, "postpone");
  assert.equal(result.existingAssignmentMatches[0].assignmentId, "assignment-model");
  assert.notEqual(result.assignments[0].title.value, "更新");
});

test("既有作業比對不會因空標題或相近字數誤選無關作業", () => {
  const unrelated = [{
    id: "assignment-unrelated",
    title: "家具模型",
    courseId: null,
    status: "進行中",
  }];
  const emptyTitle = parseAssignmentText("下週三先討論，之後再公告。", {
    reference,
    assignments: unrelated,
  });
  const sameLength = parseAssignmentText("品牌設計延期到 8/3", {
    reference,
    assignments: unrelated,
  });
  assert.deepEqual(emptyTitle.existingAssignmentMatches, []);
  assert.deepEqual(sameLength.existingAssignmentMatches, []);
});

test("否定與已上傳不用重傳不會建立交付項目", () => {
  const result = parseAssignmentText("家具設計模型補充：PDF 已上傳不用重傳，只要補充說明。", {
    reference,
    courses,
    assignments: existing,
  });
  assert.equal(isNegatedInstruction("PDF 已上傳不用重傳"), true);
  assert.equal(result.assignments[0].deliverables.some((item) => /PDF/.test(item.value)), false);
});

test("純課程或校務通知標記為不可直接建立，同時保留回顧候選", () => {
  const courseNotice = parseAssignmentText("明天停課，教室暫停使用。", { reference });
  const schoolNotice = parseAssignmentText("校務公告：註冊繳費期限請留意。", { reference });
  assert.equal(courseNotice.shouldCreate, false);
  assert.equal(schoolNotice.shouldCreate, false);
  assert.equal(courseNotice.assignments.length, 1);
  assert.equal(schoolNotice.assignments.length, 1);
});

test("AI provider 預設停用且輸入會先移除個資", async () => {
  const provider = new DisabledAiParserProvider();
  assert.equal(provider.enabled, false);
  assert.equal(
    redactParserInput("請寄到 student@example.com 或 0912345678"),
    "請寄到 [已隱藏 Email] 或 [已隱藏手機]",
  );
  await assert.rejects(() => provider.parse("內容"), /尚未設定/);
});
