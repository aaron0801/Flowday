import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { ENVIRONMENTS } from "../js/config/environments.js";
import {
  assignmentDetailToCloud,
  assignmentToThing,
  itemLinkToCloud,
  normalizeParserContext,
  repositoryToStateInput,
} from "../js/data/mappers.js";

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    clear: () => storage.clear(),
    getItem: (key) => storage.get(String(key)) ?? null,
    removeItem: (key) => storage.delete(String(key)),
    setItem: (key, value) => storage.set(String(key), String(value)),
  },
});

const { createAssignment, updateAssignment } = await import("../js/data/durable-actions.js");
const {
  hydrateLegacyStateFromRuntime,
  initializeFlowdayRuntime,
} = await import("../js/platform/runtime.js");
const { getAssignment } = await import("../js/state.js");

function parserContext() {
  return {
    teacher: {
      id: "teacher-1",
      value: "陳老師",
      normalizedValue: "陳老師",
      sourceText: "陳老師提醒",
      confidence: "high",
      needsConfirmation: false,
      category: "teacher",
    },
    platform: {
      id: "platform-1",
      value: "Moodle",
      normalizedValue: "Moodle",
      sourceText: "上傳到 Moodle",
      confidence: "high",
      needsConfirmation: false,
      category: "platform",
    },
    topic: {
      id: "topic-1",
      value: "地方特色伴手禮",
      normalizedValue: "地方特色伴手禮",
      sourceText: "主題為地方特色伴手禮",
      confidence: "high",
      needsConfirmation: false,
      category: "topic",
    },
    filenameRule: {
      id: "filename-rule-1",
      value: "學號_姓名.pdf",
      normalizedValue: "學號_姓名.pdf",
      sourceText: "檔名為學號_姓名.pdf",
      confidence: "high",
      needsConfirmation: false,
      category: "filenameRule",
    },
    penaltyRule: {
      id: "penalty-rule-1",
      value: "逾期一天扣 10%",
      normalizedValue: "逾期一天扣 10%",
      sourceText: "逾期一天扣 10%",
      confidence: "high",
      needsConfirmation: false,
      category: "penaltyRule",
    },
    urls: [{
      id: "url-1",
      value: "https://moodle.example.edu/course/1",
      normalizedValue: "https://moodle.example.edu/course/1",
      sourceText: "https://moodle.example.edu/course/1",
      confidence: "high",
      needsConfirmation: false,
      category: "url",
    }],
    milestones: [{
      id: "milestone-1",
      value: "下週三帶草圖討論",
      normalizedValue: "下週三帶草圖討論",
      sourceText: "下週三帶草圖討論",
      confidence: "high",
      needsConfirmation: false,
      category: "milestone",
      date: "2026-08-05",
      time: null,
      milestoneType: "discussion",
      dateRole: "discussion",
      sourceTexts: ["下週三帶草圖討論"],
    }],
  };
}

test("Parser v4 補充欄位只接受白名單資料與安全 HTTP(S) URL", () => {
  const context = normalizeParserContext(parserContext());
  assert.equal(context.teacher.value, "陳老師");
  assert.equal(context.topic.value, "地方特色伴手禮");
  assert.equal(context.urls[0].value, "https://moodle.example.edu/course/1");
  assert.equal(context.milestones[0].date, "2026-08-05");
  assert.equal(context.untrusted, undefined);
  assert.throws(
    () => normalizeParserContext({ urls: [{ value: "javascript:alert(1)" }] }),
    /只支援 HTTPS 或 HTTP/,
  );
  assert.throws(
    () => normalizeParserContext({ urls: [{ value: "https://user:password@example.com" }] }),
    /不可包含帳號或密碼/,
  );
});

test("canonical mapper 會 round-trip parserContext、assignment detail 與 item link", () => {
  const assignmentId = crypto.randomUUID();
  const linkId = crypto.randomUUID();
  const assignment = {
    id: assignmentId,
    title: "包裝設計專題",
    status: "未開始",
    priority: "中",
    parserVersion: "1.3.0",
    parserContext: parserContext(),
    submissionPlatform: "Moodle",
    filenameRule: "學號_姓名.pdf",
    penaltyRule: "逾期一天扣 10%",
  };
  const thing = assignmentToThing(assignment, "user-a");
  const detail = assignmentDetailToCloud(assignment, "user-a");
  const link = itemLinkToCloud({
    id: linkId,
    title: "Moodle",
    url: "https://moodle.example.edu/course/1",
  }, { accountId: "user-a", thingId: assignmentId });
  const projected = repositoryToStateInput({
    things: [thing],
    assignment_details: [detail],
    item_links: [link],
  }).assignments[0];

  assert.equal(thing.legacy_payload.parser_context.teacher.value, "陳老師");
  assert.equal(projected.parserContext.topic.value, "地方特色伴手禮");
  assert.equal(projected.parserContext.milestones[0].milestoneType, "discussion");
  assert.equal(projected.submissionPlatform, "Moodle");
  assert.equal(projected.filenameRule, "學號_姓名.pdf");
  assert.deepEqual(projected.parserContext.urls.map((item) => item.value), [
    "https://moodle.example.edu/course/1",
  ]);
});

test("durable create 會將補充欄位寫入 thing、detail、item_links 並可重新 hydrate", async () => {
  const runtime = await initializeFlowdayRuntime({
    config: {
      ...ENVIRONMENTS.local,
      appId: `flowday-parser-context-${crypto.randomUUID()}`,
    },
  });
  await hydrateLegacyStateFromRuntime();
  const assignmentId = crypto.randomUUID();
  const linkId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    title: "包裝設計專題",
    parserVersion: "1.3.0",
    parserContext: parserContext(),
    submissionPlatform: "Moodle",
    filenameRule: "學號_姓名.pdf",
    penaltyRule: "逾期一天扣 10%",
    resources: [{
      id: linkId,
      title: "Moodle",
      url: "https://moodle.example.edu/course/1",
    }],
  });
  await hydrateLegacyStateFromRuntime();

  assert.equal(
    runtime.repository.get("things", assignmentId).legacy_payload.parser_context.teacher.value,
    "陳老師",
  );
  assert.equal(
    runtime.repository.get("assignment_details", assignmentId).filename_rule,
    "學號_姓名.pdf",
  );
  assert.equal(
    runtime.repository.get("item_links", linkId).url,
    "https://moodle.example.edu/course/1",
  );
  assert.equal(getAssignment(assignmentId).parserContext.penaltyRule.value, "逾期一天扣 10%");
  assert.equal(getAssignment(assignmentId).resources[0].id, linkId);

  await updateAssignment(assignmentId, { title: "包裝設計專題（更新）" });
  await hydrateLegacyStateFromRuntime();
  assert.equal(getAssignment(assignmentId).parserContext.teacher.value, "陳老師");
  assert.equal(getAssignment(assignmentId).resources[0].id, linkId);
  runtime.local.close();
});

test("快速貼上確認頁清楚呈現並收集 Parser v4 補充欄位", async () => {
  const source = await readFile(
    new URL("../js/views/quick-paste.js", import.meta.url),
    "utf8",
  );
  assert.match(source, /公告補充資訊/);
  assert.match(source, /data-parser-context-field/);
  assert.match(source, /data-parser-url/);
  assert.match(source, /parserContext: mergeParserContexts/);
  assert.match(source, /resources: mergeResourceItems/);
});
