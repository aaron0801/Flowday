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
  { name: "exam-new", pattern: /^#\/exams\/new$/ },
  { name: "exam-edit", pattern: /^#\/exams\/([^/]+)\/edit$/ },
  { name: "exam-detail", pattern: /^#\/exams\/([^/]+)$/ },
  { name: "exams", pattern: /^#\/exams$/ },
  { name: "inbox", pattern: /^#\/inbox$/ },
  { name: "today-plan", pattern: /^#\/today-plan$/ },
  { name: "timetable-edit", pattern: /^#\/timetable\/edit$/ },
  { name: "timetable", pattern: /^#\/timetable$/ },
  { name: "semesters", pattern: /^#\/semesters$/ },
  { name: "calendar-item-new", pattern: /^#\/calendar\/new(?:\/(\d{4}-\d{2}-\d{2}))?$/ },
  { name: "calendar-item-edit", pattern: /^#\/calendar\/items\/([^/]+)\/edit$/ },
  { name: "calendar", pattern: /^#\/calendar$/ },
  { name: "week", pattern: /^#\/week$/ },
  { name: "more", pattern: /^#\/more$/ },
  { name: "project-editor", pattern: /^#\/assignments\/([^/]+)\/project$/ },
  { name: "assignment-edit", pattern: /^#\/assignments\/([^/]+)\/edit$/ },
  { name: "completed-assignments", pattern: /^#\/assignments\/completed$/ },
  { name: "assignment-detail", pattern: /^#\/assignments\/([^/]+)$/ },
  { name: "course-schedule", pattern: /^#\/courses\/([^/]+)\/schedule$/ },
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
  "quick-paste-confirm",
  "week",
  "assignments",
  "calendar",
  "calendar-item-new",
  "calendar-item-edit",
  "timetable",
  "timetable-edit",
  "semesters",
  "more",
  "exams",
  "exam-new",
  "exam-edit",
  "inbox",
  "today-plan",
  "completed-assignments",
  "project-editor",
  "courses",
  "course-schedule",
  "settings",
  "diagnostics",
  "diagnostics-report",
  "diagnostic-detail",
  "diagnostic-info",
  "school-calendar",
  "school-calendar-hidden",
  "school-calendar-export",
  "notifications",
  "safe-mode",
  "quick-paste",
  "exam-detail",
  "assignment-edit",
  "assignment-detail",
  "course-detail",
  "settings-account",
  "settings-conflicts",
  "settings-personalization",
  "settings-display",
  "settings-notifications",
  "settings-school-calendar",
  "settings-data",
  "settings-trash",
  "settings-system",
  "settings-about",
]);

export const PRIMARY_ROUTE_NAMES = Object.freeze([
  "home",
  "week",
  "assignments",
  "timetable",
  "more",
]);

export function isPrimaryRouteName(routeName) {
  return PRIMARY_ROUTE_NAMES.includes(routeName);
}

const LEGACY_ROUTE_REDIRECTS = Object.freeze({
  "#/focus": "#/more",
});

export function canonicalRouteHash(hash = "#/") {
  const value = String(hash || "#/");
  return LEGACY_ROUTE_REDIRECTS[value] ?? value;
}

export function matchRoute(hash = "#/") {
  const requestedHash = String(hash || "#/");
  const canonicalHash = canonicalRouteHash(requestedHash);
  for (const route of ROUTES) {
    const match = canonicalHash.match(route.pattern);
    if (match) return {
      name: route.name,
      id: match[1] ?? null,
      hash: canonicalHash,
    };
  }
  return { name: "not-found", id: null, hash: canonicalHash };
}

export function isKnownHash(hash = "#/") {
  return matchRoute(hash).name !== "not-found";
}
