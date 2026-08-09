import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const editSource = await readFile(new URL("../js/views/assignment-edit.js", import.meta.url), "utf8");
const detailSource = await readFile(new URL("../js/views/assignment-detail.js", import.meta.url), "utf8");
const migration = await readFile(
  new URL("../supabase/migrations/20260809091007_flowday_cloud_schema_v2.sql", import.meta.url),
  "utf8",
);

test("作業編輯頁 exposes 交付與小組欄位並由安全 domain 正規化", () => {
  [
    "assignmentType",
    "suggestedStartDate",
    "actualStartDate",
    "estimatedMinutes",
    "submissionPlatform",
    "submissionUrl",
    "deliverySpecification",
    "filenameRule",
    "penaltyRule",
    "isGroupAssignment",
    "internalDueDate",
    "internalDueTime",
    "groupMembers",
    "groupDivision",
    "groupSharedUrl",
  ].forEach((field) => assert.match(editSource, new RegExp(field)));
  assert.match(editSource, /normalizeAssignmentDelivery/);
  assert.match(editSource, /normalizedExternalUrl/);
  assert.match(editSource, /runOperation/);
});

test("作業詳情提供完成警告、檔名複製 fallback 與安全分享預覽", () => {
  assert.match(detailSource, /仍有 .*項交付未完成/);
  assert.match(detailSource, /確認仍要完成/);
  assert.match(detailSource, /generateSubmissionFilename/);
  assert.match(detailSource, /navigator\.clipboard/);
  assert.match(detailSource, /請長按已選取的文字並選擇複製/);
  assert.match(detailSource, /buildDeliveryShareText/);
  assert.match(detailSource, /不包含帳號、公告原文、老師資訊或其他作業/);
  assert.match(detailSource, /safeExternalUrl/);
});

test("Cloud Schema 2 對小組資料採 additive JSON object 欄位", () => {
  assert.match(migration, /group_details jsonb not null default '\{\}'::jsonb/);
  assert.match(migration, /jsonb_typeof\(group_details\) = 'object'/);
  assert.match(migration, /'group_details', '\{\}'::jsonb/);
});
