import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

test("Manifest 與 Service Worker 保持 GitHub Pages 子路徑相容", async () => {
  const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", root), "utf8"));
  const serviceWorker = await readFile(new URL("service-worker.js", root), "utf8");
  assert.equal(manifest.start_url, "./#/");
  assert.equal(manifest.scope, "./");
  assert.match(serviceWorker, /flowday-local-shell-v18/);
  for (const path of [
    "./offline.html",
    "./icons/flowday-icon-192.png",
    "./icons/flowday-icon-512.png",
    "./icons/apple-touch-icon.png",
    "./js/utils/view-mode.js",
    "./js/views/school-calendar.js",
    "./data/school-calendars/stust-115.json",
    "./js/metadata.js?v=18",
    "./js/data/indexed-db.js",
    "./js/sync/sync-engine.js",
    "./js/views/login.js",
    "./js/views/account-sync.js",
  ]) {
    assert.match(serviceWorker, new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

test("互動樣式不使用 transition all 或大型卡片縮放", async () => {
  const cssFiles = [
    "css/base.css",
    "css/components.css",
    "css/layouts.css",
    "css/pages.css",
    "css/responsive.css",
  ];
  const css = (await Promise.all(
    cssFiles.map((path) => readFile(new URL(path, root), "utf8")),
  )).join("\n");
  assert.doesNotMatch(css, /transition\s*:\s*all\b/i);
  assert.doesNotMatch(css, /\.(assignment-card|course-card|page|app-main)[^{]*:active\s*{[^}]*scale\(/is);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /100dvh/);
});

test("v0.3.0 首次使用、通知與衝突入口沒有假按鈕", async () => {
  const [bootstrap, onboarding, settings, conflicts] = await Promise.all([
    readFile(new URL("js/bootstrap.js", root), "utf8"),
    readFile(new URL("js/views/onboarding.js", root), "utf8"),
    readFile(new URL("js/views/settings-sections.js", root), "utf8"),
    readFile(new URL("js/views/conflicts.js", root), "utf8"),
  ]);
  assert.match(bootstrap, /needsFirstUseOnboarding/);
  assert.match(onboarding, /載入示範資料/);
  assert.match(onboarding, /刪除全部資料後，Flowday 不會自動重新產生示範資料/);
  assert.match(settings, /勿擾時間/);
  assert.match(settings, /saveNotificationRules/);
  assert.match(conflicts, /合併不衝突欄位/);
  assert.match(conflicts, /稍後處理/);
});
