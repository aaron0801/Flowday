const CACHE_NAME = "flowday-local-shell-v18";
const CACHE_PREFIX = "flowday-local-";
const APP_SCOPE = "/";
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
  "./js/bootstrap.js",
  "./js/metadata.js",
  "./js/metadata.js?v=18",
  "./js/ai/parser-provider.js",
  "./js/auth/auth-controller.js",
  "./js/auth/supabase-client.js",
  "./js/config/environments.js",
  "./js/config/runtime-config.js",
  "./js/data/backup.js",
  "./js/data/checksum.js",
  "./js/data/demo-seed.js",
  "./js/data/durable-actions.js",
  "./js/data/indexed-db.js",
  "./js/data/legacy-migration.js",
  "./js/data/mappers.js",
  "./js/data/repository.js",
  "./js/data/schema.js",
  "./js/data/trash-service.js",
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
  "./js/notifications/service.js",
  "./js/notifications/web-push-adapter.js",
  "./js/platform/runtime.js",
  "./js/pwa/service-worker-registration.js",
  "./js/school-calendar/constants.js",
  "./js/school-calendar/fingerprint.js",
  "./js/school-calendar/schema.js",
  "./js/school-calendar/store.js",
  "./js/school-calendar/selectors.js",
  "./js/school-calendar/reminders.js",
  "./js/school-calendar/ics.js",
  "./js/school-calendar/durable-store.js",
  "./js/sync/sync-engine.js",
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
  "./js/views/account-sync.js",
  "./js/views/home.js",
  "./js/views/assignments.js",
  "./js/views/completed-assignments.js",
  "./js/views/assignment-detail.js",
  "./js/views/assignment-edit.js",
  "./js/views/courses.js",
  "./js/views/course-detail.js",
  "./js/views/conflicts.js",
  "./js/views/data-management.js",
  "./js/views/settings.js",
  "./js/views/diagnostics.js",
  "./js/views/diagnostic-detail.js",
  "./js/views/diagnostic-info.js",
  "./js/views/diagnostic-report.js",
  "./js/views/safe-mode.js",
  "./js/views/login.js",
  "./js/views/notifications.js",
  "./js/views/onboarding.js",
  "./js/views/school-calendar.js",
  "./js/views/school-calendar-export.js",
  "./js/views/school-calendar-hidden.js",
  "./js/views/settings-home.js",
  "./js/views/settings-sections.js",
  "./js/views/trash.js",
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
  "./js/parser/intent-parser.js",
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
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      )),
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath) || !url.pathname.startsWith(APP_SCOPE)) return;

  const isOAuthCallback = url.searchParams.has("code")
    || url.searchParams.get("flowday_auth") === "callback";
  if (isOAuthCallback) {
    event.respondWith(fetch(request));
    return;
  }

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
