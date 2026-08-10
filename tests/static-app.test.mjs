import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

test("Manifest 與 Service Worker 保持 GitHub Pages 子路徑相容", async () => {
  const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", root), "utf8"));
  const serviceWorker = await readFile(new URL("service-worker.js", root), "utf8");
  assert.equal(manifest.start_url, "./#/");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.orientation, "any");
  assert.match(serviceWorker, /flowday-local-shell-v20/);
  for (const path of [
    "./offline.html",
    "./icons/flowday-icon-192.png",
    "./icons/flowday-icon-512.png",
    "./icons/apple-touch-icon.png",
    "./js/utils/view-mode.js",
    "./js/views/school-calendar.js",
    "./data/school-calendars/stust-115.json",
    "./js/metadata.js?v=20",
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
    "css/agenda.css",
    "css/quick-add.css",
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

test("路由切換會取消過期非同步 render，已移除的專注計時不再載入", async () => {
  const [app, index, conflicts, trash, account, data, diagnostics] = await Promise.all([
    readFile(new URL("js/app.js", root), "utf8"),
    readFile(new URL("index.html", root), "utf8"),
    readFile(new URL("js/views/conflicts.js", root), "utf8"),
    readFile(new URL("js/views/trash.js", root), "utf8"),
    readFile(new URL("js/views/account-sync.js", root), "utf8"),
    readFile(new URL("js/views/data-management.js", root), "utf8"),
    readFile(new URL("js/views/diagnostic-info.js", root), "utf8"),
  ]);
  assert.match(app, /activeRenderController\?\.abort\("route-changed"\)/);
  assert.match(app, /if \(signal\.aborted\) return;/);
  assert.match(app, /activeRouteCleanup = typeof cleanup === "function"/);
  assert.doesNotMatch(app, /renderFocus|views\/focus/);
  assert.doesNotMatch(index, /css\/focus\.css|#\/focus/);
  for (const source of [conflicts, trash, account, data, diagnostics]) {
    assert.match(source, /\{ signal = null \}/);
    assert.match(source, /if \(signal\?\.aborted\) return;/);
  }
});

test("共用按鈕基線不會在深色模式漏出瀏覽器原生亮色背景", async () => {
  const reset = await readFile(new URL("css/reset.css", root), "utf8");
  assert.match(reset, /button\s*\{[\s\S]*background: transparent/);
  assert.match(reset, /appearance: none/);
});

test("首次使用、通知與衝突入口沒有假按鈕", async () => {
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

test("啟動失敗畫面提供真實復原 handler 並安全寫入問題中心", async () => {
  const [bootstrap, login] = await Promise.all([
    readFile(new URL("js/bootstrap.js", root), "utf8"),
    readFile(new URL("js/views/login.js", root), "utf8"),
  ]);
  assert.match(bootstrap, /reportIssue\(\{/);
  assert.match(bootstrap, /type: "bootstrap-failed"/);
  assert.match(bootstrap, /onGoogle: async \(event\)/);
  assert.match(bootstrap, /onOffline: cachedAccounts\.length/);
  assert.match(bootstrap, /createBootstrapRecoveryLock/);
  assert.doesNotMatch(bootstrap, /console\.error/);
  assert.match(login, /typeof onGoogle === "function"/);
  assert.match(login, /hasCompleteCache === true/);
  assert.match(login, /typeof onOffline === "function"/);
});

test("Staging 部署在上傳 Pages 前執行 Secret 與瀏覽器可靠性閘門", async () => {
  const workflow = await readFile(
    new URL(".github/workflows/deploy-pages.yml", root),
    "utf8",
  );
  const secretGate = workflow.indexOf("npm run test:secrets");
  const buildGate = workflow.indexOf("npm run build:staging");
  const browserInstall = workflow.indexOf("npx playwright install --with-deps webkit");
  const browserGate = workflow.indexOf("npm run test:browser -- --workers=1");
  const upload = workflow.indexOf("actions/upload-pages-artifact");
  assert.ok(secretGate > -1);
  assert.ok(buildGate > secretGate);
  assert.ok(browserInstall > buildGate);
  assert.ok(browserGate > browserInstall);
  assert.ok(upload > browserGate);
});
