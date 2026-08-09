import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { ENVIRONMENTS } from "../js/config/environments.js";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { repositoryToStateInput } from "../js/data/mappers.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { SyncEngine } from "../js/sync/sync-engine.js";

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
const {
  createAssignment,
  createCourse,
  deleteAssignment,
  deleteCourse,
  removeDeliverable,
  removeSubtask,
  setNextTask,
  updateAssignment,
} = await import("../js/data/durable-actions.js");
const {
  hydrateLegacyStateFromRuntime,
  initializeFlowdayRuntime,
} = await import("../js/platform/runtime.js");
const { getAssignment } = await import("../js/state.js");

function localConfig(label) {
  return {
    ...ENVIRONMENTS.local,
    appId: `flowday-${label}-${crypto.randomUUID()}`,
  };
}

async function localRuntime(label) {
  const runtime = await initializeFlowdayRuntime({ config: localConfig(label) });
  await hydrateLegacyStateFromRuntime();
  return runtime;
}

async function clearOutbox(local) {
  for (const mutation of await local.listOutbox()) {
    await local.removeOutbox(mutation.sequence);
  }
}

test("note、reminder、unknown 與結構化項目可完整 round-trip 且保留 stable ID", async () => {
  const runtime = await localRuntime("block-roundtrip");
  const assignmentId = crypto.randomUUID();
  const requirementId = crypto.randomUUID();
  const criterionId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    title: "資料安全作業",
    notes: "原始備註",
    teacherRequirements: [{ id: requirementId, title: "至少 600 字" }],
    gradingCriteria: [{ id: criterionId, title: "內容完整" }],
    subtasks: [],
    deliverables: [],
  });
  const firstNoteId = runtime.repository
    .list("item_blocks")
    .find((item) => item.block_type === "note").id;
  const secondNoteId = crypto.randomUUID();
  const reminderId = crypto.randomUUID();
  const unknownId = crypto.randomUUID();
  await runtime.repository.mutateBatch([
    {
      entityType: "item_blocks",
      entity: {
        id: secondNoteId,
        thing_id: assignmentId,
        block_type: "note",
        content: "第二段備註",
        sort_order: 1,
      },
    },
    {
      entityType: "item_blocks",
      entity: {
        id: reminderId,
        thing_id: assignmentId,
        block_type: "reminder",
        content: "記得帶紙本",
      },
    },
    {
      entityType: "item_blocks",
      entity: {
        id: unknownId,
        thing_id: assignmentId,
        block_type: "unknown",
        content: "老師之後補充",
      },
    },
  ]);
  await hydrateLegacyStateFromRuntime();

  const hydrated = getAssignment(assignmentId);
  assert.equal(hydrated.notes, "原始備註\n第二段備註");
  assert.deepEqual(
    hydrated.resources.map((item) => [item.id, item.blockType, item.title]),
    [
      [reminderId, "reminder", "記得帶紙本"],
      [unknownId, "unknown", "老師之後補充"],
    ],
  );

  await updateAssignment(assignmentId, {
    ...hydrated,
    title: "資料安全作業（已檢查）",
    resources: [],
  });
  assert.deepEqual(
    runtime.repository
      .list("item_blocks")
      .filter((item) => item.block_type === "note")
      .map((item) => item.id),
    [firstNoteId, secondNoteId],
  );

  await updateAssignment(assignmentId, {
    ...getAssignment(assignmentId),
    notes: "更新後備註",
    teacherRequirements: [{ title: "至少 800 字" }],
    gradingCriteria: [{ title: "排版完整" }],
    resources: [],
  });
  const blocks = runtime.repository.list("item_blocks");
  assert.equal(blocks.find((item) => item.block_type === "note")?.content, "更新後備註");
  assert.equal(blocks.find((item) => item.block_type === "requirement")?.id, requirementId);
  assert.equal(blocks.find((item) => item.block_type === "grading-criterion")?.id, criterionId);
  assert.equal(blocks.find((item) => item.block_type === "reminder")?.id, reminderId);
  assert.equal(blocks.find((item) => item.block_type === "unknown")?.id, unknownId);
  runtime.local.close();
});

test("附件資訊使用 item_attachments round-trip，外部連結與穩定 ID 不混入 item_links", async () => {
  const runtime = await localRuntime("attachment-roundtrip");
  const assignmentId = crypto.randomUUID();
  const attachmentId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    title: "附件安全作業",
    subtasks: [],
    deliverables: [],
    attachments: [{
      id: attachmentId,
      title: "Figma 原始檔",
      provider: "figma",
      mediaType: "application/x-figma",
      externalUrl: "https://www.figma.com/file/flowday-demo",
    }],
  });
  await hydrateLegacyStateFromRuntime();

  const stored = runtime.repository.get("item_attachments", attachmentId);
  const assignment = getAssignment(assignmentId);
  assert.equal(stored.name, "Figma 原始檔");
  assert.equal(stored.external_url, "https://www.figma.com/file/flowday-demo");
  assert.equal(runtime.repository.list("item_links").length, 0);
  assert.deepEqual(
    assignment.resources.map((item) => [item.id, item.kind, item.title]),
    [[attachmentId, "attachment", "Figma 原始檔"]],
  );

  await updateAssignment(assignmentId, {
    ...assignment,
    attachments: [{
      ...assignment.resources[0],
      title: "Figma 最終檔",
    }],
  });
  assert.equal(runtime.repository.get("item_attachments", attachmentId).name, "Figma 最終檔");
  runtime.local.close();
});

test("刪除仍有內容的課程必須明確保留內容並原子解除關聯", async () => {
  const runtime = await localRuntime("course-unlink-delete");
  const courseId = await createCourse({ name: "安全刪除課程", teacher: "測試老師", color: "blue" });
  const assignmentId = await createAssignment({
    title: "需要保留的作業",
    courseId,
    subtasks: [],
    deliverables: [],
  });
  const examId = crypto.randomUUID();
  const ruleId = crypto.randomUUID();
  const exceptionId = crypto.randomUUID();
  await runtime.repository.mutateBatch([
    {
      entityType: "things",
      entity: {
        id: examId,
        title: "需要保留的考試",
        type: "exam",
        status: "planned",
        course_id: courseId,
      },
    },
    {
      entityType: "course_schedule_rules",
      entity: {
        id: ruleId,
        course_id: courseId,
        semester_id: crypto.randomUUID(),
        weekday: 1,
        start_time: "09:00",
        end_time: "10:00",
      },
    },
    {
      entityType: "course_occurrence_exceptions",
      entity: {
        id: exceptionId,
        schedule_rule_id: ruleId,
        occurrence_date: "2026-08-03",
        exception_type: "cancelled",
      },
    },
  ]);
  await hydrateLegacyStateFromRuntime();

  assert.deepEqual(await deleteCourse(courseId), {
    ok: false,
    reason: "課程仍有相關內容",
    relatedCount: 2,
  });
  assert.ok(runtime.repository.get("courses", courseId));

  const result = await deleteCourse(courseId, { preserveRelated: true });
  assert.equal(result.ok, true);
  assert.equal(result.unlinkedCount, 2);
  assert.equal(runtime.repository.get("courses", courseId), null);
  assert.equal(runtime.repository.get("things", assignmentId)?.course_id, null);
  assert.equal(runtime.repository.get("things", examId)?.course_id, null);
  assert.ok(runtime.repository.get("course_schedule_rules", ruleId, { includeDeleted: true })?.deleted_at);
  assert.ok(runtime.repository.get("course_occurrence_exceptions", exceptionId, { includeDeleted: true })?.deleted_at);
  runtime.local.close();
});

test("mapper 不會把 note 清空，並保留 reminder 與 unknown 的 block type", () => {
  const assignmentId = crypto.randomUUID();
  const snapshot = repositoryToStateInput({
    assignments: [{
      id: assignmentId,
      title: "Mapper 作業",
      user_id: "user-a",
      status: "not-started",
      priority: "normal",
    }],
    assignment_blocks: [
      {
        id: "note-1",
        assignment_id: assignmentId,
        block_type: "note",
        content: "完整備註",
      },
      {
        id: "reminder-1",
        assignment_id: assignmentId,
        block_type: "reminder",
        content: "課前提醒",
      },
      {
        id: "unknown-1",
        assignment_id: assignmentId,
        block_type: "unknown",
        content: "待分類",
      },
    ],
  });
  assert.equal(snapshot.assignments[0].notes, "完整備註");
  assert.deepEqual(
    snapshot.resources.map((item) => item.blockType),
    ["reminder", "unknown"],
  );
});

test("Schema 3 Tombstone 會遮蔽仍保留的 Schema 2 來源列，避免重啟後復活", () => {
  const assignmentId = crypto.randomUUID();
  const snapshot = repositoryToStateInput({
    assignments: [{
      id: assignmentId,
      title: "舊來源仍保留",
      status: "not-started",
      priority: "normal",
      deleted_at: null,
    }],
    things: [{
      id: assignmentId,
      user_id: "user-a",
      title: "已移到垃圾桶",
      type: "assignment",
      status: "not-started",
      priority: "normal",
      source: "legacy",
      version: 1,
      revision: 2,
      created_at: "2026-07-28T00:00:00.000Z",
      updated_at: "2026-07-28T01:00:00.000Z",
      deleted_at: "2026-07-28T01:00:00.000Z",
      client_mutation_id: crypto.randomUUID(),
    }],
  });
  assert.deepEqual(snapshot.assignments, []);
});

test("刪除目前 next task 會在同一 durable batch 同步 assignment fallback", async () => {
  const runtime = await localRuntime("next-task");
  const assignmentId = crypto.randomUUID();
  const courseId = crypto.randomUUID();
  const firstTaskId = crypto.randomUUID();
  const secondTaskId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    courseId,
    title: "下一步測試",
    nextTaskId: firstTaskId,
    subtasks: [
      { id: firstTaskId, title: "第一步" },
      { id: secondTaskId, title: "第二步" },
    ],
    deliverables: [],
    teacherRequirements: [],
    gradingCriteria: [],
  });
  await clearOutbox(runtime.local);

  await removeSubtask(assignmentId, firstTaskId);

  assert.equal(
    runtime.repository.get("things", assignmentId).legacy_payload.next_action,
    secondTaskId,
  );
  assert.deepEqual(
    (await runtime.local.listOutbox()).map((item) => item.entityType),
    ["item_blocks", "things"],
  );
  runtime.local.close();
});

test("作業子項操作拒絕跨作業 ID、錯誤類型與已完成的下一步", async () => {
  const runtime = await localRuntime("assignment-child-guard");
  const firstAssignmentId = crypto.randomUUID();
  const secondAssignmentId = crypto.randomUUID();
  const firstTaskId = crypto.randomUUID();
  const secondTaskId = crypto.randomUUID();
  const secondDeliveryId = crypto.randomUUID();
  await createAssignment({
    id: firstAssignmentId,
    title: "第一份作業",
    subtasks: [{ id: firstTaskId, title: "可執行步驟" }],
    deliverables: [],
  });
  await createAssignment({
    id: secondAssignmentId,
    title: "第二份作業",
    subtasks: [{ id: secondTaskId, title: "已完成步驟", done: true }],
    deliverables: [{ id: secondDeliveryId, title: "第二份交付物" }],
  });

  assert.equal(await removeSubtask(firstAssignmentId, secondTaskId), false);
  assert.equal(await removeDeliverable(firstAssignmentId, secondDeliveryId), false);
  assert.equal(await removeDeliverable(secondAssignmentId, secondTaskId), false);
  assert.equal(await setNextTask(firstAssignmentId, secondTaskId), false);
  assert.equal(await setNextTask(secondAssignmentId, secondTaskId), false);
  assert.ok(runtime.repository.get("item_blocks", secondTaskId));
  assert.ok(runtime.repository.get("item_blocks", secondDeliveryId));
  runtime.local.close();
});

test("刪除作業會先送出子 block Tombstone，再送父 assignment Tombstone", async () => {
  const runtime = await localRuntime("delete-order");
  const assignmentId = crypto.randomUUID();
  const courseId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    courseId,
    title: "刪除順序測試",
    subtasks: [{ id: crypto.randomUUID(), title: "子項目" }],
    deliverables: [{ id: crypto.randomUUID(), title: "交付物" }],
    teacherRequirements: [],
    gradingCriteria: [],
  });
  await clearOutbox(runtime.local);

  await deleteAssignment(assignmentId);

  assert.deepEqual(
    (await runtime.local.listOutbox()).map((item) => item.entityType),
    ["item_blocks", "item_blocks", "assignment_details", "things"],
  );
  runtime.local.close();
});

test("pullAll 會分頁取得超過單頁上限的資料", async () => {
  const rows = Array.from({ length: 1_205 }, (_, index) => ({
    id: crypto.randomUUID(),
    user_id: "user-a",
    name: `課程 ${index}`,
  }));
  const ranges = [];
  const received = [];
  const client = {
    from(table) {
      const query = {
        select() {
          return query;
        },
        eq() {
          return query;
        },
        order() {
          return query;
        },
        async range(from, to) {
          if (table !== "courses") return { data: [], error: null };
          ranges.push([from, to]);
          return { data: rows.slice(from, to + 1), error: null };
        },
      };
      return query;
    },
  };
  const sync = new SyncEngine({
    client,
    repository: {
      async applyRemoteRows(entityType, page) {
        if (entityType === "courses") received.push(...page);
      },
    },
    localDatabase: {},
    accountId: "user-a",
  });

  await sync.pullAll();

  assert.equal(received.length, 1_205);
  assert.deepEqual(ranges, [[0, 499], [500, 999], [1000, 1499]]);
});

test("同一 entity 的連續離線 mutation 會承接前一筆 server revision", async () => {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `flowday-self-conflict-${crypto.randomUUID()}`,
    accountId: "user-a",
  });
  const repository = new FlowdayRepository(local, { accountId: "user-a" });
  await repository.initialize();
  const baseRevisions = [];
  let server = null;
  const client = {
    async rpc(_name, parameters) {
      baseRevisions.push(parameters.base_revision);
      const currentRevision = server?.revision ?? 0;
      if (parameters.base_revision !== currentRevision) {
        return {
          data: {
            status: "conflict",
            server_revision: currentRevision,
            server_entity: server,
          },
          error: null,
        };
      }
      server = {
        ...parameters.payload,
        id: parameters.entity_id,
        user_id: "user-a",
        revision: currentRevision + 1,
        client_mutation_id: parameters.client_mutation_id,
      };
      return { data: { status: "applied", entity: server }, error: null };
    },
  };
  const sync = new SyncEngine({
    client,
    repository,
    localDatabase: local,
    accountId: "user-a",
  });
  repository.syncEngine = sync;
  const id = crypto.randomUUID();
  await repository.mutate("courses", { id, name: "第一版" });
  await repository.mutate("courses", { id, name: "第二版" });

  await sync.flushOutbox();

  assert.deepEqual(baseRevisions, [0, 1]);
  assert.equal(server.name, "第二版");
  assert.equal((await local.listOutbox()).length, 0);
  assert.equal((await local.listConflicts()).length, 0);
  local.close();
});

test("Runtime 啟動會安全執行 Schema 3 Entity Migration 並立即 hydrate 相容 UI", async () => {
  const config = localConfig("runtime-migration");
  const local = await createLocalDatabase({
    indexedDB,
    appId: config.appId,
    accountId: "local-preview",
  });
  const repository = new FlowdayRepository(local, { accountId: "local-preview" });
  await repository.initialize();
  const assignmentId = crypto.randomUUID();
  const blockId = crypto.randomUUID();
  await repository.mutateBatch([
    {
      entityType: "assignments",
      entity: {
        id: assignmentId,
        title: "啟動遷移作業",
        status: "in-progress",
        priority: "normal",
        next_action: blockId,
      },
    },
    {
      entityType: "assignment_blocks",
      entity: {
        id: blockId,
        assignment_id: assignmentId,
        block_type: "task",
        content: "核對資料",
        completed: false,
      },
    },
  ]);
  local.close();

  const runtime = await initializeFlowdayRuntime({ config });

  assert.equal(runtime.schema3Migration.ok, true);
  assert.equal(runtime.repository.get("things", assignmentId).title, "啟動遷移作業");
  assert.equal(runtime.repository.get("item_blocks", blockId).content, "核對資料");
  assert.equal(getAssignment(assignmentId).subtasks[0].id, blockId);
  assert.equal(getAssignment(assignmentId).nextStepId, blockId);
  runtime.local.close();
});

test("Durable Action 只寫 Schema 3 Repository，legacy state 僅由投影更新", async () => {
  const runtime = await localRuntime("single-source");
  const assignmentId = crypto.randomUUID();
  const courseId = crypto.randomUUID();

  const createdId = await createAssignment({
    id: assignmentId,
    courseId,
    title: "單一資料來源作業",
    subtasks: [{ id: crypto.randomUUID(), title: "正式項目" }],
    deliverables: [],
    teacherRequirements: [],
    gradingCriteria: [],
  });

  assert.equal(createdId, assignmentId);
  assert.equal(runtime.repository.get("assignments", assignmentId), null);
  assert.equal(runtime.repository.get("things", assignmentId).title, "單一資料來源作業");
  assert.equal(getAssignment(assignmentId).title, "單一資料來源作業");
  assert.deepEqual(
    (await runtime.local.listOutbox()).map((item) => item.entityType),
    ["things", "assignment_details", "item_blocks"],
  );
  runtime.local.close();
});

test("重新初始化 Runtime 會釋放舊 Repository 投影與本機連線", async () => {
  const first = await localRuntime("runtime-release-first");
  assert.equal(first.repository.listeners.size, 1);

  const second = await localRuntime("runtime-release-second");

  assert.equal(first.repository.listeners.size, 0);
  assert.equal(second.repository.listeners.size, 1);
});

test("作業資源使用 item_links round-trip，刪除父項前先保留子 Tombstone", async () => {
  const runtime = await localRuntime("item-links-roundtrip");
  const assignmentId = crypto.randomUUID();
  const linkId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    title: "資源連結作業",
    resources: [{
      id: linkId,
      title: "Moodle",
      url: "https://moodle.example.edu/course/1",
    }],
  });

  assert.equal(runtime.repository.get("item_links", linkId).thing_id, assignmentId);
  assert.deepEqual(
    getAssignment(assignmentId).resources.map(({ id, title, url }) => ({ id, title, url })),
    [{
      id: linkId,
      title: "Moodle",
      url: "https://moodle.example.edu/course/1",
    }],
  );

  await updateAssignment(assignmentId, {
    ...getAssignment(assignmentId),
    resources: [{ title: "課程平台", url: "https://moodle.example.edu/course/1" }],
  });
  assert.equal(runtime.repository.list("item_links").length, 1);
  assert.equal(runtime.repository.list("item_links")[0].id, linkId);

  await deleteAssignment(assignmentId);
  assert.equal(runtime.repository.get("item_links", linkId), null);
  assert.equal(
    runtime.repository.get("item_links", linkId, { includeDeleted: true }).deleted_at != null,
    true,
  );
  runtime.local.close();
});

test("不安全資源協定在 durable transaction 前被拒絕", async () => {
  const runtime = await localRuntime("unsafe-item-link");
  const assignmentId = crypto.randomUUID();
  await assert.rejects(
    createAssignment({
      id: assignmentId,
      title: "不安全連結",
      resources: [{ title: "腳本", url: "javascript:alert(1)" }],
    }),
    /只支援 HTTPS 或 HTTP/,
  );
  assert.equal(runtime.repository.get("things", assignmentId), null);
  assert.equal(runtime.repository.list("item_links").length, 0);
  runtime.local.close();
});

test("assignment_details 專屬欄位投影後仍可編輯，不會變成第二份資料", async () => {
  const runtime = await localRuntime("assignment-details-projection");
  const assignmentId = crypto.randomUUID();
  await createAssignment({
    id: assignmentId,
    title: "完整作業欄位",
    assignmentType: "作品",
    estimatedMinutes: 180,
    submissionPlatform: "Moodle",
    filenameRule: "學號_姓名.pdf",
    penaltyRule: "逾期一天扣 10%",
  });
  const detail = runtime.repository.get("assignment_details", assignmentId);
  assert.equal(detail.estimated_minutes, 180);
  assert.equal(detail.filename_rule, "學號_姓名.pdf");
  assert.equal(getAssignment(assignmentId).submissionPlatform, "Moodle");
  assert.equal(getAssignment(assignmentId).penaltyRule, "逾期一天扣 10%");
  runtime.local.close();
});
