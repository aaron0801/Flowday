import { showToast } from "./components/feedback.js";
import { hydrateIcons } from "./components/icons.js";
import { currentRoute, navigateBack } from "./router.js";
import { getState } from "./state.js";
import { qs } from "./utils/dom.js";
import { applyTheme } from "./utils/theme.js";
import { renderAssignmentDetail } from "./views/assignment-detail.js";
import { renderAssignments } from "./views/assignments.js";
import { renderCourseDetail } from "./views/course-detail.js";
import { renderCourses } from "./views/courses.js";
import { renderHome } from "./views/home.js";
import { renderNotFound } from "./views/not-found.js";
import { renderSettings } from "./views/settings.js";

const app = qs("#app");

function renderRoute() {
  const route = currentRoute();
  const renderers = {
    home: () => renderHome(app),
    assignments: () => renderAssignments(app),
    "assignment-detail": () => renderAssignmentDetail(app, route.id),
    courses: () => renderCourses(app),
    "course-detail": () => renderCourseDetail(app, route.id),
    settings: () => renderSettings(app),
    "not-found": () => renderNotFound(app),
  };

  (renderers[route.name] ?? renderers["not-found"])();
  hydrateIcons(app);
  updateNavigation(route.name);
  window.scrollTo({ top: 0, behavior: "auto" });
  app.focus({ preventScroll: true });
}

function updateNavigation(routeName) {
  document.querySelectorAll(".nav-item").forEach((item) => {
    const active =
      item.dataset.route === routeName ||
      (item.dataset.route === "assignments" && routeName === "assignment-detail") ||
      (item.dataset.route === "courses" && routeName === "course-detail");
    item.classList.toggle("is-active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}

app.addEventListener("click", (event) => {
  const back = event.target.closest("[data-action='back']");
  if (!back) return;
  navigateBack(back.dataset.fallback || "/");
});

window.addEventListener("hashchange", renderRoute);
window.addEventListener("pageshow", () => applyTheme(getState().settings.theme));

hydrateIcons(document);
applyTheme(getState().settings.theme);
renderRoute();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {
      showToast("離線功能暫時無法啟用");
    });
  });
}
