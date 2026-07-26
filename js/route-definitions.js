export const ROUTES = Object.freeze([
  { name: "safe-mode", pattern: /^#\/safe-mode$/ },
  { name: "quick-paste-confirm", pattern: /^#\/quick-paste\/confirm$/ },
  { name: "quick-paste", pattern: /^#\/quick-paste$/ },
  { name: "diagnostics-report", pattern: /^#\/diagnostics\/report$/ },
  { name: "diagnostic-info", pattern: /^#\/diagnostics\/info$/ },
  { name: "diagnostic-detail", pattern: /^#\/diagnostics\/([^/]+)$/ },
  { name: "diagnostics", pattern: /^#\/diagnostics$/ },
  { name: "school-calendar-hidden", pattern: /^#\/school-calendar\/hidden$/ },
  { name: "school-calendar-export", pattern: /^#\/school-calendar\/export$/ },
  { name: "school-calendar", pattern: /^#\/school-calendar$/ },
  { name: "notifications", pattern: /^#\/notifications$/ },
  { name: "assignment-edit", pattern: /^#\/assignments\/([^/]+)\/edit$/ },
  { name: "completed-assignments", pattern: /^#\/assignments\/completed$/ },
  { name: "assignment-detail", pattern: /^#\/assignments\/([^/]+)$/ },
  { name: "course-detail", pattern: /^#\/courses\/([^/]+)$/ },
  { name: "assignments", pattern: /^#\/assignments$/ },
  { name: "courses", pattern: /^#\/courses$/ },
  { name: "settings-account", pattern: /^#\/settings\/account$/ },
  { name: "settings-conflicts", pattern: /^#\/settings\/conflicts$/ },
  { name: "settings-personalization", pattern: /^#\/settings\/personalization$/ },
  { name: "settings-display", pattern: /^#\/settings\/display$/ },
  { name: "settings-notifications", pattern: /^#\/settings\/notifications$/ },
  { name: "settings-school-calendar", pattern: /^#\/settings\/school-calendar$/ },
  { name: "settings-data", pattern: /^#\/settings\/data$/ },
  { name: "settings-trash", pattern: /^#\/settings\/trash$/ },
  { name: "settings-system", pattern: /^#\/settings\/system$/ },
  { name: "settings-about", pattern: /^#\/settings\/about$/ },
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
