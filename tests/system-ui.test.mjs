import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { APP_METADATA } from "../js/metadata.js";
import { missingEntityPage } from "../js/components/ui.js";
import { REQUIRED_ROUTE_NAMES, ROUTES, isKnownHash } from "../js/route-definitions.js";

const root = new URL("../", import.meta.url);

test("主要 route、診斷資訊與安全模式使用同一份 route 定義", () => {
  const names = new Set(ROUTES.map((route) => route.name));
  REQUIRED_ROUTE_NAMES.forEach((name) => assert.equal(names.has(name), true));
  assert.equal(isKnownHash("#/diagnostics/info"), true);
  assert.equal(isKnownHash("#/safe-mode"), true);
  assert.equal(isKnownHash("#/missing"), false);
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
