const CACHE_NAME = "flowday-local-shell-v20";
const CACHE_PREFIX = "flowday-local-shell-";
const BUILD_ID = "development";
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
  "./css/agenda.css",
  "./css/quick-add.css",
  "./css/themes.css",
  "./css/responsive.css",
  "./js/app.js",
  "./js/bootstrap.js",
  "./js/metadata.js",
  "./js/metadata.js?v=20",
  "./js/ai/parser-provider.js",
  "./js/auth/auth-controller.js",
  "./js/auth/bootstrap-recovery.js",
  "./js/auth/supabase-client.js",
  "./js/agenda/model.js",
  "./js/agenda/event-editor-plan.js",
  "./js/agenda/presentation.js",
  "./js/agenda/runtime.js",
  "./js/agenda/selectors.js",
  "./js/command-center/query.js",
  "./js/command-center/search-index.js",
  "./js/command-center/smart-views.js",
  "./js/assignments/action-domain.js",
  "./js/assignments/action-service.js",
  "./js/assignments/attachment-domain.js",
  "./js/assignments/delivery-domain.js",
  "./js/config/environments.js",
  "./js/config/runtime-config.js",
  "./js/courses/schedule-domain.js",
  "./js/courses/schedule-service.js",
  "./js/courses/class-periods.js",
  "./js/courses/course-resources.js",
  "./js/courses/import-parsers.js",
  "./js/courses/import-plans.js",
  "./js/courses/preclass-domain.js",
  "./js/courses/preclass-selectors.js",
  "./js/courses/preclass-service.js",
  "./js/data/backup.js",
  "./js/data/checksum.js",
  "./js/data/demo-seed.js",
  "./js/data/durable-actions.js",
  "./js/data/export-formats.js",
  "./js/data/indexed-db.js",
  "./js/data/legacy-migration.js",
  "./js/data/mappers.js",
  "./js/data/repository.js",
  "./js/data/schema.js",
  "./js/data/schema3-migration.js",
  "./js/data/transaction-plans.js",
  "./js/data/trash-service.js",
  "./js/domain/thing-contract.js",
  "./js/exams/editor-plan.js",
  "./js/exams/selectors.js",
  "./js/home/dashboard-model.js",
  "./js/inbox/actions.js",
  "./js/inbox/conversion-plan.js",
  "./js/projects/project-domain.js",
  "./js/projects/project-plans.js",
  "./js/projects/project-service.js",
  "./js/reminders/domain.js",
  "./js/reminders/index.js",
  "./js/reminders/service.js",
  "./js/reminders/summaries.js",
  "./js/semesters/copy-plan.js",
  "./js/semesters/domain.js",
  "./js/semesters/index.js",
  "./js/semesters/selectors.js",
  "./js/semesters/service.js",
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
  "./js/notifications/summary-service.js",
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
  "./js/sync/sync-coordinator.js",
  "./js/sync/entity-comparison.js",
  "./js/sync/sync-presentation.js",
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
  "./js/views/week.js",
  "./js/views/assignments.js",
  "./js/views/calendar.js",
  "./js/views/calendar-item-editor.js",
  "./js/views/completed-assignments.js",
  "./js/views/assignment-detail.js",
  "./js/views/assignment-edit.js",
  "./js/views/courses.js",
  "./js/views/course-detail.js",
  "./js/views/course-schedule.js",
  "./js/views/conflicts.js",
  "./js/views/data-management.js",
  "./js/views/exams.js",
  "./js/views/exam-detail.js",
  "./js/views/exam-editor.js",
  "./js/views/inbox.js",
  "./js/views/more.js",
  "./js/views/project-editor.js",
  "./js/views/semesters.js",
  "./js/views/timetable.js",
  "./js/views/timetable-editor.js",
  "./js/views/today-plan.js",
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
  "./js/parser/personalization.js",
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
  "./js/parser/quick-paste-policy.js",
  "./js/parser/quick-paste-worker-client.js",
  "./js/parser/quick-paste-worker.js",
  "./js/parser/review-model.js",
  "./js/parser/segmenter.js",
  "./js/parser/title-parser.js",
  "./js/modals/add-menu.js",
  "./js/modals/command-center.js",
  "./js/modals/assignment-actions.js",
  "./js/modals/course-schedule-import.js",
  "./js/modals/sheet.js",
  "./js/modals/assignment-form.js",
  "./js/modals/course-form.js",
  "./js/modals/course-picker.js",
  "./js/modals/quick-add.js",
  "./js/modals/task-actions.js",
  "./js/modals/reschedule.js",
  "./js/planning/today-plan.js",
  "./js/planning/today-plan-service.js",
  "./js/quick-add/commit-plan.js",
  "./js/quick-add/preview.js",
  "./data/school-calendars/stust-115.json"
];
const INSTALL_BATCH_SIZE = 8;
const SUPABASE_API_PATH = /\/(?:auth|rest|realtime|storage|functions|graphql)\/v1(?:\/|$)|\/v1\/oauth(?:\/|$)/;

function isSupabaseApiRequest(url) {
  return url.hostname.endsWith(".supabase.co") || SUPABASE_API_PATH.test(url.pathname);
}

async function cacheShellBatch(cache, paths) {
  const responses = await Promise.all(paths.map(async (path) => {
    const request = new Request(path, { cache: "reload" });
    const response = await fetch(request);
    if (!response.ok) {
      throw new Error(`App Shell resource failed (${response.status}): ${path}`);
    }
    return { request, response };
  }));
  await Promise.all(responses.map(({ request, response }) =>
    cache.put(request, response)));
}

async function installAppShell() {
  const cache = await caches.open(CACHE_NAME);
  for (let index = 0; index < APP_SHELL.length; index += INSTALL_BATCH_SIZE) {
    await cacheShellBatch(cache, APP_SHELL.slice(index, index + INSTALL_BATCH_SIZE));
  }
}

async function storeSuccessfulResponse(key, response) {
  if (!response?.ok) return false;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(key, response.clone());
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(installAppShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .keys()
        .then((keys) => Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        )),
      self.clients.claim(),
    ]),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data?.type === "FLOWDAY_BUILD_ID") {
    event.ports?.[0]?.postMessage?.({ buildId: BUILD_ID });
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Supabase Auth/Data/Realtime requests contain private, user-specific data.
  // Leave them entirely to the browser/network layer, including custom-domain
  // deployments whose path still follows the Supabase API convention.
  if (isSupabaseApiRequest(url)) return;
  if (url.origin !== self.location.origin) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath) || !url.pathname.startsWith(APP_SCOPE)) return;

  const isOAuthCallback = url.searchParams.has("code")
    || url.searchParams.has("error")
    || url.searchParams.has("error_code")
    || url.searchParams.get("flowday_auth") === "callback";
  if (isOAuthCallback) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          await storeSuccessfulResponse("./index.html", response).catch(() => false);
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
        .then(async (response) => {
          await storeSuccessfulResponse(request, response).catch(() => false);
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
