const routes = [
  { name: "quick-paste-confirm", pattern: /^#\/quick-paste\/confirm$/ },
  { name: "quick-paste", pattern: /^#\/quick-paste$/ },
  { name: "assignment-edit", pattern: /^#\/assignments\/([^/]+)\/edit$/ },
  { name: "completed-assignments", pattern: /^#\/assignments\/completed$/ },
  { name: "assignment-detail", pattern: /^#\/assignments\/([^/]+)$/ },
  { name: "course-detail", pattern: /^#\/courses\/([^/]+)$/ },
  { name: "assignments", pattern: /^#\/assignments$/ },
  { name: "courses", pattern: /^#\/courses$/ },
  { name: "settings", pattern: /^#\/settings$/ },
  { name: "home", pattern: /^#\/?$/ },
];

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
  if (path.startsWith("#")) return path;
  return `#${path.startsWith("/") ? path : `/${path}`}`;
}

function routeFromHash(hash) {
  for (const route of routes) {
    const match = hash.match(route.pattern);
    if (match) return { name: route.name, id: match[1] ?? null, hash };
  }
  return { name: "not-found", id: null, hash };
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
  renderedHash = window.location.hash || "#/";
  routeListener?.({
    route: routeFromHash(renderedHash),
    scrollY: restoreScroll ? scrollPositions.get(renderedHash) ?? 0 : 0,
  });
}

function runNavigationGuard(proceed) {
  if (!navigationGuard) return false;
  navigationGuard(proceed);
  return true;
}

function finalizeOverlayClose(overlay) {
  const index = overlays.findIndex((item) => item.id === overlay.id);
  if (index >= 0) overlays.splice(index, 1);
  overlay.dismiss();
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
  const hash = window.location.hash || "#/";
  if (!history.state?.flowday && hash !== "#/") {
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
    if (window.location.hash === renderedHash) return;
    history.replaceState(routeState(window.location.hash || "#/"), "", window.location.href);
    notifyRoute({ restoreScroll: true });
  });
}

export function currentRoute() {
  return routeFromHash(window.location.hash || "#/");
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
    notifyRoute({ restoreScroll: !replace });
  };

  if (!bypassGuard && runNavigationGuard(() => navigate(path, { replace, bypassGuard: true }))) {
    return false;
  }
  perform();
  return true;
}

export function fallbackRoute(routeName = currentRoute().name) {
  if (routeName === "quick-paste-confirm") return "/quick-paste";
  if (routeName === "quick-paste") return "/";
  if (routeName === "assignment-edit") {
    const assignmentId = currentRoute().id;
    return assignmentId ? `/assignments/${assignmentId}` : "/assignments";
  }
  if (routeName === "assignment-detail") return "/assignments";
  if (routeName === "completed-assignments") return "/assignments";
  if (routeName === "course-detail") return "/courses";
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

export function openOverlay({ dismiss, onRequestClose = null }) {
  const id = `overlay-${++overlaySequence}`;
  overlays.push({ id, dismiss, onRequestClose });
  history.pushState(routeState(renderedHash, { flowdayOverlay: id }), "", window.location.href);
  return id;
}

export function hasOverlay() {
  return overlays.length > 0;
}

export function requestCloseOverlay() {
  const top = overlays.at(-1);
  if (!top) return false;
  if (top.onRequestClose) top.onRequestClose();
  else closeOverlay();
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
  history.back();
  return true;
}

export function closeAllOverlays(afterClose = null) {
  if (!overlays.length) {
    afterClose?.();
    return;
  }
  closeOverlay(() => closeAllOverlays(afterClose));
}
