import { showIssueToast, showToast } from "./components/feedback.js";
import { hydrateIcons } from "./components/icons.js";
import { configureDiagnostics, installGlobalDiagnostics, reportIssue } from "./diagnostics/diagnostics.js";
import {
  beginStartupRecovery,
  markCleanShutdown,
  markStartupFailure,
  markStartupReady,
} from "./diagnostics/startup-recovery.js";
import {
  recordCriticalFailure,
  renderMinimalSafeModeFallback,
  resetCriticalFailures,
  safeModeState,
} from "./diagnostics/safe-mode.js";
import {
  checkAssignmentNotifications,
  isWithinQuietHours,
  notificationRules,
} from "./notifications/service.js";
import { flowdayRuntime } from "./platform/runtime.js";
import {
  back,
  currentRoute,
  initRouter,
  isKnownRoute,
  navigate,
  setNavigationGuard,
} from "./router.js";
import { startSchoolCalendarReminderChecks } from "./school-calendar/reminders.js";
import {
  initializeSchoolCalendar,
  subscribeSchoolCalendar,
} from "./school-calendar/store.js";
import { getState, prepareAssignmentListForRoute } from "./state.js";
import { qs } from "./utils/dom.js";
import { applyTheme } from "./utils/theme.js";
import { initViewportSupport } from "./utils/viewport.js";
import { renderAssignmentDetail } from "./views/assignment-detail.js";
import { renderAssignmentEdit } from "./views/assignment-edit.js";
import { renderAccountSync } from "./views/account-sync.js";
import { renderAssignments } from "./views/assignments.js";
import { renderCompletedAssignments } from "./views/completed-assignments.js";
import { renderCourseDetail } from "./views/course-detail.js";
import { renderCourses } from "./views/courses.js";
import { renderDataManagement } from "./views/data-management.js";
import { renderDiagnosticDetail } from "./views/diagnostic-detail.js";
import { renderDiagnosticInfo } from "./views/diagnostic-info.js";
import { renderDiagnosticReport } from "./views/diagnostic-report.js";
import { renderDiagnostics } from "./views/diagnostics.js";
import { renderHome } from "./views/home.js";
import { renderConflicts } from "./views/conflicts.js";
import { renderNotFound } from "./views/not-found.js";
import { renderNotifications } from "./views/notifications.js";
import { renderQuickPaste, renderQuickPasteConfirm } from "./views/quick-paste.js";
import { renderSafeMode } from "./views/safe-mode.js";
import { renderSchoolCalendar } from "./views/school-calendar.js";
import { renderSchoolCalendarExport } from "./views/school-calendar-export.js";
import { renderHiddenSchoolEvents } from "./views/school-calendar-hidden.js";
import { renderSettingsHome } from "./views/settings-home.js";
import {
  renderAboutSettings,
  renderDisplaySettings,
  renderNotificationSettings,
  renderPersonalizationSettings,
  renderSchoolCalendarSettings,
  renderSystemSettings,
} from "./views/settings-sections.js";
import { renderTrash } from "./views/trash.js";

const app = qs("#app");
let renderedRouteName = currentRoute().name;

function routeLocation(route) {
  const labels = {
    home: "首頁",
    assignments: "作業",
    "completed-assignments": "已完成作業",
    "assignment-detail": "作業詳情",
    "assignment-edit": "作業 → 編輯",
    courses: "課程",
    "course-detail": "課程詳情",
    settings: "設定",
    "quick-paste": "快速貼上作業",
    "quick-paste-confirm": "快速貼上作業 → 確認",
    diagnostics: "問題中心",
    "diagnostic-detail": "問題中心 → 問題詳情",
    "diagnostic-info": "設定 → 系統與診斷 → 診斷資訊",
    "diagnostics-report": "問題中心 → 回報其他問題",
    "safe-mode": "安全模式",
    "school-calendar": "校務行事曆",
    notifications: "通知中心",
    "settings-account": "設定 → 帳號與同步",
    "settings-conflicts": "設定 → 同步衝突",
    "settings-personalization": "設定 → 個人化",
    "settings-display": "設定 → 顯示與作業",
    "settings-notifications": "設定 → 通知與提醒",
    "settings-school-calendar": "設定 → 校務行事曆",
    "settings-data": "設定 → 資料與備份",
    "settings-trash": "設定 → 垃圾桶",
    "settings-system": "設定 → 系統與診斷",
    "settings-about": "設定 → 關於 Flowday",
    "not-found": "未知頁面",
  };
  return labels[route.name] ?? "目前頁面";
}

function renderRouteFailure(route, error) {
  const issue = reportIssue({
    type: "render-error",
    location: routeLocation(route),
    blockedAction: "顯示頁面內容",
    error,
    technicalSummary: error?.message,
    assignmentId: route.name.startsWith("assignment-") ? route.id : null,
    courseId: route.name === "course-detail" ? route.id : null,
  });
  app.replaceChildren();
  const section = document.createElement("section");
  section.className = "page route-error-fallback";
  const heading = document.createElement("h1");
  heading.textContent = issue?.title || "頁面顯示發生問題";
  const message = document.createElement("p");
  message.textContent = issue?.recommendation || "返回首頁後重新進入。";
  const button = document.createElement("button");
  button.className = "button primary";
  button.type = "button";
  button.textContent = "返回首頁";
  button.addEventListener("click", () => navigate("/", { replace: true, bypassGuard: true }));
  section.append(heading, message, button);
  app.append(section);
}

async function renderRoute({ route = currentRoute(), scrollY = 0 } = {}) {
  prepareAssignmentListForRoute(renderedRouteName, route.name);
  renderedRouteName = route.name;
  setNavigationGuard(null);
  const renderers = {
    home: () => renderHome(app),
    "quick-paste": () => renderQuickPaste(app),
    "quick-paste-confirm": () => renderQuickPasteConfirm(app),
    assignments: () => renderAssignments(app),
    "completed-assignments": () => renderCompletedAssignments(app),
    "assignment-detail": () => renderAssignmentDetail(app, route.id),
    "assignment-edit": () => renderAssignmentEdit(app, route.id),
    courses: () => renderCourses(app),
    "course-detail": () => renderCourseDetail(app, route.id),
    diagnostics: () => renderDiagnostics(app),
    "diagnostic-detail": () => renderDiagnosticDetail(app, route.id),
    "diagnostic-info": () => renderDiagnosticInfo(app),
    "diagnostics-report": () => renderDiagnosticReport(app),
    "safe-mode": () => renderSafeMode(app),
    "school-calendar": () => renderSchoolCalendar(app),
    "school-calendar-hidden": () => renderHiddenSchoolEvents(app),
    "school-calendar-export": () => renderSchoolCalendarExport(app),
    notifications: () => renderNotifications(app),
    settings: () => renderSettingsHome(app),
    "settings-account": () => renderAccountSync(app),
    "settings-conflicts": () => renderConflicts(app),
    "settings-personalization": () => renderPersonalizationSettings(app),
    "settings-display": () => renderDisplaySettings(app),
    "settings-notifications": () => renderNotificationSettings(app),
    "settings-school-calendar": () => renderSchoolCalendarSettings(app),
    "settings-data": () => renderDataManagement(app),
    "settings-trash": () => renderTrash(app),
    "settings-system": () => renderSystemSettings(app),
    "settings-about": () => renderAboutSettings(app),
    "not-found": () => renderNotFound(app),
  };

  try {
    await (renderers[route.name] ?? renderers["not-found"])();
    if (route.name !== "safe-mode") resetCriticalFailures();
  } catch (error) {
    markStartupFailure(route.hash, error);
    if (route.name !== "safe-mode" && recordCriticalFailure(route.name)) {
      try {
        renderSafeMode(app);
      } catch {
        renderMinimalSafeModeFallback(app);
      }
    } else if (route.name === "safe-mode") {
      renderMinimalSafeModeFallback(app);
    } else {
      renderRouteFailure(route, error);
    }
  }
  document.body.classList.toggle(
    "is-fullscreen-route",
    [
      "assignment-edit",
      "quick-paste",
      "quick-paste-confirm",
      "diagnostics-report",
      "safe-mode",
      "notifications",
    ].includes(route.name) || route.name.startsWith("settings-") || route.name.startsWith("school-calendar-"),
  );
  hydrateIcons(app);
  updateNavigation(route.name);
  requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "auto" }));
}

function updateNavigation(routeName) {
  document.querySelectorAll(".nav-item").forEach((item) => {
    const active =
      item.dataset.route === routeName ||
      (item.dataset.route === "assignments" && ["assignment-detail", "assignment-edit", "completed-assignments"].includes(routeName)) ||
      (item.dataset.route === "courses" && routeName === "course-detail") ||
      (item.dataset.route === "settings" && [
        "diagnostics",
        "diagnostic-detail",
        "diagnostic-info",
        "diagnostics-report",
        "school-calendar",
        "notifications",
      ].includes(routeName));
    const settingsChild = item.dataset.route === "settings" && routeName.startsWith("settings-");
    item.classList.toggle("is-active", active || settingsChild);
    if (active || settingsChild) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}

document.addEventListener("click", (event) => {
  const backButton = event.target.closest("[data-action='back']");
  if (backButton) {
    event.preventDefault();
    back(backButton.dataset.fallback || "/");
    return;
  }

  const internalLink = event.target.closest('a[href^="#/"]');
  if (!internalLink || event.defaultPrevented) return;
  event.preventDefault();
  navigate(internalLink.getAttribute("href").slice(1));
});

installGlobalDiagnostics();
configureDiagnostics(getState().preferences);
window.addEventListener("flowday:diagnostics-change", (event) => {
  if (event.detail?.action !== "report" || !event.detail.issue) return;
  if (getState().preferences.showOperationErrors === false) return;
  showIssueToast(event.detail.issue);
});
window.addEventListener("flowday:operation-change", (event) => {
  if (event.detail?.action === "duplicate") {
    showToast(event.detail.message || "操作正在進行，請稍候。");
  } else if (event.detail?.action === "slow") {
    showToast(event.detail.message || "操作時間較久，仍在處理。");
  }
});
window.addEventListener("pageshow", () => applyTheme(getState().preferences.theme));

hydrateIcons(document);
applyTheme(getState().preferences.theme);
initViewportSupport();
const startup = beginStartupRecovery({
  route: window.location.hash || "#/",
  routeKnown: isKnownRoute(window.location.hash || "#/"),
});
let initialRender = Promise.resolve();
initRouter((payload) => {
  initialRender = renderRoute(payload);
  return initialRender;
});
if (startup.safeMode || safeModeState().active) {
  navigate("/safe-mode", { replace: true, bypassGuard: true });
} else if (!startup.routeKnown) {
  navigate("/", { replace: true, bypassGuard: true });
} else {
  initialRender = renderRoute({ route: currentRoute(), scrollY: 0 });
}
await initialRender;
markStartupReady(currentRoute().hash);
window.addEventListener("pagehide", () => markCleanShutdown(currentRoute().hash));

let schoolCalendarReminderCleanup = null;
subscribeSchoolCalendar((_calendar, action) => {
  if (!["initialize", "reload"].includes(action)) return;
  if (["home", "school-calendar", "settings", "diagnostic-info"].includes(currentRoute().name)) {
    renderRoute({ route: currentRoute(), scrollY: window.scrollY });
  }
});
initializeSchoolCalendar().then((ready) => {
  if (!ready) return;
  schoolCalendarReminderCleanup?.();
  schoolCalendarReminderCleanup = startSchoolCalendarReminderChecks({
    shouldDeliver: (reference) =>
      !isWithinQuietHours(reference, notificationRules("school").quietHours),
    onReminders: (reminders) => {
      const first = reminders[0]?.event;
      const message = reminders.length === 1
        ? `${first.title}：${reminders[0].offset ? `${reminders[0].offset} 天後` : "今天"}`
        : `有 ${reminders.length} 項校務提醒需要確認`;
      showToast(message, {
        actionLabel: "查看",
        onAction: () => navigate("/school-calendar"),
      });
      if (currentRoute().name === "home") {
        renderRoute({ route: currentRoute(), scrollY: window.scrollY });
      }
    },
  });
}).catch((error) => {
  reportIssue({
    type: "school-calendar-import",
    location: "Flowday 啟動 → 校務行事曆",
    blockedAction: "啟用校務提醒",
    reason: "校務行事曆的啟動流程沒有完成",
    recommendation: "作業功能仍可使用；可到設定重新載入校務資料。",
    error,
  });
});

const syncRuntime = flowdayRuntime();
const refreshForegroundState = () => {
  syncRuntime?.sync?.sync?.("foreground");
  checkAssignmentNotifications().catch((error) => {
    reportIssue({
      type: "notification-check-failed",
      location: "Flowday 回到前景",
      blockedAction: "檢查作業提醒",
      reason: "作業提醒暫時無法更新",
      recommendation: "作業資料仍安全保留；稍後回到 App 時會再次檢查。",
      error,
    });
  });
};
window.addEventListener("online", () => syncRuntime?.sync?.sync?.("online"));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshForegroundState();
});
const syncFallbackTimer = window.setInterval(
  () => document.visibilityState === "visible" && syncRuntime?.sync?.sync?.("interval"),
  5 * 60 * 1000,
);
window.addEventListener("pagehide", () => window.clearInterval(syncFallbackTimer), { once: true });
refreshForegroundState();
