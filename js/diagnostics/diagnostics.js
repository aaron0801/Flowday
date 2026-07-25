import { friendlyIssueCopy } from "./issue-copy.js";
import { APP_METADATA } from "../metadata.js?v=17";

export const DIAGNOSTICS_STORAGE_KEY = "flowday.diagnostics.v1";
export const MAX_ISSUES = 100;
export const APP_VERSION = APP_METADATA.appVersion;

const runtimeRetryActions = new Map();
const subscribers = new Set();
let memoryIssues = [];
let storageLoaded = false;
let storageWritable = true;
let reporting = false;
let globalCaptureInstalled = false;
let diagnosticsStorageFailureRecorded = false;
let retentionDays = 30;

function clone(value) {
  return typeof structuredClone === "function"
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function nowIso() {
  return new Date().toISOString();
}

function currentRoute() {
  if (typeof window === "undefined") return "#/";
  return window.location?.hash || "#/";
}

function currentDisplayMode() {
  if (typeof window === "undefined") return "unknown";
  if (window.matchMedia?.("(display-mode: standalone)")?.matches) return "standalone";
  if (window.navigator?.standalone === true) return "standalone";
  return "browser";
}

function currentViewport() {
  if (typeof window === "undefined") return { width: null, height: null };
  return {
    width: Math.round(window.visualViewport?.width ?? window.innerWidth ?? 0),
    height: Math.round(window.visualViewport?.height ?? window.innerHeight ?? 0),
  };
}

function currentNetworkState() {
  if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") return "unknown";
  return navigator.onLine ? "online" : "offline";
}

function safeString(value, maximum = 240) {
  return String(value ?? "")
    .replace(/([?&](?:token|key|password|secret|auth|code)=)[^&#\s]+/gi, "$1[已移除]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [已移除]")
    .replace(/\b(?:gh[opsu]_|sk-|AIza)[A-Za-z0-9_-]{8,}\b/g, "[已移除]")
    .replace(/https?:\/\/([^\s?#]+)[^\s]*/gi, "https://$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximum);
}

function safeTechnicalDetails(error, providedSummary = "") {
  const value = error && typeof error === "object" ? error : null;
  return {
    name: safeString(value?.name || (error ? "Error" : ""), 80),
    summary: safeString(providedSummary || value?.message || error || "", 320),
  };
}

function normalizedFingerprintPart(value) {
  return safeString(value, 300)
    .toLocaleLowerCase("zh-Hant")
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ":id")
    .replace(/\b\d{10,}\b/g, ":number")
    .replace(/\s+/g, " ")
    .trim();
}

function hashText(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function issueFingerprint(input = {}) {
  const relatedEntity = input.assignmentId || input.courseId || "";
  const technical = safeTechnicalDetails(input.error, input.technicalSummary);
  const basis = [
    input.type || "runtime-error",
    input.route || currentRoute(),
    input.blockedAction || input.operation || "",
    input.reason || technical.summary,
    relatedEntity,
  ].map(normalizedFingerprintPart).join("|");
  return `issue-${hashText(basis)}`;
}

function issueId() {
  const token = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `diagnostic-${token}`;
}

function sanitizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps
    .map((step) => safeString(step, 180))
    .filter(Boolean)
    .slice(0, 8);
}

function issueRecord(input = {}) {
  const copy = friendlyIssueCopy(input);
  const occurredAt = input.occurredAt || nowIso();
  return {
    id: input.id || issueId(),
    fingerprint: input.fingerprint || issueFingerprint({ ...input, ...copy }),
    type: String(input.type || "runtime-error"),
    severity: copy.severity,
    title: copy.title,
    location: copy.location,
    blockedAction: copy.blockedAction,
    description: copy.description,
    reason: copy.reason,
    recommendation: copy.recommendation,
    resolved: Boolean(input.resolved),
    occurredAt,
    lastOccurredAt: input.lastOccurredAt || occurredAt,
    resolvedAt: input.resolvedAt || null,
    count: Math.max(1, Number(input.count) || 1),
    appVersion: String(input.appVersion || APP_VERSION),
    buildId: String(input.buildId || APP_METADATA.buildId),
    gitCommit: String(input.gitCommit || APP_METADATA.gitCommit),
    route: String(input.route || currentRoute()),
    displayMode: input.displayMode || currentDisplayMode(),
    viewport: input.viewport || currentViewport(),
    networkState: input.networkState || currentNetworkState(),
    technical: safeTechnicalDetails(input.error, input.technicalSummary),
    assignmentId: input.assignmentId ? String(input.assignmentId) : null,
    courseId: input.courseId ? String(input.courseId) : null,
    reproductionSteps: sanitizeSteps(input.reproductionSteps),
    retryActionId: input.retryActionId ? String(input.retryActionId) : null,
    userNotes: safeString(input.userNotes, 1000),
    includeDiagnostics: input.includeDiagnostics === true,
    source: input.source === "user" ? "user" : "system",
  };
}

function sortIssues(issues) {
  return [...issues].sort((a, b) =>
    String(b.lastOccurredAt).localeCompare(String(a.lastOccurredAt)),
  );
}

function trimIssues(issues) {
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const retained = issues.filter((issue) =>
    !issue.resolved || !issue.lastOccurredAt || Date.parse(issue.lastOccurredAt) >= cutoff,
  );
  if (retained.length <= MAX_ISSUES) return retained;
  const severityRank = { 嚴重: 4, 錯誤: 3, 警告: 2, 提示: 1 };
  return [...retained]
    .sort((a, b) => {
      const unresolvedDifference = Number(a.resolved) - Number(b.resolved);
      if (unresolvedDifference) return unresolvedDifference;
      const severityDifference = (severityRank[b.severity] ?? 0) - (severityRank[a.severity] ?? 0);
      if (severityDifference) return severityDifference;
      return String(b.lastOccurredAt).localeCompare(String(a.lastOccurredAt));
    })
    .slice(0, MAX_ISSUES);
}

function notify(action, issue = null) {
  const detail = { action, issue: issue ? clone(issue) : null };
  subscribers.forEach((subscriber) => {
    try {
      subscriber(detail);
    } catch {
      // 診斷訂閱者失敗不可再次進入問題回報流程。
    }
  });
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("flowday:diagnostics-change", { detail }));
  }
}

function storage() {
  if (typeof window === "undefined") return null;
  return window.localStorage;
}

function loadStoredIssues() {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    const serialized = storage()?.getItem(DIAGNOSTICS_STORAGE_KEY);
    if (!serialized) return;
    const parsed = JSON.parse(serialized);
    if (!Array.isArray(parsed?.issues)) throw new TypeError("Invalid diagnostics payload");
    memoryIssues = trimIssues(parsed.issues.map((issue) => issueRecord(issue)));
  } catch (error) {
    storageWritable = false;
    recordDiagnosticsStorageFailure(error);
  }
}

function persistIssues() {
  if (!storageWritable || !storage()) return false;
  try {
    storage().setItem(DIAGNOSTICS_STORAGE_KEY, JSON.stringify({
      version: 1,
      savedAt: nowIso(),
      issues: memoryIssues,
    }));
    return true;
  } catch (error) {
    storageWritable = false;
    recordDiagnosticsStorageFailure(error);
    return false;
  }
}

function recordDiagnosticsStorageFailure(error) {
  if (diagnosticsStorageFailureRecorded) return;
  diagnosticsStorageFailureRecorded = true;
  const issue = issueRecord({
    type: "diagnostics-storage-failed",
    error,
    technicalSummary: "Diagnostics storage unavailable",
  });
  memoryIssues = trimIssues([issue, ...memoryIssues]);
  notify("report", issue);
}

export function configureDiagnostics({ diagnosticRetentionDays } = {}) {
  const requested = Number(diagnosticRetentionDays);
  retentionDays = [7, 30, 90].includes(requested) ? requested : 30;
  if (!storageLoaded) return;
  memoryIssues = trimIssues(memoryIssues);
  persistIssues();
}

export function reportIssue(input = {}) {
  if (reporting) return null;
  reporting = true;
  try {
    loadStoredIssues();
    const incoming = issueRecord(input);
    const existing = memoryIssues.find((issue) => issue.fingerprint === incoming.fingerprint);
    let issue;
    if (existing) {
      existing.count += 1;
      existing.lastOccurredAt = incoming.lastOccurredAt;
      existing.resolved = false;
      existing.resolvedAt = null;
      existing.severity = incoming.severity;
      existing.title = incoming.title;
      existing.location = incoming.location;
      existing.blockedAction = incoming.blockedAction;
      existing.description = incoming.description;
      existing.reason = incoming.reason;
      existing.recommendation = incoming.recommendation;
      existing.route = incoming.route;
      existing.appVersion = incoming.appVersion;
      existing.buildId = incoming.buildId;
      existing.gitCommit = incoming.gitCommit;
      existing.displayMode = incoming.displayMode;
      existing.viewport = incoming.viewport;
      existing.networkState = incoming.networkState;
      existing.technical = incoming.technical;
      existing.reproductionSteps = incoming.reproductionSteps.length
        ? incoming.reproductionSteps
        : existing.reproductionSteps;
      existing.retryActionId = incoming.retryActionId || existing.retryActionId;
      issue = existing;
    } else {
      memoryIssues.unshift(incoming);
      issue = incoming;
    }
    memoryIssues = trimIssues(memoryIssues);
    persistIssues();
    notify("report", issue);
    return clone(issue);
  } finally {
    reporting = false;
  }
}

export function getIssues(filters = {}) {
  loadStoredIssues();
  const route = filters.route || "";
  return sortIssues(memoryIssues).filter((issue) => {
    if (filters.resolved === true && !issue.resolved) return false;
    if (filters.resolved === false && issue.resolved) return false;
    if (filters.severity && issue.severity !== filters.severity) return false;
    if (route && issue.route !== route) return false;
    return true;
  }).map(clone);
}

export function getIssue(issueIdValue) {
  loadStoredIssues();
  const issue = memoryIssues.find((item) => item.id === issueIdValue);
  return issue ? clone(issue) : null;
}

export function filterDiagnosticIssues(issues, filter = "all", route = "") {
  const list = Array.isArray(issues) ? issues : [];
  if (filter === "unresolved") return list.filter((issue) => !issue.resolved);
  if (filter === "resolved") return list.filter((issue) => issue.resolved);
  if (filter === "critical") return list.filter((issue) => issue.severity === "嚴重");
  if (filter === "current") return list.filter((issue) => issue.route === route);
  return [...list];
}

export function resolveIssue(issueIdValue, resolved = true) {
  loadStoredIssues();
  const issue = memoryIssues.find((item) => item.id === issueIdValue);
  if (!issue) return false;
  issue.resolved = Boolean(resolved);
  issue.resolvedAt = issue.resolved ? nowIso() : null;
  persistIssues();
  notify("resolve", issue);
  return true;
}

export function clearResolvedIssues() {
  loadStoredIssues();
  const previousLength = memoryIssues.length;
  memoryIssues = memoryIssues.filter((issue) => !issue.resolved);
  const removed = previousLength - memoryIssues.length;
  if (removed) {
    persistIssues();
    notify("clear-resolved");
  }
  return removed;
}

export function subscribeDiagnostics(subscriber) {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}

export function registerRetryAction(actionId, callback) {
  if (!actionId || typeof callback !== "function") return () => {};
  runtimeRetryActions.set(String(actionId), callback);
  return () => runtimeRetryActions.delete(String(actionId));
}

export function canRetryIssue(issueIdValue) {
  const issue = getIssue(issueIdValue);
  return Boolean(issue?.retryActionId && runtimeRetryActions.has(issue.retryActionId));
}

export async function retryIssue(issueIdValue) {
  const issue = getIssue(issueIdValue);
  const retry = issue?.retryActionId ? runtimeRetryActions.get(issue.retryActionId) : null;
  if (!retry) return { ok: false, reason: "目前沒有可用的重新嘗試操作" };
  try {
    const result = await retry();
    if (result !== false) resolveIssue(issueIdValue, true);
    return { ok: result !== false, result };
  } catch (error) {
    reportIssue({
      ...issue,
      id: undefined,
      fingerprint: issue.fingerprint,
      error,
      technicalSummary: error?.message,
    });
    return { ok: false, reason: issue.recommendation };
  }
}

export function diagnosticsSummary() {
  const issues = getIssues();
  const unresolved = issues.filter((issue) => !issue.resolved);
  return {
    total: issues.length,
    unresolved: unresolved.length,
    critical: unresolved.filter((issue) => issue.severity === "嚴重").length,
    lastCheckedAt: issues[0]?.lastOccurredAt ?? null,
    status: unresolved.some((issue) => issue.severity === "嚴重" || issue.severity === "錯誤")
      ? "發現問題"
      : unresolved.length
        ? "需要注意"
        : "正常",
  };
}

export function issueCopyText(issueOrId, { includeTechnical } = {}) {
  const issue = typeof issueOrId === "string" ? getIssue(issueOrId) : issueOrId;
  if (!issue) return "";
  const shouldIncludeTechnical = includeTechnical
    ?? (issue.source === "user" ? issue.includeDiagnostics : true);
  const lines = [
    issue.title,
    `發生位置：${issue.location}`,
    `無法操作：${issue.blockedAction}`,
    `發生了什麼：${issue.description}`,
    `原因：${issue.reason}`,
    `建議：${issue.recommendation}`,
    `狀態：${issue.resolved ? "已恢復" : "尚未解決"}`,
    `嚴重度：${issue.severity}`,
    `發生時間：${issue.lastOccurredAt}`,
    `發生次數：${issue.count}`,
  ];
  if (issue.userNotes) lines.push(`備註：${issue.userNotes}`);
  if (shouldIncludeTechnical) {
    lines.push(
      "",
      "技術資訊",
      `App 版本：${issue.appVersion}`,
      `Build：${issue.buildId}`,
      `Git Commit：${issue.gitCommit}`,
      `Route：${issue.route}`,
      `模式：${issue.displayMode}`,
      `Viewport：${issue.viewport.width ?? "未知"} × ${issue.viewport.height ?? "未知"}`,
      `網路：${issue.networkState}`,
      `錯誤類型：${issue.technical.name || "未提供"}`,
      `安全摘要：${issue.technical.summary || "未提供"}`,
    );
  }
  return lines.join("\n");
}

export function exportDiagnostics({ includeTechnical = true } = {}) {
  const issues = getIssues().map((issue) => ({
    ...issue,
    assignmentId: issue.assignmentId ? "[已隱藏]" : null,
    courseId: issue.courseId ? "[已隱藏]" : null,
    technical: includeTechnical
      ? {
          name: issue.technical.name,
          summary: safeString(issue.technical.summary),
        }
      : undefined,
  }));
  return {
    product: "Flowday",
    appVersion: APP_VERSION,
    buildId: APP_METADATA.buildId,
    gitCommit: APP_METADATA.gitCommit,
    cacheVersion: APP_METADATA.serviceWorkerCache,
    exportedAt: nowIso(),
    displayMode: currentDisplayMode(),
    viewport: currentViewport(),
    networkState: currentNetworkState(),
    issues,
  };
}

export function installGlobalDiagnostics() {
  if (globalCaptureInstalled || typeof window === "undefined") return;
  globalCaptureInstalled = true;
  window.addEventListener("error", (event) => {
    reportIssue({
      type: "runtime-error",
      error: event.error,
      technicalSummary: event.message,
      route: currentRoute(),
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportIssue({
      type: "promise-rejection",
      error: event.reason,
      technicalSummary: event.reason?.message || event.reason,
      route: currentRoute(),
    });
  });
}

export function __resetDiagnosticsForTests() {
  memoryIssues = [];
  storageLoaded = false;
  storageWritable = true;
  reporting = false;
  globalCaptureInstalled = false;
  diagnosticsStorageFailureRecorded = false;
  retentionDays = 30;
  runtimeRetryActions.clear();
}
