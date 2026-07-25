import { showToast } from "./components/feedback.js";
import { hydrateIcons } from "./components/icons.js";
import { back, currentRoute, initRouter, navigate, setNavigationGuard } from "./router.js";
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
import { renderHome } from "./views/home.js";
import { renderNotFound } from "./views/not-found.js";
import { renderQuickPaste, renderQuickPasteConfirm } from "./views/quick-paste.js";
import { renderSettings } from "./views/settings.js";

const app = qs("#app");
let renderedRouteName = currentRoute().name;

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
    settings: () => renderSettings(app),
    "not-found": () => renderNotFound(app),
  };

  (renderers[route.name] ?? renderers["not-found"])();
  document.body.classList.toggle(
    "is-fullscreen-route",
    ["assignment-edit", "quick-paste", "quick-paste-confirm"].includes(route.name),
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
      (item.dataset.route === "courses" && routeName === "course-detail");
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

window.addEventListener("pageshow", () => applyTheme(getState().preferences.theme));

hydrateIcons(document);
applyTheme(getState().preferences.theme);
initViewportSupport();
initRouter(renderRoute);
renderRoute({ route: currentRoute(), scrollY: 0 });

if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" }).catch(() => {
      showToast("離線功能暫時無法啟用");
    });
  });
} else if (location.protocol === "http:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
  window.addEventListener("load", () => {
    showToast("加入主畫面完整測試需要 HTTPS。");
  });
}
