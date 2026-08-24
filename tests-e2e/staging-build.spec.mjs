import { expect, test } from "@playwright/test";
import { access } from "node:fs/promises";
import { resolve } from "node:path";

const previewBase = process.env.FLOWDAY_STAGING_PREVIEW_URL;
const expectedCommit = process.env.FLOWDAY_EXPECTED_COMMIT;
const artifactRoot = process.env.FLOWDAY_TEST_ROOT;

function appShellPaths(worker) {
  const source = worker.match(/const APP_SHELL = (\[[\s\S]*?\]);/)?.[1];
  if (!source) throw new Error("Staging Service Worker 缺少 APP_SHELL");
  return JSON.parse(source);
}

test.describe("Flowday Staging build", () => {
  test.skip(!previewBase, "只有 staging artifact 預覽時執行");

  test("登入殼、子路徑、版本、Service Worker 與離線狀態一致", async ({ page }) => {
    const consoleProblems = [];
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) consoleProblems.push(message.text());
    });
    page.on("pageerror", (error) => consoleProblems.push(error.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${previewBase}#/`);
    await expect(page.getByRole("button", { name: "使用 Google 繼續" })).toBeVisible();
    await expect(page.getByText("FLOWDAY", { exact: true })).toBeVisible();

    const [manifestResponse, workerResponse, metadataResponse, runtimeResponse] = await Promise.all([
      page.request.get(`${previewBase}manifest.webmanifest`),
      page.request.get(`${previewBase}service-worker.js`),
      page.request.get(`${previewBase}js/metadata.js`),
      page.request.get(`${previewBase}js/config/runtime-config.js`),
    ]);
    expect(manifestResponse.status()).toBe(200);
    expect(workerResponse.status()).toBe(200);
    expect(metadataResponse.status()).toBe(200);
    expect(runtimeResponse.status()).toBe(200);

    const manifest = await manifestResponse.json();
    expect(manifest.id).toBe("/Flowday-Staging/");
    expect(manifest.start_url).toBe("/Flowday-Staging/#/");
    expect(manifest.scope).toBe("/Flowday-Staging/");
    const worker = await workerResponse.text();
    const metadata = await metadataResponse.text();
    const runtime = await runtimeResponse.text();
    expect(worker).toContain('CACHE_NAME = "flowday-staging-shell-v22"');
    expect(worker).toContain('APP_SCOPE = "/Flowday-Staging/"');
    expect(worker).toContain("isOAuthCallback");
    const shellPaths = appShellPaths(worker);
    expect(shellPaths).not.toContain("./.nojekyll");
    for (const path of [
      "./",
      "./index.html",
      "./manifest.webmanifest",
      "./offline.html",
      "./css/pages.css",
      "./js/app.js",
      "./icons/flowday-icon-192.png",
      "./icons/flowday-icon-512.png",
      "./icons/apple-touch-icon.png",
      "./data/school-calendars/stust-115.json",
    ]) {
      expect(shellPaths).toContain(path);
    }
    const missingShellAssets = [];
    for (let index = 0; index < shellPaths.length; index += 16) {
      const responses = await Promise.all(shellPaths.slice(index, index + 16).map(async (path) => {
        const response = await page.request.get(new URL(path, previewBase).href);
        return response.ok() ? null : { path, status: response.status() };
      }));
      missingShellAssets.push(...responses.filter(Boolean));
    }
    expect(missingShellAssets).toEqual([]);
    if (artifactRoot) await access(resolve(artifactRoot, ".nojekyll"));
    expect(metadata).toContain('appVersion: "0.4.0"');
    expect(metadata).toContain('buildId: "20260809-001"');
    expect(metadata).toMatch(/gitCommit: "[0-9a-f]{40}"/);
    if (expectedCommit) expect(metadata).toContain(`gitCommit: "${expectedCommit}"`);
    expect(metadata).toContain('serviceWorkerCache: "flowday-staging-shell-v22"');
    expect(runtime).toContain('RUNTIME_ENVIRONMENT_NAME = "staging"');

    const runtimeUrls = await page.evaluate(async () => {
      const [{ RUNTIME_CONFIG }, { redirectUrl }] = await Promise.all([
        import("./js/config/runtime-config.js"),
        import("./js/auth/auth-controller.js"),
      ]);
      const oauth = new URL(redirectUrl(RUNTIME_CONFIG, window.location));
      const supabase = new URL(RUNTIME_CONFIG.supabase.url);
      return {
        app: RUNTIME_CONFIG.publicAppUrl,
        oauth: `${oauth.protocol}//${oauth.host}${oauth.pathname}${oauth.search}${oauth.hash}`,
        supabase: `${supabase.protocol}//${supabase.host}`,
        projectRef: RUNTIME_CONFIG.supabase.projectRef,
      };
    });
    expect(runtimeUrls.app).toBe("https://aaron0801.github.io/Flowday-Staging/");
    expect(runtimeUrls.oauth).toBe(
      "https://aaron0801.github.io/Flowday-Staging/?flowday_auth=callback#/auth/callback",
    );
    expect(runtimeUrls.supabase).toBe(
      `https://${runtimeUrls.projectRef}.supabase.co`,
    );

    const registration = await page.evaluate(async () => {
      const ready = await navigator.serviceWorker.ready;
      return {
        scope: new URL(ready.scope).pathname,
        script: new URL(ready.active.scriptURL).pathname,
      };
    });
    expect(registration.scope).toBe("/Flowday-Staging/");
    expect(registration.script).toBe("/Flowday-Staging/service-worker.js");

    const offlineCache = await page.evaluate(async () => {
      const names = await caches.keys();
      const cache = await caches.open("flowday-staging-shell-v22");
      const requests = await cache.keys();
      const paths = requests.map((request) => new URL(request.url).pathname);
      return {
        names,
        count: paths.length,
        hasIndex: paths.includes("/Flowday-Staging/index.html"),
        hasOffline: paths.includes("/Flowday-Staging/offline.html"),
        hasBootstrap: paths.includes("/Flowday-Staging/js/bootstrap.js"),
        hasLogin: paths.includes("/Flowday-Staging/js/views/login.js"),
        hasSdk: paths.includes("/Flowday-Staging/vendor/supabase.js"),
      };
    });
    expect(offlineCache.names).toContain("flowday-staging-shell-v22");
    expect(offlineCache.count).toBeGreaterThan(100);
    expect(offlineCache.hasIndex).toBe(true);
    expect(offlineCache.hasOffline).toBe(true);
    expect(offlineCache.hasBootstrap).toBe(true);
    expect(offlineCache.hasLogin).toBe(true);
    expect(offlineCache.hasSdk).toBe(true);
    expect(consoleProblems).toEqual([]);
  });
});
