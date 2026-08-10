import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  __resetDiagnosticsForTests,
  getIssues,
  reportIssue,
} from "../js/diagnostics/diagnostics.js";
import { OPERATION_MARKER_KEY } from "../js/diagnostics/operations.js";
import {
  buildDiagnosticInfo,
  buildDiagnosticReport,
  copyDiagnosticReport,
  diagnosticReportText,
} from "../js/diagnostics/report.js";
import {
  __resetSafeModeForTests,
  enterSafeMode,
  leaveSafeMode,
  recordCriticalFailure,
  safeModeState,
} from "../js/diagnostics/safe-mode.js";
import {
  __resetStartupRecoveryForTests,
  beginStartupRecovery,
  markStartupFailure,
  resolveObsoleteAuthCallbackIssues,
} from "../js/diagnostics/startup-recovery.js";
import { APP_METADATA } from "../js/metadata.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function installWindow() {
  globalThis.window = {
    location: { hash: "#/settings?token=private" },
    sessionStorage: memoryStorage(),
    localStorage: memoryStorage(),
    navigator: { language: "zh-TW", onLine: true, standalone: false },
    matchMedia: () => ({ matches: false }),
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: { width: 390, height: 518 },
  };
  return window;
}

beforeEach(() => {
  delete globalThis.window;
  __resetDiagnosticsForTests();
  installWindow();
  __resetSafeModeForTests();
  __resetStartupRecoveryForTests();
});

test("連續三次嚴重顯示失敗會進入安全模式", () => {
  assert.equal(recordCriticalFailure("render"), false);
  assert.equal(recordCriticalFailure("render"), false);
  assert.equal(recordCriticalFailure("render"), true);
  assert.equal(safeModeState().active, true);
});

test("安全模式可安全離開且不修改正式資料", () => {
  enterSafeMode("test");
  assert.equal(safeModeState().active, true);
  leaveSafeMode();
  assert.equal(safeModeState().active, false);
});

test("啟動恢復會偵測未完成 transaction 並清除暫存標記", () => {
  window.sessionStorage.setItem(OPERATION_MARKER_KEY, JSON.stringify({
    key: "assignment:update",
    startedAt: new Date().toISOString(),
  }));
  const result = beginStartupRecovery({ route: "#/assignments", routeKnown: true });
  assert.equal(result.unfinishedOperation.key, "assignment:update");
  assert.equal(window.sessionStorage.getItem(OPERATION_MARKER_KEY), null);
  assert.equal(getIssues().some((issue) => issue.title === "上次操作沒有完成確認"), true);
});

test("上次啟動失敗會要求安全模式", () => {
  markStartupFailure("#/assignments", new Error("boot failed"));
  const result = beginStartupRecovery({ route: "#/assignments", routeKnown: true });
  assert.equal(result.safeMode, true);
  assert.equal(safeModeState().active, true);
});

test("無效舊 route 會記錄並安全返回", () => {
  const result = beginStartupRecovery({ route: "#/missing?token=secret", routeKnown: false });
  assert.equal(result.routeKnown, false);
  assert.equal(getIssues().some((issue) => issue.fingerprint === "startup:invalid-route"), true);
});

test("已修復的 OAuth callback 假警告只標記恢復，不影響其他無效 route", () => {
  window.location.hash = "#/auth/callback";
  const callbackIssue = reportIssue({
    type: "route-error",
    fingerprint: "startup:invalid-route",
    title: "上次停留的頁面已不存在",
    reason: "無法識別路徑 #/auth/callback",
    route: "#/auth/callback",
  });
  assert.equal(resolveObsoleteAuthCallbackIssues(), 1);
  assert.equal(getIssues().find((issue) => issue.id === callbackIssue.id)?.resolved, true);

  window.location.hash = "#/still-missing";
  const otherIssue = reportIssue({
    type: "route-error",
    fingerprint: "startup:another-invalid-route",
    reason: "無法識別路徑 #/still-missing",
    route: "#/still-missing",
  });
  assert.equal(resolveObsoleteAuthCallbackIssues(), 0);
  assert.equal(getIssues().find((issue) => issue.id === otherIssue.id)?.resolved, false);
});

test("診斷資訊只輸出數量，不輸出作業與老師內容", () => {
  const state = {
    courses: [{ id: "c1", name: "私人課程", teacher: "王老師" }],
    assignments: [{ id: "a1", title: "私人作業全文" }],
    tasks: [{ id: "t1", title: "私人任務" }],
    deliverables: [],
    preferences: { theme: "dark", assignmentViewMode: "compact", courseViewMode: "detailed" },
    ui: { assignmentList: { statusFilter: "全部", searchQuery: "秘密", advancedFilters: {} } },
  };
  const report = buildDiagnosticReport({ state, route: "#/settings?token=secret" });
  const serialized = JSON.stringify(report);
  assert.equal(report.entityCounts.assignments, 1);
  assert.doesNotMatch(serialized, /私人課程|王老師|私人作業全文|私人任務|秘密|secret/);
});

test("診斷純文字包含集中式版本與健康摘要", () => {
  const report = buildDiagnosticReport({ state: {}, route: "#/" });
  const text = diagnosticReportText(report);
  assert.deepEqual(report.viewport, { width: 390, height: 844 });
  assert.deepEqual(report.visualViewport, { width: 390, height: 518 });
  assert.match(text, new RegExp(`App Version：${APP_METADATA.appVersion.replaceAll(".", "\\.")}`));
  assert.match(text, /Git Commit：/);
  assert.match(text, /Visual Viewport：390 × 518/);
  assert.match(text, /Health：/);
});

test("複製診斷成功不建立問題", async () => {
  let copied = "";
  const result = await copyDiagnosticReport("safe report", {
    navigator: { clipboard: { writeText: async (value) => { copied = value; } } },
  });
  assert.equal(result.ok, true);
  assert.equal(copied, "safe report");
  assert.equal(getIssues().length, 0);
});

test("複製診斷失敗會提供手動文字並加入問題中心", async () => {
  const result = await copyDiagnosticReport("manual report", { navigator: {} });
  assert.equal(result.ok, false);
  assert.equal(result.manualText, "manual report");
  assert.equal(getIssues()[0].title, "診斷報告無法複製");
});

test("舊 diagnostics schema 會補上版本 metadata", () => {
  const oldIssue = reportIssue({ type: "runtime-error", appVersion: "" });
  assert.equal(oldIssue.buildId, APP_METADATA.buildId);
  assert.equal(oldIssue.gitCommit, APP_METADATA.gitCommit);
  const info = buildDiagnosticInfo({ state: {}, route: "#/" });
  assert.equal(info.diagnosticsSchemaVersion, APP_METADATA.diagnosticsSchemaVersion);
});
