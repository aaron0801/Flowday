import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  __resetDiagnosticsForTests,
  canRetryIssue,
  clearResolvedIssues,
  diagnosticsSummary,
  exportDiagnostics,
  filterDiagnosticIssues,
  getIssue,
  getIssues,
  issueFingerprint,
  issueCopyText,
  installGlobalDiagnostics,
  MAX_ISSUES,
  registerRetryAction,
  reportIssue,
  resolveIssue,
  retryIssue,
  subscribeDiagnostics,
} from "../js/diagnostics/diagnostics.js";

beforeEach(() => {
  __resetDiagnosticsForTests();
  delete globalThis.window;
});

test("使用者問題文案優先顯示位置、操作、原因與建議", () => {
  const issue = reportIssue({
    type: "assignment-save-failed",
    title: "作業編輯頁無法儲存",
    location: "作業 → 色彩觀察紀錄 → 編輯",
    blockedAction: "儲存修改",
    reason: "截止日期早於目前日期",
    recommendation: "重新確認日期後再儲存",
    error: new TypeError("Cannot read properties of undefined"),
  });

  assert.equal(issue.title, "作業編輯頁無法儲存");
  assert.equal(issue.location, "作業 → 色彩觀察紀錄 → 編輯");
  assert.equal(issue.blockedAction, "儲存修改");
  assert.equal(issue.reason, "截止日期早於目前日期");
  assert.equal(issue.recommendation, "重新確認日期後再儲存");
  assert.equal(issue.technical.name, "TypeError");
  assert.match(issue.technical.summary, /Cannot read properties/);
  assert.doesNotMatch(issue.description, /TypeError|undefined/);
});

test("相同 fingerprint 只更新次數與最後發生時間", () => {
  const first = reportIssue({
    type: "route-error",
    route: "#/assignments",
    operation: "切換頁面",
    reason: "目標頁面無法開啟",
  });
  const second = reportIssue({
    type: "route-error",
    route: "#/assignments",
    operation: "切換頁面",
    reason: "目標頁面無法開啟",
  });

  assert.equal(first.id, second.id);
  assert.equal(second.count, 2);
  assert.equal(getIssues().length, 1);
});

test("fingerprint 會正規化動態識別碼與長數字", () => {
  const left = issueFingerprint({
    type: "runtime-error",
    route: "#/settings",
    reason: "item 1234567890123 550e8400-e29b-41d4-a716-446655440000 failed",
  });
  const right = issueFingerprint({
    type: "runtime-error",
    route: "#/settings",
    reason: "item 9999999999999 c56a4180-65aa-42ec-a945-5fd21dec0538 failed",
  });
  assert.equal(left, right);
});

test("問題可標記解決，復發後會重新變成未解決", () => {
  const issue = reportIssue({ type: "parser-failed", reason: "整理程序中斷" });
  assert.equal(resolveIssue(issue.id), true);
  assert.equal(getIssue(issue.id).resolved, true);

  reportIssue({ type: "parser-failed", reason: "整理程序中斷" });
  assert.equal(getIssue(issue.id).resolved, false);
  assert.equal(getIssue(issue.id).count, 2);
});

test("清除只移除已解決問題", () => {
  const resolved = reportIssue({ type: "parser-empty", reason: "內容太短" });
  reportIssue({ type: "route-error", reason: "路由失敗" });
  resolveIssue(resolved.id);

  assert.equal(clearResolvedIssues(), 1);
  assert.equal(getIssues().length, 1);
  assert.equal(getIssues()[0].type, "route-error");
});

test("問題數量限制為 100 筆並保留未解決項目", () => {
  for (let index = 0; index < MAX_ISSUES + 12; index += 1) {
    reportIssue({
      type: "health-check",
      route: `#/health/${index}`,
      reason: `檢查項目 ${index} 未通過`,
    });
  }
  assert.equal(getIssues().length, MAX_ISSUES);
  assert.equal(diagnosticsSummary().unresolved, MAX_ISSUES);
});

test("匯出診斷資料會隱藏實體識別碼與敏感技術字串", () => {
  reportIssue({
    type: "assignment-save-failed",
    assignmentId: "assignment-private",
    courseId: "course-private",
    error: new Error("request ?token=secret-value failed with Bearer abcdefghijklmnop"),
  });
  const exported = exportDiagnostics();
  const issue = exported.issues[0];

  assert.equal(issue.assignmentId, "[已隱藏]");
  assert.equal(issue.courseId, "[已隱藏]");
  assert.doesNotMatch(issue.technical.summary, /secret-value|abcdefghijklmnop/);
});

test("重新嘗試成功後自動標記問題已解決", async () => {
  let attempts = 0;
  registerRetryAction("retry-save", () => {
    attempts += 1;
    return true;
  });
  const issue = reportIssue({
    type: "assignment-save-failed",
    retryActionId: "retry-save",
  });

  assert.equal(canRetryIssue(issue.id), true);
  const result = await retryIssue(issue.id);
  assert.equal(result.ok, true);
  assert.equal(attempts, 1);
  assert.equal(getIssue(issue.id).resolved, true);
});

test("訂閱者自身失敗不會形成診斷遞迴", () => {
  const unsubscribe = subscribeDiagnostics(() => {
    throw new Error("subscriber failed");
  });
  assert.doesNotThrow(() => reportIssue({ type: "runtime-error", reason: "測試錯誤" }));
  assert.equal(getIssues().length, 1);
  unsubscribe();
});

test("localStorage 無法讀取時退回本次記憶體並建立友善問題", () => {
  globalThis.window = {
    location: { hash: "#/settings" },
    localStorage: {
      getItem() {
        throw new Error("storage denied");
      },
      setItem() {
        throw new Error("storage denied");
      },
    },
    matchMedia: () => ({ matches: false }),
    innerWidth: 390,
    innerHeight: 844,
    dispatchEvent() {},
  };

  reportIssue({ type: "preferences-read-failed" });
  const issues = getIssues();
  assert.equal(issues.some((issue) => issue.type === "diagnostics-storage-failed"), true);
  assert.equal(issues.some((issue) => issue.type === "preferences-read-failed"), true);
});

test("全域捕捉會記錄 runtime error 與 promise rejection", () => {
  const listeners = new Map();
  globalThis.window = {
    location: { hash: "#/assignments" },
    localStorage: {
      getItem: () => null,
      setItem() {},
    },
    matchMedia: () => ({ matches: false }),
    innerWidth: 390,
    innerHeight: 844,
    addEventListener(type, callback) {
      listeners.set(type, callback);
    },
    dispatchEvent() {},
  };

  installGlobalDiagnostics();
  listeners.get("error")({
    error: new TypeError("render failed"),
    message: "render failed",
  });
  listeners.get("unhandledrejection")({
    reason: new Error("request failed"),
  });

  assert.equal(getIssues().some((issue) => issue.type === "runtime-error"), true);
  assert.equal(getIssues().some((issue) => issue.type === "promise-rejection"), true);
});

test("問題中心篩選可區分未解決、已恢復、嚴重與目前頁面", () => {
  const first = reportIssue({ type: "route-error", route: "#/assignments" });
  const second = reportIssue({ type: "render-error", route: "#/settings", severity: "嚴重" });
  resolveIssue(first.id);
  const issues = getIssues();

  assert.deepEqual(filterDiagnosticIssues(issues, "resolved").map((issue) => issue.id), [first.id]);
  assert.deepEqual(filterDiagnosticIssues(issues, "unresolved").map((issue) => issue.id), [second.id]);
  assert.deepEqual(filterDiagnosticIssues(issues, "critical").map((issue) => issue.id), [second.id]);
  assert.deepEqual(
    filterDiagnosticIssues(issues, "current", "#/assignments").map((issue) => issue.id),
    [first.id],
  );
});

test("複製問題資訊時先呈現產品文案，技術資訊依隱私選擇加入", () => {
  const systemIssue = reportIssue({
    type: "assignment-save-failed",
    location: "作業 → 色彩觀察紀錄 → 編輯",
    blockedAction: "儲存修改",
    reason: "截止日期早於目前日期",
    recommendation: "重新確認日期後再儲存",
    error: new TypeError("internal failure"),
  });
  const systemCopy = issueCopyText(systemIssue);
  assert.match(systemCopy, /^作業編輯頁無法儲存/);
  assert.match(systemCopy, /發生位置：作業 → 色彩觀察紀錄 → 編輯/);
  assert.match(systemCopy, /技術資訊/);

  const userIssue = reportIssue({
    type: "user-report",
    route: "#/courses",
    reason: "尚未確認",
    includeDiagnostics: false,
    source: "user",
  });
  assert.doesNotMatch(issueCopyText(userIssue), /技術資訊/);
});
