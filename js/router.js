import { reportIssue } from "./diagnostics/diagnostics.js";
import { markRouteChanged, runStateTransaction } from "./diagnostics/operations.js";
import { canonicalRouteHash, isKnownHash, matchRoute } from "./route-definitions.js";

const scrollPositions = new Map();
const overlays = [];
let routeListener = null;
let navigationGuard = null;
let renderedHash = window.location.hash || "#/";
let overlaySequence = 0;
let forcedOverlayId = null;
let afterOverlayClose = null;
let restoringOverlay = null;
let restoringRoute = false;
let bypassNextRouteGuard = false;
let suppressNextHashChange = false;

function normalizeHash(path) {
  if (!path) return "#/";
  const hash = path.startsWith("#")
    ? path
    : `#${path.startsWith("/") ? path : `/${path}`}`;
  return canonicalRouteHash(hash);
}

function routeFromHash(hash) {
  return matchRoute(hash);
}

function routeState(hash, extra = {}) {
  return {
    ...(history.state ?? {}),
    flowday: true,
    route: hash,
    flowdayDepth: history.state?.flowdayDepth ?? 0,
    ...extra,
  };
}

function notifyRoute({ restoreScroll = true } = {}) {
  const requestedHash = window.location.hash || "#/";
  const canonicalHash = normalizeHash(requestedHash);
  if (requestedHash !== canonicalHash) {
    history.replaceState(routeState(canonicalHash), "", canonicalHash);
  }
  renderedHash = canonicalHash;
  markRouteChanged();
  routeListener?.({
    route: routeFromHash(renderedHash),
    scrollY: restoreScroll ? scrollPositions.get(renderedHash) ?? 0 : 0,
  });
}

function runNavigationGuard(proceed) {
  if (!navigationGuard) return false;
  try {
    navigationGuard(proceed);
  } catch (error) {
    navigationGuard = null;
    reportIssue({
      type: "route-error",
      title: "離開目前頁面時發生問題",
      location: "Flowday 導覽",
      blockedAction: "離開目前頁面",
      reason: "未儲存內容的離開確認沒有正常開啟",
      recommendation: "目前內容仍會保留；請再次使用頁面上的返回按鈕。",
      error,
      technicalSummary: error?.message,
    });
  }
  return true;
}

function finalizeOverlayClose(overlay) {
  const index = overlays.findIndex((item) => item.id === overlay.id);
  if (index >= 0) overlays.splice(index, 1);
  try {
    overlay.dismiss();
  } catch (error) {
    reportIssue({
      type: "overlay-close-failed",
      error,
      technicalSummary: error?.message,
    });
  }
  const callback = afterOverlayClose;
  afterOverlayClose = null;
  forcedOverlayId = null;
  callback?.();
}

function handleOverlayPop(event) {
  const top = overlays.at(-1);
  if (!top) return false;

  if (restoringOverlay && event.state?.flowdayOverlay === restoringOverlay.id) {
    const pending = restoringOverlay;
    restoringOverlay = null;
    window.queueMicrotask(() => pending.onRequestClose?.());
    return true;
  }

  if (event.state?.flowdayOverlay === top.id) return true;
  if (forcedOverlayId === top.id || !top.onRequestClose) {
    finalizeOverlayClose(top);
    return true;
  }

  restoringOverlay = top;
  history.forward();
  return true;
}

function handleRoutePop() {
  if (restoringRoute) {
    restoringRoute = false;
    window.queueMicrotask(() => {
      runNavigationGuard(() => {
        bypassNextRouteGuard = true;
        history.back();
      });
    });
    return;
  }

  if (navigationGuard && !bypassNextRouteGuard) {
    restoringRoute = true;
    // popstate 已經移到上一筆 history；先回復目前 route，再讓自訂 guard
    // 決定是否真正離開。這期間的 hashchange 不可先行 render 上一頁，
    // 否則 app 會清除 guard，造成 iOS 返回手勢偶發卡住或跳兩層。
    suppressNextHashChange = true;
    history.forward();
    return;
  }

  bypassNextRouteGuard = false;
  notifyRoute({ restoreScroll: true });
}

export function initRouter(listener) {
  routeListener = listener;
  const requestedHash = window.location.hash || "#/";
  const hash = normalizeHash(requestedHash);
  renderedHash = hash;
  if (requestedHash !== hash) {
    history.replaceState(routeState(hash, { flowdayDepth: 0 }), "", hash);
  } else if (!history.state?.flowday && hash !== "#/") {
    const fallback = normalizeHash(fallbackRoute(routeFromHash(hash).name));
    history.replaceState(routeState(fallback, { flowdayDepth: 0 }), "", fallback);
    history.pushState(
      routeState(hash, { flowdayDepth: 1, flowdayFrom: fallback }),
      "",
      hash,
    );
  } else if (!window.location.hash) {
    history.replaceState(routeState(hash), "", hash);
  } else {
    history.replaceState(routeState(hash), "", window.location.href);
  }

  window.addEventListener("scroll", () => {
    scrollPositions.set(renderedHash, window.scrollY);
  }, { passive: true });

  window.addEventListener("popstate", (event) => {
    if (handleOverlayPop(event)) return;
    handleRoutePop();
  });

  window.addEventListener("hashchange", () => {
    if (suppressNextHashChange) {
      suppressNextHashChange = false;
      return;
    }
    if (normalizeHash(window.location.hash || "#/") === renderedHash) {
      if ((window.location.hash || "#/") !== renderedHash) {
        history.replaceState(routeState(renderedHash), "", renderedHash);
      }
      return;
    }
    notifyRoute({ restoreScroll: true });
  });
}

export function currentRoute() {
  return routeFromHash(window.location.hash || "#/");
}

export function isKnownRoute(hash = window.location.hash || "#/") {
  return isKnownHash(hash);
}

export function navigate(path, { replace = false, bypassGuard = false } = {}) {
  const target = normalizeHash(path);
  if (target === (window.location.hash || "#/")) return false;

  const perform = () => {
    scrollPositions.set(renderedHash, window.scrollY);
    const method = replace ? "replaceState" : "pushState";
    history[method](
      routeState(target, {
        flowdayOverlay: null,
        flowdayFrom: replace ? history.state?.flowdayFrom ?? null : renderedHash,
        flowdayDepth: replace
          ? history.state?.flowdayDepth ?? 0
          : (history.state?.flowdayDepth ?? 0) + 1,
      }),
      "",
      target,
    );
    // 前往新頁應從頁首開始；只有瀏覽器返回／前進才復原該 route 的捲動位置。
    notifyRoute({ restoreScroll: false });
  };

  if (!bypassGuard && runNavigationGuard(() => navigate(path, { replace, bypassGuard: true }))) {
    return false;
  }
  const result = runStateTransaction({
    key: `route:navigate:${target}`,
    label: "切換頁面",
    issueType: "route-error",
    location: "Flowday 導覽",
    blockedAction: "切換頁面",
    reason: "瀏覽器無法更新目前的頁面路徑",
    recommendation: "返回首頁後再試一次。",
    route: currentRoute().hash,
    routeSensitive: false,
    execute: () => {
      perform();
      return true;
    },
  });
  return result.ok;
}

export function fallbackRoute(routeName = currentRoute().name) {
  if (routeName === "safe-mode") return "/";
  if (routeName === "quick-paste-confirm") return "/quick-paste";
  if (routeName === "quick-paste") return "/";
  if (["diagnostic-detail", "diagnostics-report", "diagnostic-info"].includes(routeName)) return "/diagnostics";
  if (routeName === "diagnostics") return "/settings";
  if (routeName === "notifications") return "/settings/notifications";
  if (routeName.startsWith("settings-")) return "/settings";
  if (routeName.startsWith("school-calendar-")) return "/school-calendar";
  if (["assignment-edit", "project-editor"].includes(routeName)) {
    const assignmentId = currentRoute().id;
    return assignmentId ? `/assignments/${assignmentId}` : "/assignments";
  }
  if (routeName === "assignment-detail") return "/assignments";
  if (routeName === "completed-assignments") return "/assignments";
  if (routeName === "course-schedule") {
    const courseId = currentRoute().id;
    return courseId ? `/courses/${courseId}` : "/courses";
  }
  if (routeName === "course-detail") return "/courses";
  if (routeName === "inbox") return "/more";
  if (["exam-new", "exam-edit", "exam-detail"].includes(routeName)) return "/exams";
  if (["calendar-item-new", "calendar-item-edit"].includes(routeName)) return "/calendar";
  if (routeName === "semesters") return "/more";
  return "/";
}

export function back(fallback = fallbackRoute()) {
  if (overlays.length) {
    requestCloseOverlay();
    return;
  }

  if (runNavigationGuard(() => back(fallback))) return;
  if (history.state?.flowday && (history.state?.flowdayDepth ?? 0) > 0) history.back();
  else navigate(fallback, { replace: true, bypassGuard: true });
}

export const navigateBack = back;

export function previousRoute() {
  return history.state?.flowdayFrom ?? null;
}

export function setNavigationGuard(guard = null) {
  navigationGuard = guard;
}

export function navigationSafetyState() {
  return {
    hasUnsavedGuard: Boolean(navigationGuard),
    overlayCount: overlays.length,
  };
}

export function openOverlay({ dismiss, onRequestClose = null }) {
  if (overlays.length >= 4) {
    reportIssue({
      type: "overlay-close-failed",
      title: "目前無法再開啟新的浮層",
      location: "目前頁面 → 浮層",
      blockedAction: "開啟選單或表單",
      reason: "已有過多浮層同時開啟",
      recommendation: "先關閉目前浮層，再重新開啟需要的功能。",
      severity: "警告",
    });
    return "";
  }
  const result = runStateTransaction({
    key: `overlay:open:${overlaySequence + 1}`,
    label: "開啟浮層",
    issueType: "route-error",
    location: "目前頁面 → 浮層",
    blockedAction: "開啟選單或表單",
    reason: "瀏覽器無法建立浮層的返回紀錄",
    recommendation: "目前頁面仍可使用；請重新點選一次。",
    routeSensitive: false,
    execute: () => {
      const id = `overlay-${++overlaySequence}`;
      overlays.push({ id, dismiss, onRequestClose });
      history.pushState(routeState(renderedHash, { flowdayOverlay: id }), "", window.location.href);
      return id;
    },
    failWhen: (value) => !value,
  });
  return result.ok ? result.value : "";
}

export function hasOverlay() {
  return overlays.length > 0;
}

export function overlayCount() {
  return overlays.length;
}

export function requestCloseOverlay() {
  const top = overlays.at(-1);
  if (!top) return false;
  try {
    if (top.onRequestClose) top.onRequestClose();
    else closeOverlay();
  } catch (error) {
    reportIssue({
      type: "overlay-close-failed",
      error,
      technicalSummary: error?.message,
    });
    closeOverlay();
  }
  return true;
}

export function closeOverlay(afterClose = null) {
  const top = overlays.at(-1);
  if (!top) {
    afterClose?.();
    return false;
  }
  forcedOverlayId = top.id;
  afterOverlayClose = afterClose;
  const result = runStateTransaction({
    key: `overlay:close:${top.id}`,
    label: "關閉浮層",
    issueType: "overlay-close-failed",
    location: "目前頁面 → 浮層",
    blockedAction: "關閉選單或表單",
    reason: "瀏覽器返回紀錄沒有正常回應",
    recommendation: "目前內容仍會保留；請再次點選關閉或使用返回。",
    routeSensitive: false,
    execute: () => {
      history.back();
      return true;
    },
  });
  if (!result.ok) {
    forcedOverlayId = null;
    afterOverlayClose = null;
    return false;
  }
  return true;
}

export function closeAllOverlays(afterClose = null) {
  if (!overlays.length) {
    afterClose?.();
    return true;
  }
  return closeOverlay(() => closeAllOverlays(afterClose));
}
