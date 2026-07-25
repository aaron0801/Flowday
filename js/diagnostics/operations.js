import {
  registerRetryAction,
  reportIssue,
  resolveIssue,
} from "./diagnostics.js";

export const OPERATION_MARKER_KEY = "flowday.operation.v1";
export const DEFAULT_OPERATION_TIMEOUT = 8000;

const activeOperations = new Map();
let routeGeneration = 0;
let sequence = 0;

function clone(value) {
  if (value === undefined) return undefined;
  return typeof structuredClone === "function"
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function markerStorage() {
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

function writeMarker(operation) {
  try {
    markerStorage()?.setItem(OPERATION_MARKER_KEY, JSON.stringify({
      key: operation.key,
      startedAt: operation.startedAt,
      route: operation.route,
    }));
  } catch {
    // 啟動恢復仍可由記憶體狀態判斷；此處不可遞迴建立診斷。
  }
}

function clearMarker(operation) {
  try {
    const serialized = markerStorage()?.getItem(OPERATION_MARKER_KEY);
    const current = serialized ? JSON.parse(serialized) : null;
    if (!current || current.key === operation.key) {
      markerStorage()?.removeItem(OPERATION_MARKER_KEY);
    }
  } catch {
    // sessionStorage 無法使用時直接略過，不影響正式資料。
  }
}

function notify(detail) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  window.dispatchEvent(new CustomEvent("flowday:operation-change", { detail }));
}

function operationIssue(options, error, overrides = {}) {
  return reportIssue({
    type: options.issueType || "runtime-error",
    title: options.title,
    location: options.location || "目前頁面",
    blockedAction: options.blockedAction || options.label || "完成操作",
    reason: overrides.reason || options.reason || "操作執行期間發生未預期中斷",
    recommendation: options.recommendation || "保留目前內容，稍後再試一次；也可到問題中心查看詳情。",
    severity: overrides.severity || options.severity || "錯誤",
    route: options.route,
    assignmentId: options.assignmentId,
    courseId: options.courseId,
    retryActionId: options.retry ? `retry:${options.key}` : null,
    error,
    technicalSummary: overrides.technicalSummary || error?.message,
  });
}

function beginOperation(key, options = {}) {
  if (activeOperations.has(key)) {
    notify({
      action: "duplicate",
      key,
      message: `${options.label || "操作"}正在進行，請稍候。`,
    });
    return null;
  }
  const operation = {
    id: `operation-${Date.now()}-${++sequence}`,
    key,
    label: options.label || "處理中",
    startedAt: new Date().toISOString(),
    route: options.route || (typeof window === "undefined" ? "#/" : window.location.hash || "#/"),
    generation: routeGeneration,
    routeSensitive: options.routeSensitive !== false,
    controller: new AbortController(),
  };
  activeOperations.set(key, operation);
  writeMarker(operation);
  notify({ action: "start", key, label: operation.label });
  return operation;
}

function finishOperation(operation, action = "finish") {
  if (!operation) return;
  if (activeOperations.get(operation.key)?.id === operation.id) {
    activeOperations.delete(operation.key);
  }
  clearMarker(operation);
  notify({ action, key: operation.key, label: operation.label });
}

export function markRouteChanged() {
  routeGeneration += 1;
  activeOperations.forEach((operation) => {
    if (operation.routeSensitive) operation.controller.abort("route-changed");
  });
}

export function isOperationCurrent(operation) {
  if (!operation || operation.controller.signal.aborted) return false;
  if (activeOperations.get(operation.key)?.id !== operation.id) return false;
  return !operation.routeSensitive || operation.generation === routeGeneration;
}

export function getActiveOperations() {
  return [...activeOperations.values()].map(({ controller: _controller, ...operation }) => ({
    ...operation,
  }));
}

export function readUnfinishedOperation() {
  try {
    const serialized = markerStorage()?.getItem(OPERATION_MARKER_KEY);
    if (!serialized) return null;
    const marker = JSON.parse(serialized);
    return marker && typeof marker.key === "string" ? marker : null;
  } catch {
    return null;
  }
}

export function guardEntity(entity, {
  entityType = "資料",
  location = "目前頁面",
  blockedAction = "顯示內容",
  fallback = "返回列表後重新選擇。",
  route,
} = {}) {
  if (entity) return true;
  const issueType = entityType === "作業" ? "missing-assignment" : entityType === "課程" ? "missing-course" : "state-conflict";
  reportIssue({
    type: issueType,
    title: `${entityType}已不存在`,
    location,
    blockedAction,
    reason: `找不到目前路徑指定的${entityType}`,
    recommendation: fallback,
    severity: "警告",
    route,
  });
  return false;
}

export function clearUnfinishedOperation() {
  try {
    markerStorage()?.removeItem(OPERATION_MARKER_KEY);
  } catch {
    // 無法清除時由下一次啟動再次提示，不清除任何正式資料。
  }
}

export function runStateTransaction({
  key,
  execute,
  snapshot,
  rollback,
  retry = null,
  failWhen = (value) => value === false,
  ...options
}) {
  if (!key || typeof execute !== "function") {
    throw new TypeError("Operation key and execute callback are required");
  }
  const operation = beginOperation(key, options);
  if (!operation) return { ok: false, duplicate: true, value: null };
  const before = typeof snapshot === "function" ? clone(snapshot()) : undefined;
  if (retry) registerRetryAction(`retry:${key}`, retry);
  try {
    const value = execute({
      signal: operation.controller.signal,
      isCurrent: () => isOperationCurrent(operation),
    });
    if (failWhen(value)) {
      throw new Error(options.failureSummary || `${options.label || key} returned an unsuccessful result`);
    }
    finishOperation(operation);
    return { ok: true, value };
  } catch (error) {
    try {
      if (typeof rollback === "function") rollback(clone(before));
    } catch (rollbackError) {
      operationIssue(options, rollbackError, {
        reason: "操作失敗後，原本狀態無法完整自動復原",
        severity: "嚴重",
      });
    }
    const issue = operationIssue({ ...options, key, retry }, error);
    finishOperation(operation, "error");
    return { ok: false, value: null, error, issue };
  }
}

export async function runOperation({
  key,
  execute,
  timeoutMs = DEFAULT_OPERATION_TIMEOUT,
  slowMs = Math.min(2500, Math.max(1, timeoutMs - 1)),
  snapshot,
  rollback,
  retry = null,
  ...options
}) {
  if (!key || typeof execute !== "function") {
    throw new TypeError("Operation key and execute callback are required");
  }
  const operation = beginOperation(key, options);
  if (!operation) return { ok: false, duplicate: true, value: null };
  const before = typeof snapshot === "function" ? clone(snapshot()) : undefined;
  if (retry) registerRetryAction(`retry:${key}`, retry);

  let timeoutId = null;
  let slowId = null;
  try {
    slowId = setTimeout(() => {
      if (!isOperationCurrent(operation)) return;
      notify({
        action: "slow",
        key,
        label: operation.label,
        message: `${operation.label}時間較久，仍在處理。`,
      });
    }, slowMs);
    const timeout = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        operation.controller.abort("timeout");
        const error = new Error(`${options.label || key} timed out`);
        error.name = "TimeoutError";
        reject(error);
      }, Math.max(1, timeoutMs));
    });
    const value = await Promise.race([
      Promise.resolve().then(() => execute({
        signal: operation.controller.signal,
        isCurrent: () => isOperationCurrent(operation),
      })),
      timeout,
    ]);
    if (!isOperationCurrent(operation)) {
      finishOperation(operation, "stale");
      return { ok: false, stale: true, value: null };
    }
    finishOperation(operation);
    return { ok: true, value };
  } catch (error) {
    const stale = operation.controller.signal.reason === "route-changed";
    if (stale) {
      finishOperation(operation, "stale");
      return { ok: false, stale: true, value: null };
    }
    try {
      if (typeof rollback === "function") await rollback(clone(before));
    } catch (rollbackError) {
      operationIssue(options, rollbackError, {
        reason: "操作失敗後，原本狀態無法完整自動復原",
        severity: "嚴重",
      });
    }
    const issue = operationIssue(
      { ...options, key, retry },
      error,
      error?.name === "TimeoutError"
        ? {
            reason: "操作等待時間過長，Flowday 已停止等待以避免畫面卡住",
            technicalSummary: `Timeout after ${timeoutMs}ms`,
          }
        : {},
    );
    finishOperation(operation, "error");
    return { ok: false, value: null, error, issue, timeout: error?.name === "TimeoutError" };
  } finally {
    clearTimeout(timeoutId);
    clearTimeout(slowId);
  }
}

export async function withPendingButton(button, pendingLabel, operation) {
  if (!button || typeof operation !== "function") return operation?.();
  const originalLabel = button.textContent;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = pendingLabel;
  try {
    return await operation();
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = originalLabel;
  }
}

export function resolveOperationIssue(issue) {
  if (issue?.id) resolveIssue(issue.id, true);
}

export function __resetOperationsForTests() {
  activeOperations.forEach((operation) => operation.controller.abort("test-reset"));
  activeOperations.clear();
  routeGeneration = 0;
  sequence = 0;
  clearUnfinishedOperation();
}
