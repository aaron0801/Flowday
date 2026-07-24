const routes = [
  { name: "assignment-detail", pattern: /^#\/assignments\/([^/]+)$/ },
  { name: "course-detail", pattern: /^#\/courses\/([^/]+)$/ },
  { name: "assignments", pattern: /^#\/assignments$/ },
  { name: "courses", pattern: /^#\/courses$/ },
  { name: "settings", pattern: /^#\/settings$/ },
  { name: "home", pattern: /^#\/?$/ },
];

export function currentRoute() {
  const hash = window.location.hash || "#/";
  for (const route of routes) {
    const match = hash.match(route.pattern);
    if (match) return { name: route.name, id: match[1] ?? null };
  }
  return { name: "not-found", id: null };
}

export function navigate(path) {
  const target = path.startsWith("#") ? path : `#${path}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return;
  }
  window.location.hash = target;
}

export function navigateBack(fallback = "/") {
  if (window.history.length > 1) {
    window.history.back();
  } else {
    navigate(fallback);
  }
}
