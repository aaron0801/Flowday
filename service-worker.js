const CACHE_NAME = "flowday-shell-v17";
const APP_SHELL = [
  "./",
  "./index.html",
  "./offline.html",
  "./manifest.webmanifest",
  "./icons/flowday-icon.svg",
  "./icons/flowday-icon-192.png",
  "./icons/flowday-icon-512.png",
  "./icons/apple-touch-icon.png",
  "./css/tokens.css",
  "./css/reset.css",
  "./css/base.css",
  "./css/components.css",
  "./css/layouts.css",
  "./css/pages.css",
  "./css/themes.css",
  "./css/responsive.css",
  "./js/app.js",
  "./js/metadata.js",
  "./js/metadata.js?v=17",
  "./js/route-definitions.js",
  "./js/router.js",
  "./js/state.js",
  "./js/mock-data.js",
  "./js/diagnostics/issue-copy.js",
  "./js/diagnostics/diagnostics.js",
  "./js/diagnostics/operations.js",
  "./js/diagnostics/health-check.js",
  "./js/diagnostics/safe-mode.js",
  "./js/diagnostics/startup-recovery.js",
  "./js/diagnostics/report.js",
  "./js/diagnostics/validation.js",
  "./js/school-calendar/constants.js",
  "./js/school-calendar/fingerprint.js",
  "./js/school-calendar/schema.js",
  "./js/school-calendar/store.js",
  "./js/school-calendar/selectors.js",
  "./js/school-calendar/reminders.js",
  "./js/school-calendar/ics.js",
  "./js/utils/dom.js",
  "./js/utils/date.js",
  "./js/utils/theme.js",
  "./js/utils/viewport.js",
  "./js/utils/preferences.js",
  "./js/utils/drafts.js",
  "./js/utils/view-mode.js",
  "./js/components/icons.js",
  "./js/components/ui.js",
  "./js/components/feedback.js",
  "./js/views/home.js",
  "./js/views/assignments.js",
  "./js/views/completed-assignments.js",
  "./js/views/assignment-detail.js",
  "./js/views/assignment-edit.js",
  "./js/views/courses.js",
  "./js/views/course-detail.js",
  "./js/views/settings.js",
  "./js/views/diagnostics.js",
  "./js/views/diagnostic-detail.js",
  "./js/views/diagnostic-info.js",
  "./js/views/diagnostic-report.js",
  "./js/views/safe-mode.js",
  "./js/views/school-calendar.js",
  "./js/views/not-found.js",
  "./js/views/quick-paste.js",
  "./js/parser/assignment-parser.js",
  "./js/parser/classifier.js",
  "./js/parser/confidence.js",
  "./js/parser/conflicts.js",
  "./js/parser/date-parser.js",
  "./js/parser/deduplicate.js",
  "./js/parser/dictionaries.js",
  "./js/parser/entity-normalizer.js",
  "./js/parser/enumeration.js",
  "./js/parser/extractor.js",
  "./js/parser/normalize.js",
  "./js/parser/parser-version.js",
  "./js/parser/review-model.js",
  "./js/parser/segmenter.js",
  "./js/parser/title-parser.js",
  "./js/modals/add-menu.js",
  "./js/modals/sheet.js",
  "./js/modals/assignment-form.js",
  "./js/modals/course-form.js",
  "./js/modals/course-picker.js",
  "./js/modals/task-actions.js",
  "./js/modals/reschedule.js",
  "./data/school-calendars/stust-115.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          return response;
        })
        .catch(async () => (await caches.match("./index.html")) || caches.match("./offline.html")),
    );
    return;
  }

  const isAppCode = ["script", "style", "manifest"].includes(request.destination);
  if (isAppCode) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request)),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request)),
  );
});
