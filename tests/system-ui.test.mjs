import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { APP_METADATA } from "../js/metadata.js";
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
  assert.match(APP_METADATA.gitCommit, /^[0-9a-f]{7,40}$/);
  assert.equal(worker.includes(APP_METADATA.serviceWorkerCache), true);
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

test("Parser 核心版本維持獨立 metadata", async () => {
  const parserVersion = await readFile(new URL("js/parser/parser-version.js", root), "utf8");
  assert.match(parserVersion, /PARSER_VERSION/);
  assert.equal(APP_METADATA.parserVersion, "1.3.0");
});
