import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const workerSource = await readFile(new URL("service-worker.js", root), "utf8");

function appShellPaths() {
  const source = workerSource.match(/const APP_SHELL = \[([\s\S]*?)\n\];/)?.[1] ?? "";
  return [...source.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

async function listRuntimeFiles(directory, extension) {
  const output = [];
  const entries = await readdir(new URL(`${directory}/`, root), { withFileTypes: true });
  for (const entry of entries) {
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      output.push(...await listRuntimeFiles(relative, extension));
    } else if (entry.name.endsWith(extension)) {
      output.push(`./${relative}`);
    }
  }
  return output;
}

test("本機 App Shell 完整涵蓋所有 JavaScript 與 CSS 執行資源", async () => {
  const shell = appShellPaths();
  const cached = new Set(shell);
  const runtimeFiles = [
    ...await listRuntimeFiles("js", ".js"),
    ...await listRuntimeFiles("css", ".css"),
  ];
  const missing = runtimeFiles.filter((path) => !cached.has(path));

  assert.deepEqual(missing, [], `App Shell 缺少：${missing.join(", ")}`);
  assert.equal(shell.length, cached.size, "App Shell 不可包含重複快取鍵");
});

test("App Shell 中的每一個本機檔案都實際存在", async () => {
  const failures = [];
  for (const path of appShellPaths()) {
    if (path === "./") continue;
    const filePath = path.split(/[?#]/, 1)[0];
    try {
      await access(new URL(filePath, root));
    } catch {
      failures.push(path);
    }
  }
  assert.deepEqual(failures, [], `App Shell 指向不存在的檔案：${failures.join(", ")}`);
});

test("首頁直接引用、Manifest 圖示與校務靜態資料皆可離線取得", async () => {
  const cached = new Set(appShellPaths());
  const index = await readFile(new URL("index.html", root), "utf8");
  const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", root), "utf8"));
  const indexResources = [...index.matchAll(/(?:href|src)="(\.\/[^"#]+)"/g)]
    .map((match) => match[1]);
  const required = [
    ...indexResources,
    ...manifest.icons.map((item) => item.src),
    "./offline.html",
    "./data/school-calendars/stust-115.json",
  ];
  const missing = [...new Set(required)].filter((path) => !cached.has(path));

  assert.deepEqual(missing, [], `入口資源未加入 App Shell：${missing.join(", ")}`);
});

test("v0.4 新增 route 與互動模組均納入離線 App Shell", () => {
  const cached = new Set(appShellPaths());
  for (const path of [
    "./js/views/week.js",
    "./js/views/calendar.js",
    "./js/views/timetable.js",
    "./js/views/today-plan.js",
    "./js/views/more.js",
    "./js/views/inbox.js",
    "./js/views/exams.js",
    "./js/views/exam-detail.js",
    "./js/views/focus.js",
    "./js/modals/command-center.js",
    "./js/modals/quick-add.js",
    "./js/data/schema3-migration.js",
    "./js/data/transaction-plans.js",
  ]) {
    assert.equal(cached.has(path), true, path);
  }
});

test("建置使用環境專屬 shell cache family，Production 不會清除 Staging", async () => {
  const build = await readFile(new URL("scripts/build.mjs", root), "utf8");
  assert.match(build, /cacheName\.replace\(\/v\\d\+\$\/, ""\)/);
  assert.doesNotMatch(build, /cachePrefix\s*=\s*`\$\{environmentConfig\.appId\}-`/);
  assert.match(workerSource, /CACHE_PREFIX = "flowday-local-shell-"/);
});

test("建置保留 Pages 的 .nojekyll，但只從 App Shell 精確排除該檔案", async () => {
  const build = await readFile(new URL("scripts/build.mjs", root), "utf8");
  assert.match(build, /const paths = \[[\s\S]*?"\.nojekyll"[\s\S]*?\];/);
  assert.match(build, /\.filter\(\(path\) => path !== "\.nojekyll"\)/);
  assert.doesNotMatch(build, /\.filter\(\(path\) => !path\.startsWith\("\."\)\)/);
});
