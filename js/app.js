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
import { APP_METADATA } from "./metadata.js?v=17";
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
import { renderAssignments } from "./views/assignments.js";
import { renderCompletedAssignments } from "./views/completed-assignments.js";
import { renderCourseDetail } from "./views/course-detail.js";
import { renderCourses } from "./views/courses.js";
import { renderDiagnosticDetail } from "./views/diagnostic-detail.js";
import { renderDiagnosticInfo } from "./views/diagnostic-info.js";
import { renderDiagnosticReport } from "./views/diagnostic-report.js";
import { renderDiagnostics } from "./views/diagnostics.js";
import { renderHome } from "./views/home.js";
import { renderNotFound } from "./views/not-found.js";
import { renderQuickPaste, renderQuickPasteConfirm } from "./views/quick-paste.js";
import { renderSafeMode } from "./views/safe-mode.js";
import { renderSchoolCalendar } from "./views/school-calendar.js";
import { renderSettings } from "./views/settings.js";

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

function renderRoute({ route = currentRoute(), scrollY = 0 } = {}) {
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
    settings: () => renderSettings(app),
    "not-found": () => renderNotFound(app),
  };

  try {
    (renderers[route.name] ?? renderers["not-found"])();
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
    ["assignment-edit", "quick-paste", "quick-paste-confirm", "diagnostics-report", "safe-mode"].includes(route.name),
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
      ].includes(routeName));
    item.classList.toggle("is-active", active);
    if (active) item.setAttribute("aria-current", "page");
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
initRouter(renderRoute);
if (startup.safeMode || safeModeState().active) {
  navigate("/safe-mode", { replace: true, bypassGuard: true });
} else if (!startup.routeKnown) {
  navigate("/", { replace: true, bypassGuard: true });
} else {
  renderRoute({ route: currentRoute(), scrollY: 0 });
}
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

if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    const workerUrl = `./service-worker.js?v=${encodeURIComponent(APP_METADATA.serviceWorkerCache)}`;
    navigator.serviceWorker.register(workerUrl, { updateViaCache: "none" }).catch((error) => {
      reportIssue({
        type: "service-worker-failed",
        error,
        technicalSummary: error?.message,
      });
    });
  });
} else if (location.protocol === "http:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
  window.addEventListener("load", () => {
    showToast("加入主畫面完整測試需要 HTTPS。");
  });
}
