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
  checkSummaryNotifications,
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
import {
  agendaRouteState,
  agendaRuntimeSnapshot,
  updateAgendaRouteState,
} from "./agenda/runtime.js";
import { getState, prepareAssignmentListForRoute } from "./state.js";
import { qs } from "./utils/dom.js";
import { applyDisplayPreferences } from "./utils/theme.js";
import { initViewportSupport } from "./utils/viewport.js";
import { renderAssignmentDetail } from "./views/assignment-detail.js";
import { renderAssignmentEdit } from "./views/assignment-edit.js";
import { renderAccountSync } from "./views/account-sync.js";
import { renderAssignments } from "./views/assignments.js";
import { renderCalendar } from "./views/calendar.js";
import { renderCalendarItemEditor } from "./views/calendar-item-editor.js";
import { renderCompletedAssignments } from "./views/completed-assignments.js";
import { renderCourseDetail } from "./views/course-detail.js";
import { renderCourseSchedule } from "./views/course-schedule.js";
import { renderCourses } from "./views/courses.js";
import { renderDataManagement } from "./views/data-management.js";
import { renderDiagnosticDetail } from "./views/diagnostic-detail.js";
import { renderDiagnosticInfo } from "./views/diagnostic-info.js";
import { renderDiagnosticReport } from "./views/diagnostic-report.js";
import { renderDiagnostics } from "./views/diagnostics.js";
import { renderExamDetail } from "./views/exam-detail.js";
import { renderExamEditor } from "./views/exam-editor.js";
import { renderExams } from "./views/exams.js";
import { renderFocus } from "./views/focus.js";
import { renderHome } from "./views/home.js";
import { renderInbox } from "./views/inbox.js";
import { renderConflicts } from "./views/conflicts.js";
import { renderMore } from "./views/more.js";
import { renderNotFound } from "./views/not-found.js";
import { renderNotifications } from "./views/notifications.js";
import { renderQuickPaste, renderQuickPasteConfirm } from "./views/quick-paste.js";
import { renderProjectEditor } from "./views/project-editor.js";
import { renderSafeMode } from "./views/safe-mode.js";
import { renderSchoolCalendar } from "./views/school-calendar.js";
import { renderSchoolCalendarExport } from "./views/school-calendar-export.js";
import { renderHiddenSchoolEvents } from "./views/school-calendar-hidden.js";
import { renderSettingsHome } from "./views/settings-home.js";
import { renderSemesters } from "./views/semesters.js";
import { renderTimetable } from "./views/timetable.js";
import { renderTodayPlan } from "./views/today-plan.js";
import {
  renderAboutSettings,
  renderDisplaySettings,
  renderNotificationSettings,
  renderPersonalizationSettings,
  renderSchoolCalendarSettings,
  renderSystemSettings,
} from "./views/settings-sections.js";
import { renderTrash } from "./views/trash.js";
import { renderWeek } from "./views/week.js";
import { openAssignmentQuickAction } from "./modals/assignment-actions.js";

const app = qs("#app");
const routeStatus = qs("#route-status");
let renderedRouteName = currentRoute().name;
let announcedRouteHash = "";
let activeRouteCleanup = null;
let activeRenderController = null;

function routeLocation(route) {
  const labels = {
    home: "首頁",
    week: "本週",
    assignments: "作業",
    calendar: "行事曆",
    "calendar-item-new": "行事曆 → 新增安排",
    "calendar-item-edit": "行事曆 → 編輯安排",
    "completed-assignments": "已完成作業",
    "assignment-detail": "作業詳情",
    "assignment-edit": "作業 → 編輯",
    "project-editor": "作業 → 專案規劃",
    courses: "課程",
    exams: "考試",
    "exam-detail": "考試 → 詳情",
    "exam-new": "考試 → 新增",
    "exam-edit": "考試 → 編輯",
    inbox: "收件匣",
    focus: "專注計時",
    "today-plan": "首頁 → 今天計畫",
    timetable: "課表",
    semesters: "更多 → 學期管理",
    more: "更多",
    "course-detail": "課程詳情",
    "course-schedule": "課程 → 課表設定",
    settings: "設定",
    "quick-paste": "快速貼上作業",
    "quick-paste-confirm": "快速貼上作業 → 確認",
    diagnostics: "問題中心",
    "diagnostic-detail": "問題中心 → 問題詳情",
    "diagnostic-info": "設定 → 系統與診斷 → 診斷資訊",
    "diagnostics-report": "問題中心 → 回報其他問題",
    "safe-mode": "安全模式",
    "school-calendar": "校務行事曆",
    "school-calendar-hidden": "校務行事曆 → 管理事件狀態",
    "school-calendar-export": "校務行事曆 → Apple 行事曆匯出",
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

function releaseActiveRoute() {
  activeRenderController?.abort("route-changed");
  activeRenderController = null;
  if (!activeRouteCleanup) return;
  try {
    activeRouteCleanup();
  } catch (error) {
    reportIssue({
      type: "route-cleanup-failed",
      location: routeLocation(currentRoute()),
      blockedAction: "結束上一個頁面的暫時工作",
      reason: "上一個頁面的計時器或監聽沒有正常停止",
      recommendation: "目前資料不受影響；重新開啟 Flowday 可清除暫時狀態。",
      error,
      technicalSummary: error?.message,
    });
  } finally {
    activeRouteCleanup = null;
  }
}

function openAgendaItem(item) {
  if (item?.route) navigate(item.route);
}

function renderWeekRoute() {
  const snapshot = agendaRuntimeSnapshot();
  const viewState = agendaRouteState("week");
  renderWeek(app, {
    ...viewState,
    items: snapshot.items,
    weekStart: snapshot.weekStart,
    includeCompleted: true,
    onStateChange: (nextState) => updateAgendaRouteState("week", nextState),
    onOpenItem: openAgendaItem,
    onItemAction: (item, action) => {
      if (action === "edit") {
        navigate(`/assignments/${encodeURIComponent(item.sourceId)}/edit`);
        return;
      }
      openAssignmentQuickAction({
        assignmentId: item.sourceId,
        action,
        onChanged: () => renderWeekRoute(),
      });
    },
  });
}

function renderCalendarRoute() {
  const snapshot = agendaRuntimeSnapshot();
  const viewState = agendaRouteState("calendar");
  renderCalendar(app, {
    ...viewState,
    items: snapshot.items,
    courses: snapshot.courses,
    weekStart: snapshot.weekStart,
    includeCompleted: false,
    onStateChange: (nextState) => updateAgendaRouteState("calendar", nextState),
    onOpenItem: openAgendaItem,
    onCreate: (date) => navigate(`/calendar/new/${date}`),
  });
}

function renderTimetableRoute() {
  const snapshot = agendaRuntimeSnapshot();
  const viewState = agendaRouteState("timetable");
  renderTimetable(app, {
    ...viewState,
    entries: snapshot.timetableEntries,
    weekStart: snapshot.weekStart,
    onStateChange: (nextState) => updateAgendaRouteState("timetable", nextState),
    onOpenItem: openAgendaItem,
  });
}

function announceRoute(route) {
  if (route.hash === announcedRouteHash) return;
  announcedRouteHash = route.hash;
  const label = routeLocation(route);
  document.title = label === "首頁" ? "Flowday" : `${label}｜Flowday`;
  if (routeStatus) routeStatus.textContent = `${label}已載入`;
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
  releaseActiveRoute();
  const renderController = new AbortController();
  activeRenderController = renderController;
  const { signal } = renderController;
  prepareAssignmentListForRoute(renderedRouteName, route.name);
  renderedRouteName = route.name;
  setNavigationGuard(null);
  const renderers = {
    home: () => renderHome(app),
    week: () => renderWeekRoute(),
    "quick-paste": () => renderQuickPaste(app),
    "quick-paste-confirm": () => renderQuickPasteConfirm(app),
    assignments: () => renderAssignments(app),
    calendar: () => renderCalendarRoute(),
    "calendar-item-new": () => renderCalendarItemEditor(app, { fallbackDate: route.id }),
    "calendar-item-edit": () => renderCalendarItemEditor(app, { itemId: route.id }),
    "completed-assignments": () => renderCompletedAssignments(app),
    "assignment-detail": () => renderAssignmentDetail(app, route.id),
    "assignment-edit": () => renderAssignmentEdit(app, route.id),
    "project-editor": () => renderProjectEditor(app, route.id),
    courses: () => renderCourses(app),
    exams: () => renderExams(app),
    "exam-new": () => renderExamEditor(app),
    "exam-edit": () => renderExamEditor(app, route.id),
    "exam-detail": () => renderExamDetail(app, route.id),
    inbox: () => renderInbox(app),
    focus: () => renderFocus(app),
    "today-plan": () => renderTodayPlan(app),
    "course-detail": () => renderCourseDetail(app, route.id),
    "course-schedule": () => renderCourseSchedule(app, route.id),
    timetable: () => renderTimetableRoute(),
    semesters: () => renderSemesters(app),
    more: () => renderMore(app),
    diagnostics: () => renderDiagnostics(app),
    "diagnostic-detail": () => renderDiagnosticDetail(app, route.id),
    "diagnostic-info": () => renderDiagnosticInfo(app, { signal }),
    "diagnostics-report": () => renderDiagnosticReport(app),
    "safe-mode": () => renderSafeMode(app),
    "school-calendar": () => renderSchoolCalendar(app),
    "school-calendar-hidden": () => renderHiddenSchoolEvents(app),
    "school-calendar-export": () => renderSchoolCalendarExport(app),
    notifications: () => renderNotifications(app),
    settings: () => renderSettingsHome(app),
    "settings-account": () => renderAccountSync(app, { signal }),
    "settings-conflicts": () => renderConflicts(app, { signal }),
    "settings-personalization": () => renderPersonalizationSettings(app),
    "settings-display": () => renderDisplaySettings(app),
    "settings-notifications": () => renderNotificationSettings(app),
    "settings-school-calendar": () => renderSchoolCalendarSettings(app),
    "settings-data": () => renderDataManagement(app, { signal }),
    "settings-trash": () => renderTrash(app, { signal }),
    "settings-system": () => renderSystemSettings(app),
    "settings-about": () => renderAboutSettings(app),
    "not-found": () => renderNotFound(app),
  };

  try {
    const cleanup = await (renderers[route.name] ?? renderers["not-found"])();
    if (signal.aborted) return;
    activeRouteCleanup = typeof cleanup === "function" ? cleanup : null;
    if (route.name !== "safe-mode") resetCriticalFailures();
  } catch (error) {
    if (signal.aborted) return;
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
  if (signal.aborted) return;
  document.body.classList.toggle(
    "is-fullscreen-route",
    [
      "assignment-edit",
      "project-editor",
      "quick-paste",
      "quick-paste-confirm",
      "diagnostics-report",
      "safe-mode",
      "notifications",
      "exam-detail",
      "exam-new",
      "exam-edit",
      "inbox",
      "focus",
      "today-plan",
      "calendar-item-new",
      "calendar-item-edit",
      "course-schedule",
    ].includes(route.name) || route.name.startsWith("settings-") || route.name.startsWith("school-calendar-"),
  );
  hydrateIcons(app);
  updateNavigation(route.name);
  announceRoute(route);
  requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "auto" }));
}

function updateNavigation(routeName) {
  document.querySelectorAll(".nav-item").forEach((item) => {
    const isHomeRoute = routeName === "today-plan";
    const isAssignmentRoute = [
      "assignment-detail",
      "assignment-edit",
      "project-editor",
      "completed-assignments",
    ].includes(routeName);
    const isCalendarRoute = ["calendar-item-new", "calendar-item-edit"].includes(routeName);
    const isMoreRoute = [
      "courses",
      "course-detail",
      "course-schedule",
      "timetable",
      "semesters",
      "settings",
      "diagnostics",
      "diagnostic-detail",
      "diagnostic-info",
      "diagnostics-report",
      "school-calendar",
      "school-calendar-hidden",
      "school-calendar-export",
      "notifications",
      "exams",
      "exam-detail",
      "exam-new",
      "exam-edit",
      "inbox",
      "focus",
    ].includes(routeName) || routeName.startsWith("settings-");
    const active =
      item.dataset.route === routeName ||
      (item.dataset.route === "home" && isHomeRoute) ||
      (item.dataset.route === "assignments" && isAssignmentRoute) ||
      (item.dataset.route === "calendar" && isCalendarRoute) ||
      (item.dataset.route === "more" && isMoreRoute);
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
window.addEventListener("pageshow", () => applyDisplayPreferences(getState().preferences));

hydrateIcons(document);
applyDisplayPreferences(getState().preferences);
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
  if ([
    "home",
    "week",
    "calendar",
    "more",
    "school-calendar",
    "settings",
    "diagnostic-info",
  ].includes(currentRoute().name)) {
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
const refreshForegroundState = (reason = "foreground") => {
  const reference = new Date();
  syncRuntime?.sync?.sync?.(reason);
  checkAssignmentNotifications(reference)
    .then((groups) => {
      if (!groups.length) return;
      const first = groups[0];
      showToast(
        groups.length === 1 ? first.title : `有 ${groups.length} 組作業提醒需要確認`,
        {
          actionLabel: "查看",
          onAction: () => {
            const item = first.items?.[0];
            if (item?.entity_type === "things" && item.entity_id) {
              navigate(`/assignments/${item.entity_id}`);
            } else {
              navigate("/notifications");
            }
          },
        },
      );
    })
    .catch((error) => {
      reportIssue({
        type: "notification-check-failed",
        location: "Flowday 回到前景",
        blockedAction: "檢查作業提醒",
        reason: "作業提醒暫時無法更新",
        recommendation: "作業資料仍安全保留；稍後回到 App 時會再次檢查。",
        error,
      });
    });
  const agenda = agendaRuntimeSnapshot();
  checkSummaryNotifications(
    agenda.items,
    getState().preferences.summaryNotifications,
    { reference },
  ).then((result) => {
    if (!result.created.length) return;
    const first = result.created[0];
    showToast(
      result.created.length === 1
        ? `${first.title}：${first.body}`
        : `有 ${result.created.length} 則摘要已整理完成`,
      {
        actionLabel: "查看",
        onAction: () => navigate("/notifications"),
      },
    );
  }).catch((error) => {
    reportIssue({
      type: "summary-notification-check-failed",
      location: "Flowday 啟動或回到前景",
      blockedAction: "整理摘要提醒",
      reason: "早晨、晚間或每週摘要暫時無法更新",
      recommendation: "作業與行程資料仍安全保留；稍後回到 App 時會再次檢查。",
      error,
    });
  });
};
window.addEventListener("online", () => refreshForegroundState("online"));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshForegroundState("foreground");
});
const syncFallbackTimer = window.setInterval(
  () => document.visibilityState === "visible" && refreshForegroundState("interval"),
  5 * 60 * 1000,
);
window.addEventListener("pagehide", () => window.clearInterval(syncFallbackTimer), { once: true });
refreshForegroundState("startup");
