import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { APP_METADATA } from "../js/metadata.js";
import { missingEntityPage } from "../js/components/ui.js";
import {
  PRIMARY_ROUTE_NAMES,
  REQUIRED_ROUTE_NAMES,
  ROUTES,
  isKnownHash,
} from "../js/route-definitions.js";

const root = new URL("../", import.meta.url);

test("主要 route、診斷資訊與安全模式使用同一份 route 定義", () => {
  const names = new Set(ROUTES.map((route) => route.name));
  REQUIRED_ROUTE_NAMES.forEach((name) => assert.equal(names.has(name), true));
  assert.equal(isKnownHash("#/diagnostics/info"), true);
  assert.equal(isKnownHash("#/safe-mode"), true);
  assert.equal(isKnownHash("#/missing"), false);
});

test("只有五個第一層頁面保留底部導覽", async () => {
  assert.deepEqual(PRIMARY_ROUTE_NAMES, ["home", "week", "assignments", "timetable", "more"]);
  const app = await readFile(new URL("js/app.js", root), "utf8");
  assert.match(app, /isPrimaryRouteName/);
  assert.doesNotMatch(app, /bottomNavRoutes\s*=/);
  assert.doesNotMatch(app, /const isMoreRoute|const isAssignmentRoute|const isHomeRoute/);
});

test("共用返回 Header 可容納文字 Action，窄螢幕不把新增拆成直排", async () => {
  const [layouts, components] = await Promise.all([
    readFile(new URL("css/layouts.css", root), "utf8"),
    readFile(new URL("js/components/ui.js", root), "utf8"),
  ]);
  assert.match(layouts, /\.back-header[\s\S]*minmax\(var\(--touch-target\), max-content\)/);
  assert.match(layouts, /\.back-header > :last-child[\s\S]*white-space:\s*nowrap/);
  assert.match(components, /export function backHeader/);
});

test("同步與診斷頁不把 Realtime 中斷誤寫成整體同步失敗", async () => {
  const [accountSync, settings, presentation] = await Promise.all([
    readFile(new URL("js/views/account-sync.js", root), "utf8"),
    readFile(new URL("js/views/settings-sections.js", root), "utf8"),
    readFile(new URL("js/sync/sync-presentation.js", root), "utf8"),
  ]);
  assert.match(accountSync, /data-sync-realtime-note/);
  assert.match(settings, /一般同步/);
  assert.match(settings, /即時更新/);
  assert.match(presentation, /資料仍安全保存在此裝置/);
  assert.doesNotMatch(presentation, /realtime-unavailable/);
});

test("版本 metadata 與 Service Worker cache 名稱一致", async () => {
  const worker = await readFile(new URL("service-worker.js", root), "utf8");
  assert.equal(APP_METADATA.appVersion, "0.4.0");
  assert.equal(APP_METADATA.buildId, "20260809-001");
  assert.equal(APP_METADATA.gitCommit, "development");
  assert.equal(APP_METADATA.serviceWorkerCache, "flowday-local-shell-v20");
  assert.equal(APP_METADATA.schoolCalendarSchemaVersion, 1);
  assert.equal(APP_METADATA.schoolCalendarDataVersion, "stust-115-v1");
  assert.match(APP_METADATA.gitCommit, /^(development|[0-9a-f]{7,40})$/);
  assert.equal(worker.includes(APP_METADATA.serviceWorkerCache), true);
});

test("設定頁的關於資訊使用集中式 metadata", async () => {
  const settings = await readFile(new URL("js/views/settings.js", root), "utf8");
  assert.match(settings, /APP_METADATA/);
  assert.match(settings, /shortGitCommit/);
  assert.match(settings, /關於 Flowday/);
  assert.doesNotMatch(settings, /版本 0\.1\.4/);
});

test("版本化 metadata 與 Service Worker 註冊避免沿用舊 PWA 快取", async () => {
  const registration = await readFile(
    new URL("js/pwa/service-worker-registration.js", root),
    "utf8",
  );
  const bootstrap = await readFile(new URL("js/bootstrap.js", root), "utf8");
  const worker = await readFile(new URL("service-worker.js", root), "utf8");
  const metadataConsumers = await Promise.all([
    "js/views/settings.js",
    "js/views/settings-home.js",
    "js/views/settings-sections.js",
    "js/diagnostics/diagnostics.js",
    "js/diagnostics/health-check.js",
    "js/diagnostics/report.js",
  ].map((path) => readFile(new URL(path, root), "utf8")));
  metadataConsumers.forEach((source) => assert.match(source, /metadata\.js\?v=20/));
  assert.match(
    registration,
    /serviceWorkerPath}\?v=\$\{encodeURIComponent\(RUNTIME_CONFIG\.cacheName\)\}/,
  );
  assert.match(registration, /updateViaCache:\s*"none"/);
  assert.match(registration, /未同步|outbox/);
  assert.match(registration, /未儲存|hasUnsavedGuard/);
  assert.match(registration, /衝突|conflicts/);
  assert.match(bootstrap, /initializeServiceWorkerRegistration\(\)/);
  assert.match(worker, /\.\/js\/metadata\.js\?v=20/);
});

test("Service Worker App Shell 包含恢復與診斷核心", async () => {
  const worker = await readFile(new URL("service-worker.js", root), "utf8");
  for (const path of [
    "./js/metadata.js",
    "./js/route-definitions.js",
    "./js/diagnostics/operations.js",
    "./js/diagnostics/health-check.js",
    "./js/diagnostics/safe-mode.js",
    "./js/views/diagnostic-info.js",
    "./js/views/safe-mode.js",
  ]) {
    assert.match(worker, new RegExp(path.replace(/[./-]/g, "\\$&")));
  }
});

test("安全模式具有最小 fallback 且不提供清除正式資料", async () => {
  const safeModule = await readFile(new URL("js/diagnostics/safe-mode.js", root), "utf8");
  const safeView = await readFile(new URL("js/views/safe-mode.js", root), "utf8");
  assert.match(safeModule, /renderMinimalSafeModeFallback/);
  assert.match(safeModule, /資料不會被清除/);
  assert.doesNotMatch(safeView, /clearAllData|deleteAssignment|deleteCourse/);
});

test("安全模式與診斷頁保留 iPhone safe-area 與 100dvh", async () => {
  const css = await readFile(new URL("css/pages.css", root), "utf8");
  assert.match(css, /\.safe-mode-page[\s\S]*100dvh/);
  assert.match(css, /\.safe-mode-page[\s\S]*safe-area-inset-bottom/);
  assert.doesNotMatch(css, /transition\s*:\s*all\b/i);
});

test("診斷與安全操作按鈕具有可讀名稱", async () => {
  const diagnostics = await readFile(new URL("js/views/diagnostic-info.js", root), "utf8");
  const safeView = await readFile(new URL("js/views/safe-mode.js", root), "utf8");
  assert.match(diagnostics, /立即執行系統檢查/);
  assert.match(diagnostics, /複製診斷報告/);
  assert.match(safeView, /清除暫時搜尋與篩選/);
  assert.match(safeView, /重新載入 App Shell/);
});

test("問題中心深度檢查使用共用安全操作層並可復原按鈕", async () => {
  const diagnostics = await readFile(new URL("js/views/diagnostics.js", root), "utf8");
  assert.match(diagnostics, /withPendingButton/);
  assert.match(diagnostics, /diagnostics:issue-center-health/);
  assert.match(diagnostics, /系統檢查未完成，資料仍保留/);
});

test("不存在的作業與課程使用共用可恢復空狀態", async () => {
  const component = await readFile(new URL("js/components/ui.js", root), "utf8");
  const assignmentDetail = await readFile(new URL("js/views/assignment-detail.js", root), "utf8");
  const assignmentEdit = await readFile(new URL("js/views/assignment-edit.js", root), "utf8");
  const courseDetail = await readFile(new URL("js/views/course-detail.js", root), "utf8");
  assert.match(component, /export function missingEntityPage/);
  assert.match(assignmentDetail, /missingEntityPage/);
  assert.match(assignmentEdit, /missingEntityPage/);
  assert.match(courseDetail, /missingEntityPage/);
  const markup = missingEntityPage({
    title: "找不到作業",
    heading: "這份作業不存在",
    description: "網址已失效",
    fallback: "/assignments",
    actionLabel: "返回作業列表",
  });
  assert.equal(typeof markup, "string");
  assert.match(markup, /href="#\/assignments"/);
  assert.doesNotMatch(markup, /\[object Object\]/);
});

test("Parser 核心版本維持獨立 metadata", async () => {
  const parserVersion = await readFile(new URL("js/parser/parser-version.js", root), "utf8");
  assert.match(parserVersion, /PARSER_VERSION/);
  assert.equal(APP_METADATA.parserVersion, "2.0.0");
});
