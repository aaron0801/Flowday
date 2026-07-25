export const ROUTES = Object.freeze([
  { name: "safe-mode", pattern: /^#\/safe-mode$/ },
  { name: "quick-paste-confirm", pattern: /^#\/quick-paste\/confirm$/ },
  { name: "quick-paste", pattern: /^#\/quick-paste$/ },
  { name: "diagnostics-report", pattern: /^#\/diagnostics\/report$/ },
  { name: "diagnostic-info", pattern: /^#\/diagnostics\/info$/ },
  { name: "diagnostic-detail", pattern: /^#\/diagnostics\/([^/]+)$/ },
  { name: "diagnostics", pattern: /^#\/diagnostics$/ },
  { name: "school-calendar", pattern: /^#\/school-calendar$/ },
  { name: "assignment-edit", pattern: /^#\/assignments\/([^/]+)\/edit$/ },
  { name: "completed-assignments", pattern: /^#\/assignments\/completed$/ },
  { name: "assignment-detail", pattern: /^#\/assignments\/([^/]+)$/ },
  { name: "course-detail", pattern: /^#\/courses\/([^/]+)$/ },
  { name: "assignments", pattern: /^#\/assignments$/ },
  { name: "courses", pattern: /^#\/courses$/ },
  { name: "settings", pattern: /^#\/settings$/ },
  { name: "home", pattern: /^#\/?$/ },
]);

export const REQUIRED_ROUTE_NAMES = Object.freeze([
  "home",
  "assignments",
  "completed-assignments",
  "courses",
  "settings",
  "diagnostics",
  "diagnostic-info",
  "school-calendar",
  "safe-mode",
  "quick-paste",
]);

export function matchRoute(hash = "#/") {
  for (const route of ROUTES) {
    const match = String(hash).match(route.pattern);
    if (match) return { name: route.name, id: match[1] ?? null, hash: String(hash) };
  }
  return { name: "not-found", id: null, hash: String(hash) };
}

export function isKnownHash(hash = "#/") {
  return matchRoute(hash).name !== "not-found";
}
