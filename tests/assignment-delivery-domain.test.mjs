import test from "node:test";
import assert from "node:assert/strict";

import {
  DeliveryValidationError,
  buildDeliveryShareText,
  generateSubmissionFilename,
  groupDetailsForDisplay,
  normalizeAssignmentDelivery,
  normalizedExternalUrl,
  pendingDeliverables,
} from "../js/assignments/delivery-domain.js";
import {
  assignmentDetailToCloud,
  repositoryToStateInput,
} from "../js/data/mappers.js";

test("交付欄位會正規化時間、網址與可擴充小組資料", () => {
  const result = normalizeAssignmentDelivery({
    assignmentType: " 期末作品 ",
    suggestedStartDate: "2026-08-01",
    actualStartDate: "2026-08-02",
    estimatedMinutes: "180",
    submissionPlatform: "Moodle",
    submissionUrl: "https://moodle.example.edu/upload",
    deliverySpecification: "PDF 小於 20MB",
    filenameRule: "學號_姓名_作業名稱.pdf",
    penaltyRule: "每遲交一天扣 10 分",
    isGroupAssignment: true,
    internalDueDate: "2026-08-09",
    internalDueTime: "18:30",
    dueAt: "2026-08-10T23:59",
    groupDetails: {
      teamName: "第 3 組",
      membersText: "小海\n小明",
      divisionOfWork: "小海：排版；小明：攝影",
      meetingDate: "2026-08-08",
      meetingTime: "14:00",
      sharedUrl: "https://drive.google.com/example",
    },
  });

  assert.equal(result.estimatedMinutes, 180);
  assert.equal(result.actualStartDate, "2026-08-02");
  assert.equal(result.submissionUrl, "https://moodle.example.edu/upload");
  assert.equal(result.groupDetails.schemaVersion, 1);
  assert.deepEqual(result.groupDetails.members.map((member) => member.name), ["小海", "小明"]);
  assert.equal(result.groupDetails.sharedLinks[0].url, "https://drive.google.com/example");
});

test("組內截止晚於正式截止會阻止儲存但保留可理解欄位", () => {
  assert.throws(() => normalizeAssignmentDelivery({
    isGroupAssignment: true,
    internalDueDate: "2026-08-11",
    dueAt: "2026-08-10T23:59",
  }), (error) => {
    assert.ok(error instanceof DeliveryValidationError);
    assert.equal(error.field, "internalDueDate");
    assert.match(error.message, /不可晚於正式截止/);
    return true;
  });
});

test("網址只接受 HTTP/HTTPS 且拒絕內嵌憑證", () => {
  assert.equal(normalizedExternalUrl("https://example.com/a"), "https://example.com/a");
  assert.throws(() => normalizedExternalUrl("javascript:alert(1)"), /只支援/);
  assert.throws(() => normalizedExternalUrl("https://user:pass@example.com"), /不可包含帳號或密碼/);
  assert.equal(groupDetailsForDisplay({ sharedLinks: [{ url: "javascript:bad" }] }).sharedLinks.length, 0);
});

test("檔名產生器替換模板並移除路徑與不安全字元", () => {
  const filename = generateSubmissionFilename({
    template: "學號_姓名_作業名稱.pdf",
    studentId: "4A0C/001",
    studentName: "陳:小海",
    assignmentTitle: "期末/模型..",
    extension: "pdf",
  });
  assert.equal(filename, "4A0C-001_陳-小海_期末-模型.pdf");
  assert.doesNotMatch(filename, /[/\\:*?"<>|]/);
  assert.equal(generateSubmissionFilename({
    template: "{學號}_[姓名]_[作業名稱]",
    studentId: "A01",
    studentName: "小海",
    assignmentTitle: "海報",
    extension: ".jpg",
  }), "A01_小海_海報.jpg");
});

test("完成前可辨識未完成交付項目", () => {
  assert.deepEqual(pendingDeliverables({
    deliverables: [
      { id: "a", title: "PDF", done: false },
      { id: "b", title: "實體作品", done: true },
    ],
  }).map((item) => item.id), ["a"]);
});

test("唯讀小組分享卡只輸出允許欄位", () => {
  const text = buildDeliveryShareText({
    courseName: "家具設計",
    assignment: {
      title: "期末模型",
      dueAt: "2026-08-10T23:59",
      internalDueDate: "2026-08-09",
      deliverySpecification: "PDF 與實體模型",
      originalAnnouncement: "私人公告全文 secret-token",
      notes: "私人備註",
      groupDetails: {
        divisionOfWork: "小海：排版",
        sharedUrl: "https://drive.google.com/example",
      },
    },
  });
  assert.match(text, /期末模型/);
  assert.match(text, /分工：小海：排版/);
  assert.match(text, /https:\/\/drive\.google\.com\/example/);
  assert.doesNotMatch(text, /私人公告|私人備註|secret-token/);
});

test("group_details 可經 assignment_details mapper 往返且不共用引用", () => {
  const accountId = "00000000-0000-4000-8000-000000000001";
  const assignmentId = "00000000-0000-4000-8000-000000000002";
  const detail = assignmentDetailToCloud({
    id: assignmentId,
    title: "小組作業",
    groupDetails: {
      schemaVersion: 1,
      members: [{ id: "member-1", name: "小海", role: "排版" }],
      sharedLinks: [],
    },
  }, accountId);
  const state = repositoryToStateInput({
    things: [{
      id: assignmentId,
      user_id: accountId,
      title: "小組作業",
      type: "assignment",
      status: "not-started",
      priority: "normal",
      source: "manual",
      all_day: false,
      pinned: false,
      sort_order: 0,
      version: 1,
      revision: 1,
      client_mutation_id: "00000000-0000-4000-8000-000000000003",
      created_at: "2026-08-01T00:00:00.000Z",
      updated_at: "2026-08-01T00:00:00.000Z",
    }],
    assignment_details: [detail],
  });
  assert.equal(state.assignments[0].groupDetails.members[0].name, "小海");
  state.assignments[0].groupDetails.members[0].name = "已修改";
  assert.equal(detail.group_details.members[0].name, "小海");
});
