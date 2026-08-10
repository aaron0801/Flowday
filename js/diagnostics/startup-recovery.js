import { getIssues, reportIssue, resolveIssue } from "./diagnostics.js";
import {
  clearUnfinishedOperation,
  readUnfinishedOperation,
} from "./operations.js";
import { enterSafeMode } from "./safe-mode.js";

export const STARTUP_STORAGE_KEY = "flowday.startup.v1";

function storage() {
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

function readStartup() {
  try {
    return JSON.parse(storage()?.getItem(STARTUP_STORAGE_KEY) || "null");
  } catch {
    return null;
  }
}

function writeStartup(value) {
  try {
    storage()?.setItem(STARTUP_STORAGE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function beginStartupRecovery({ route = "#/", routeKnown = true } = {}) {
  const previous = readStartup();
  const unfinishedOperation = readUnfinishedOperation();
  const issues = [];
  let safeMode = false;

  if (previous?.status === "starting" || previous?.status === "failed") {
    const issue = reportIssue({
      type: "render-error",
      fingerprint: "startup:previous-interruption",
      title: "Flowday 上次啟動未完整完成",
      location: "App 啟動",
      blockedAction: "載入上次使用頁面",
      reason: "上次可能在啟動或顯示頁面時中斷",
      recommendation: "Flowday 會先載入安全頁面；資料不會被清除。",
      severity: previous?.status === "failed" ? "嚴重" : "警告",
    });
    if (issue) issues.push(issue);
    safeMode = previous?.status === "failed";
  }

  if (unfinishedOperation) {
    const issue = reportIssue({
      type: "state-conflict",
      fingerprint: `startup:unfinished:${unfinishedOperation.key}`,
      title: "上次操作沒有完成確認",
      location: "App 啟動",
      blockedAction: "確認上次操作結果",
      reason: `${unfinishedOperation.key} 在離開前仍標記為進行中`,
      recommendation: "Flowday 已停止該操作；請檢查資料後再重新執行。",
      severity: "警告",
    });
    if (issue) issues.push(issue);
    clearUnfinishedOperation();
  }

  if (!routeKnown) {
    const issue = reportIssue({
      type: "route-error",
      fingerprint: "startup:invalid-route",
      title: "上次停留的頁面已不存在",
      location: "App 啟動",
      blockedAction: "回到上次頁面",
      reason: `無法識別路徑 ${String(route).split("?")[0].slice(0, 80)}`,
      recommendation: "Flowday 會安全返回首頁，不會修改作業資料。",
      severity: "警告",
    });
    if (issue) issues.push(issue);
  }

  writeStartup({ status: "starting", route, startedAt: new Date().toISOString() });
  if (safeMode) enterSafeMode("startup-failed");
  return { safeMode, issues, unfinishedOperation, routeKnown };
}

export function resolveObsoleteAuthCallbackIssues() {
  const obsolete = getIssues({ resolved: false }).filter((issue) => (
    issue.fingerprint === "startup:invalid-route"
    && [issue.route, issue.reason, issue.technical?.summary]
      .some((value) => String(value ?? "").includes("#/auth/callback"))
  ));
  obsolete.forEach((issue) => resolveIssue(issue.id, true));
  return obsolete.length;
}

export function markStartupReady(route = "#/") {
  writeStartup({ status: "ready", route, readyAt: new Date().toISOString() });
}

export function markStartupFailure(route = "#/", error = null) {
  writeStartup({
    status: "failed",
    route,
    failedAt: new Date().toISOString(),
    summary: String(error?.message || error || "").slice(0, 120),
  });
}

export function markCleanShutdown(route = "#/") {
  writeStartup({ status: "closed", route, closedAt: new Date().toISOString() });
}

export function __resetStartupRecoveryForTests() {
  try {
    storage()?.removeItem(STARTUP_STORAGE_KEY);
  } catch {
    // 測試清理不再回報。
  }
}
