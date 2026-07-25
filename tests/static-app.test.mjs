import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

test("Manifest 與 Service Worker 保持 GitHub Pages 子路徑相容", async () => {
  const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", root), "utf8"));
  const serviceWorker = await readFile(new URL("service-worker.js", root), "utf8");
  assert.equal(manifest.start_url, "./#/");
  assert.equal(manifest.scope, "./");
  assert.match(serviceWorker, /flowday-shell-v17/);
  for (const path of [
    "./offline.html",
    "./icons/flowday-icon-192.png",
    "./icons/flowday-icon-512.png",
    "./icons/apple-touch-icon.png",
    "./js/utils/view-mode.js",
    "./js/views/school-calendar.js",
    "./data/school-calendars/stust-115.json",
    "./js/metadata.js?v=17",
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
