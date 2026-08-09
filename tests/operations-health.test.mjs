import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  __resetDiagnosticsForTests,
  getIssues,
} from "../js/diagnostics/diagnostics.js";
import {
  __resetHealthCheckForTests,
  requiresBottomSafeArea,
  runSystemHealthCheck,
} from "../js/diagnostics/health-check.js";
import {
  __resetOperationsForTests,
  guardEntity,
  markRouteChanged,
  runOperation,
  runStateTransaction,
} from "../js/diagnostics/operations.js";

function healthyState() {
  return {
    courses: [{ id: "course-1", name: "課程" }],
    assignments: [{
      id: "assignment-1",
      courseId: "course-1",
      title: "作業",
      dueAt: "2026-07-30T23:59",
      nextStepId: "task-1",
      completedAt: null,
    }],
    tasks: [{
      id: "task-1",
      assignmentId: "assignment-1",
      title: "步驟",
      scheduledDate: "2026-07-25",
      done: false,
    }],
    deliverables: [{ id: "delivery-1", assignmentId: "assignment-1", title: "PDF", done: false }],
    requirements: [],
    gradingCriteria: [],
    resources: [],
    preferences: {
      theme: "auto",
      assignmentViewMode: "detailed",
      courseViewMode: "detailed",
      preserveAssignmentFilters: false,
    },
  };
}

function healthyRuntime(overrides = {}) {
  const metadata = new Map([["schema3EntityMigration", { ok: true }]]);
  const runtime = {
    accountId: "user-a",
    offline: true,
    config: {
      cloudDbSchema: 1,
      supabase: { enabled: false },
    },
    authState: { status: "disabled" },
    schema3Migration: { ok: true },
    repository: {
      snapshot: () => ({
        courses: [{ id: "course-1", name: "課程" }],
        things: [{
          id: "thing-1",
          type: "assignment",
          course_id: "course-1",
          title: "作業",
          status: "in-progress",
          due_date: "2026-07-30",
          due_time: "23:59",
        }],
        assignment_details: [{ id: "thing-1", thing_id: "thing-1" }],
        item_blocks: [{ id: "block-1", thing_id: "thing-1", block_type: "task" }],
      }),
    },
    local: {
      async putMetadata(id, value) {
        metadata.set(id, structuredClone(value));
      },
      async getMetadata(id) {
        return structuredClone(metadata.get(id) ?? null);
      },
      async listOutbox() {
        return [];
      },
      async listConflicts() {
        return [];
      },
    },
    sync: null,
  };
  return Object.assign(runtime, overrides);
}

beforeEach(() => {
  delete globalThis.window;
  __resetDiagnosticsForTests();
  __resetOperationsForTests();
  __resetHealthCheckForTests();
});

test("非同步操作會阻止相同 key 重複提交", async () => {
  let finish;
  const first = runOperation({
    key: "save",
    execute: () => new Promise((resolve) => {
      finish = resolve;
    }),
  });
  await Promise.resolve();
  const duplicate = await runOperation({ key: "save", execute: () => true });
  assert.equal(duplicate.duplicate, true);
  finish("done");
  assert.equal((await first).ok, true);
});

test("操作超時會停止等待並建立可理解問題", async () => {
  const result = await runOperation({
    key: "slow-save",
    label: "儲存作業",
    issueType: "assignment-save-failed",
    timeoutMs: 8,
    slowMs: 2,
    execute: () => new Promise(() => {}),
  });
  assert.equal(result.timeout, true);
  assert.equal(getIssues()[0].title, "作業編輯頁無法儲存");
});

test("transaction 失敗會 rollback 原狀態", () => {
  const model = { count: 1 };
  const result = runStateTransaction({
    key: "transaction",
    snapshot: () => model,
    rollback: (snapshot) => Object.assign(model, snapshot),
    execute: () => {
      model.count = 2;
      throw new Error("failed");
    },
  });
  assert.equal(result.ok, false);
  assert.equal(model.count, 1);
});

test("route 改變後忽略過期非同步結果", async () => {
  let finish;
  const pending = runOperation({
    key: "load-route-data",
    execute: () => new Promise((resolve) => {
      finish = resolve;
    }),
  });
  await Promise.resolve();
  markRouteChanged();
  finish("late");
  const result = await pending;
  assert.equal(result.stale, true);
  assert.equal(result.value, null);
});

test("entity guard 找不到資料時建立友善問題", () => {
  assert.equal(guardEntity(null, { entityType: "作業", location: "作業詳情" }), false);
  const issue = getIssues()[0];
  assert.equal(issue.title, "作業已不存在");
  assert.equal(issue.location, "作業詳情");
});

test("健康檢查正常資料回傳正常", async () => {
  const result = await runSystemHealthCheck({
    state: healthyState(),
    environment: { skipNetwork: true },
    report: false,
  });
  assert.equal(result.status, "正常");
  assert.equal(result.summary.error, 0);
});

test("Runtime 健康檢查會實際探測 IndexedDB、Schema 3 與 canonical 關聯", async () => {
  const result = await runSystemHealthCheck({
    state: healthyState(),
    runtime: healthyRuntime(),
    environment: { skipNetwork: true },
    report: false,
  });
  assert.equal(result.status, "正常");
  assert.equal(result.checks.find((item) => item.id === "indexeddb-read-write").ok, true);
  assert.equal(result.checks.find((item) => item.id === "schema3-migration").ok, true);
  assert.equal(result.checks.find((item) => item.id === "canonical-relations").ok, true);
});

test("Outbox 尚有 Schema 3 變更時不得把 synced 當成健康", async () => {
  const runtime = healthyRuntime({
    offline: false,
    config: { cloudDbSchema: 1, supabase: { enabled: true } },
    authState: { status: "authenticated" },
    sync: { state: () => ({ status: "synced" }) },
  });
  runtime.local.listOutbox = async () => [{
    entityType: "things",
    entityId: "thing-1",
    status: "pending",
  }];
  const result = await runSystemHealthCheck({
    state: healthyState(),
    runtime,
    environment: { skipNetwork: true },
    report: false,
  });
  assert.equal(result.status, "發現問題");
  assert.equal(result.checks.find((item) => item.id === "sync-status-consistency").ok, false);
  assert.equal(result.checks.find((item) => item.id === "cloud-schema-compatibility").ok, false);
});

test("健康檢查會找出 Schema 3 orphan block", async () => {
  const runtime = healthyRuntime();
  runtime.repository.snapshot = () => ({
    courses: [],
    things: [],
    item_blocks: [{ id: "orphan", thing_id: "missing", block_type: "task" }],
  });
  const result = await runSystemHealthCheck({
    state: healthyState(),
    runtime,
    environment: { skipNetwork: true },
    report: false,
  });
  assert.equal(result.status, "發現問題");
  assert.equal(result.checks.find((item) => item.id === "canonical-relations").ok, false);
});

test("底部安全區只在 iOS 或 standalone 環境列為必要檢查", () => {
  assert.equal(requiresBottomSafeArea({
    navigator: { userAgent: "Desktop Browser", platform: "MacIntel", maxTouchPoints: 0 },
    matchMedia: () => ({ matches: false }),
  }), false);
  assert.equal(requiresBottomSafeArea({
    navigator: { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 },
    matchMedia: () => ({ matches: false }),
  }), true);
  assert.equal(requiresBottomSafeArea({
    navigator: {
      userAgent: "Mozilla/5.0 Macintosh AppleWebKit/605.1.15 Version/18.0 Mobile Safari/605.1.15",
      platform: "MacIntel",
      maxTouchPoints: 5,
    },
    matchMedia: () => ({ matches: false }),
  }), true);
  assert.equal(requiresBottomSafeArea({
    navigator: {
      userAgent: "Mozilla/5.0 Macintosh AppleWebKit/537.36 Chrome/126 Safari/537.36",
      platform: "MacIntel",
      maxTouchPoints: 5,
    },
    matchMedia: () => ({ matches: false }),
  }), false);
  assert.equal(requiresBottomSafeArea({
    navigator: { userAgent: "Desktop Browser", standalone: true },
    matchMedia: () => ({ matches: true }),
  }), true);
});

test("健康檢查會辨識失效 nextTaskId 為警告", async () => {
  const state = healthyState();
  state.assignments[0].nextStepId = "missing-task";
  const result = await runSystemHealthCheck({
    state,
    environment: { skipNetwork: true },
    report: false,
  });
  assert.equal(result.status, "需要注意");
  assert.equal(result.checks.find((item) => item.id === "next-task-relation").ok, false);
});

test("健康檢查會把重複 ID 判為嚴重", async () => {
  const state = healthyState();
  state.deliverables[0].id = "task-1";
  const result = await runSystemHealthCheck({
    state,
    environment: { skipNetwork: true },
    report: false,
  });
  assert.equal(result.status, "發現問題");
  assert.equal(result.checks.find((item) => item.id === "duplicate-ids").severity, "嚴重");
});

test("相同健康問題只更新 fingerprint 次數", async () => {
  const state = healthyState();
  state.assignments[0].nextStepId = "missing-task";
  await runSystemHealthCheck({ state, environment: { skipNetwork: true } });
  await runSystemHealthCheck({ state, environment: { skipNetwork: true } });
  const issues = getIssues().filter((issue) => issue.fingerprint === "health:next-task-relation");
  assert.equal(issues.length, 1);
  assert.equal(issues[0].count, 2);
});
