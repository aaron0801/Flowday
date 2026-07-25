import { APP_METADATA } from "../metadata.js?v=17";
import { schoolCalendarNotificationCapability } from "../school-calendar/reminders.js";
import { schoolCalendarMetrics } from "../school-calendar/store.js";
import { diagnosticsSummary, getIssues, reportIssue } from "./diagnostics.js";
import { getLastHealthResult } from "./health-check.js";

export function sanitizeDiagnosticText(value, maximum = 240) {
  return String(value ?? "")
    .replace(/([?&](?:token|key|password|secret|auth|code)=)[^&#\s]+/gi, "$1[已移除]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [已移除]")
    .replace(/\b(?:gh[opsu]_|sk-|AIza)[A-Za-z0-9_-]{8,}\b/g, "[已移除]")
    .replace(/https?:\/\/([^\s?#]+)[^\s]*/gi, "https://$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximum);
}

function displayMode(win) {
  if (!win) return "unknown";
  if (win.matchMedia?.("(display-mode: standalone)")?.matches || win.navigator?.standalone) {
    return "standalone";
  }
  return "browser";
}

function countEntities(state = {}) {
  return {
    courses: state.courses?.length ?? 0,
    assignments: state.assignments?.length ?? 0,
    tasks: state.tasks?.length ?? 0,
    deliverables: state.deliverables?.length ?? 0,
  };
}

export function buildDiagnosticInfo({
  state = {},
  route = "#/",
  environment = {},
} = {}) {
  const win = environment.window ?? globalThis.window;
  const nav = environment.navigator ?? win?.navigator ?? globalThis.navigator;
  const health = getLastHealthResult(environment);
  const issues = diagnosticsSummary();
  const recentIssue = getIssues()[0] ?? null;
  const schoolCalendar = schoolCalendarMetrics();
  const schoolCalendarCapability = schoolCalendarNotificationCapability(environment);
  const layoutViewport = {
    width: Math.round(win?.innerWidth ?? 0),
    height: Math.round(win?.innerHeight ?? 0),
  };
  const visualViewport = {
    width: Math.round(win?.visualViewport?.width ?? layoutViewport.width),
    height: Math.round(win?.visualViewport?.height ?? layoutViewport.height),
  };
  return {
    appVersion: APP_METADATA.appVersion,
    buildId: APP_METADATA.buildId,
    gitCommit: APP_METADATA.gitCommit,
    parserVersion: APP_METADATA.parserVersion,
    cacheVersion: APP_METADATA.serviceWorkerCache,
    preferenceSchemaVersion: APP_METADATA.preferenceSchemaVersion,
    diagnosticsSchemaVersion: APP_METADATA.diagnosticsSchemaVersion,
    schoolCalendarSchemaVersion: APP_METADATA.schoolCalendarSchemaVersion,
    schoolCalendarDataVersion: APP_METADATA.schoolCalendarDataVersion,
    route: sanitizeDiagnosticText(String(route).split("?")[0], 120),
    deviceCategory: (win?.innerWidth ?? 0) <= 600 ? "phone" : (win?.innerWidth ?? 0) <= 1024 ? "tablet" : "desktop",
    browserMode: displayMode(win),
    viewport: layoutViewport,
    visualViewport,
    theme: sanitizeDiagnosticText(state.preferences?.theme || "auto", 20),
    language: sanitizeDiagnosticText(nav?.language || "unknown", 30),
    online: typeof nav?.onLine === "boolean" ? nav.onLine : null,
    serviceWorker: nav?.serviceWorker?.controller ? "controlled" : "not-controlled",
    entityCounts: countEntities(state),
    issueSummary: issues,
    recentIssueAt: recentIssue?.lastOccurredAt ?? null,
    activeFilters: {
      status: sanitizeDiagnosticText(state.ui?.assignmentList?.statusFilter || "全部", 30),
      advancedCount: [
        state.ui?.assignmentList?.advancedFilters?.courseId,
        state.ui?.assignmentList?.advancedFilters?.overdueOnly,
        state.ui?.assignmentList?.advancedFilters?.highPriorityOnly,
      ].filter(Boolean).length,
      hasSearch: Boolean(state.ui?.assignmentList?.searchQuery),
    },
    viewModes: {
      assignments: state.preferences?.assignmentViewMode || "detailed",
      courses: state.preferences?.courseViewMode || "detailed",
    },
    schoolCalendar: {
      ...schoolCalendar,
      icsExportSupported: schoolCalendar.icsExportSupported,
      webPushSupported: schoolCalendarCapability.pushSupported,
      backgroundDeliveryAvailable: false,
    },
    health: health
      ? {
          status: health.status,
          checkedAt: health.checkedAt,
          summary: health.summary,
        }
      : { status: "尚未檢查", checkedAt: null, summary: null },
  };
}

export function buildDiagnosticReport(options = {}) {
  const info = buildDiagnosticInfo(options);
  const recentIssues = getIssues().slice(0, 10).map((issue) => ({
    title: sanitizeDiagnosticText(issue.title, 100),
    location: sanitizeDiagnosticText(issue.location, 100),
    blockedAction: sanitizeDiagnosticText(issue.blockedAction, 100),
    reason: sanitizeDiagnosticText(issue.reason, 160),
    recommendation: sanitizeDiagnosticText(issue.recommendation, 160),
    severity: issue.severity,
    count: issue.count,
    lastOccurredAt: issue.lastOccurredAt,
    route: sanitizeDiagnosticText(String(issue.route || "").split("?")[0], 100),
  }));
  return {
    product: "Flowday",
    generatedAt: new Date().toISOString(),
    ...info,
    recentIssues,
  };
}

export function diagnosticReportText(report) {
  const value = report ?? {};
  return [
    "Flowday 診斷報告",
    `App Version：${value.appVersion}`,
    `Build：${value.buildId}`,
    `Git Commit：${value.gitCommit}`,
    `Device：${value.deviceCategory}`,
    `Browser Mode：${value.browserMode}`,
    `Viewport：${value.viewport?.width} × ${value.viewport?.height}`,
    `Visual Viewport：${value.visualViewport?.width} × ${value.visualViewport?.height}`,
    `Theme：${value.theme}`,
    `Language：${value.language}`,
    `Online：${value.online}`,
    `Service Worker：${value.serviceWorker}`,
    `Cache Version：${value.cacheVersion}`,
    `School Calendar Schema：${value.schoolCalendarSchemaVersion}`,
    `School Calendar Data：${value.schoolCalendarDataVersion}`,
    `Route：${value.route}`,
    `Entities：courses ${value.entityCounts?.courses}, assignments ${value.entityCounts?.assignments}, tasks ${value.entityCounts?.tasks}, deliverables ${value.entityCounts?.deliverables}`,
    `School Calendar：enabled ${value.schoolCalendar?.enabled}, school ${value.schoolCalendar?.schoolId || "none"}, academic year ${value.schoolCalendar?.academicYear || "none"}, events ${value.schoolCalendar?.eventCount || 0}, hidden ${value.schoolCalendar?.hiddenEventCount || 0}`,
    `School Calendar Source：${value.schoolCalendar?.sourceRevision || "not loaded"} (${value.schoolCalendar?.sourceUpdatedAt || "unknown"})`,
    `School Calendar Reminder Check：${value.schoolCalendar?.lastReminderCheck || "not checked"}`,
    `ICS Export：${value.schoolCalendar?.icsExportSupported}`,
    `Issues：total ${value.issueSummary?.total}, unresolved ${value.issueSummary?.unresolved}, critical ${value.issueSummary?.critical}`,
    `Health：${value.health?.status} (${value.health?.checkedAt || "not checked"})`,
    "",
    "Recent safe summaries",
    ...(value.recentIssues?.length
      ? value.recentIssues.map((issue) =>
          `- [${issue.severity}] ${issue.title}｜${issue.location}｜${issue.reason}`,
        )
      : ["- none"]),
  ].join("\n");
}

export async function copyDiagnosticReport(text, environment = {}) {
  const nav = environment.navigator ?? globalThis.navigator;
  try {
    if (!nav?.clipboard?.writeText) throw new Error("Clipboard API unavailable");
    await nav.clipboard.writeText(text);
    return { ok: true };
  } catch (error) {
    const issue = reportIssue({
      type: "export-failed",
      title: "診斷報告無法複製",
      location: "設定 → 系統與診斷 → 診斷資訊",
      blockedAction: "複製診斷報告",
      reason: "Safari 沒有允許目前頁面使用剪貼簿",
      recommendation: "使用畫面上的手動選取內容，或改用匯出診斷報告。",
      error,
    });
    return { ok: false, issue, manualText: text };
  }
}
