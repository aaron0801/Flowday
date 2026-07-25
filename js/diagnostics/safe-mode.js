import { reportIssue } from "./diagnostics.js";

export const SAFE_MODE_STORAGE_KEY = "flowday.safe-mode.v1";
export const SAFE_MODE_THRESHOLD = 3;

let consecutiveFailures = 0;

function storage() {
  if (typeof window === "undefined") return null;
  return window.sessionStorage;
}

function readState() {
  try {
    return JSON.parse(storage()?.getItem(SAFE_MODE_STORAGE_KEY) || "null") || {};
  } catch {
    return {};
  }
}

function writeState(value) {
  try {
    storage()?.setItem(SAFE_MODE_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // 安全模式計數不可造成第二次診斷錯誤。
  }
}

export function recordCriticalFailure(reason = "render-error") {
  const previous = readState();
  consecutiveFailures = Math.max(consecutiveFailures, Number(previous.failures) || 0) + 1;
  const failures = consecutiveFailures;
  const active = failures >= SAFE_MODE_THRESHOLD;
  writeState({
    active,
    failures,
    reason,
    updatedAt: new Date().toISOString(),
  });
  return active;
}

export function resetCriticalFailures() {
  consecutiveFailures = 0;
  const current = readState();
  if (current.active) return;
  writeState({ active: false, failures: 0, reason: "", updatedAt: new Date().toISOString() });
}

export function enterSafeMode(reason = "manual") {
  writeState({
    active: true,
    failures: Math.max(SAFE_MODE_THRESHOLD, Number(readState().failures) || 0),
    reason,
    updatedAt: new Date().toISOString(),
  });
  return true;
}

export function leaveSafeMode() {
  consecutiveFailures = 0;
  writeState({ active: false, failures: 0, reason: "", updatedAt: new Date().toISOString() });
}

export function safeModeState() {
  const current = readState();
  return {
    active: current.active === true,
    failures: Number(current.failures) || 0,
    reason: String(current.reason || ""),
    updatedAt: current.updatedAt || null,
  };
}

export function renderMinimalSafeModeFallback(root) {
  try {
    root.replaceChildren();
    const page = document.createElement("main");
    page.className = "safe-mode-minimal";
    const title = document.createElement("h1");
    title.textContent = "Flowday 已進入安全模式";
    const message = document.createElement("p");
    message.textContent = "資料不會被清除。你可以重新載入 App Shell，或返回首頁再試一次。";
    const reload = document.createElement("button");
    reload.type = "button";
    reload.textContent = "重新載入";
    reload.addEventListener("click", () => window.location.reload());
    page.append(title, message, reload);
    root.append(page);
  } catch (error) {
    reportIssue({
      type: "render-error",
      title: "安全模式頁面無法完整顯示",
      location: "安全模式",
      blockedAction: "顯示恢復選項",
      reason: "最小安全頁面也無法建立",
      recommendation: "關閉 Flowday 後重新從主畫面開啟。",
      severity: "嚴重",
      error,
    });
    if (root) root.textContent = "Flowday 無法顯示恢復畫面，請關閉後重新開啟。";
  }
}

export function __resetSafeModeForTests() {
  consecutiveFailures = 0;
  try {
    storage()?.removeItem(SAFE_MODE_STORAGE_KEY);
  } catch {
    // 測試清理不再回報。
  }
}
