import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../service-worker.js", import.meta.url),
  "utf8",
);
const workerBase = "https://example.com/Flowday-Staging/";

function requestUrl(value) {
  const input = typeof value === "string" ? value : value.url;
  return new URL(input, workerBase).href;
}

function createWorker({
  fetch: fetcher = async () => new Response("ok", { status: 200 }),
  putHook = null,
} = {}) {
  const listeners = new Map();
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const values = stores.get(name);
    return {
      put: async (request, response) => {
        await putHook?.(requestUrl(request), response);
        values.set(requestUrl(request), response.clone());
      },
      match: async (request) => values.get(requestUrl(request)),
      keys: async () => [...values.keys()].map((url) => ({ url })),
    };
  };
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (request) => {
      for (const values of stores.values()) {
        const response = values.get(requestUrl(request));
        if (response) return response;
      }
      return undefined;
    },
  };
  class WorkerRequest {
    constructor(input, options = {}) {
      this.url = requestUrl(input);
      this.method = options.method ?? "GET";
      this.mode = options.mode ?? "cors";
      this.destination = options.destination ?? "";
      this.cache = options.cache;
    }
  }
  const self = {
    location: new URL(`${workerBase}service-worker.js`),
    registration: { scope: workerBase },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
    addEventListener: (type, listener) => listeners.set(type, listener),
  };
  vm.runInNewContext(source, {
    self,
    caches,
    fetch: fetcher,
    Request: WorkerRequest,
    URL,
    Error,
    Promise,
  });
  return { listeners, stores, caches, open };
}

async function dispatchExtendable(listener, extra = {}) {
  let lifetime;
  listener({
    ...extra,
    waitUntil: (promise) => {
      lifetime = Promise.resolve(promise);
    },
  });
  assert.ok(lifetime, "事件必須使用 waitUntil 維持 Service Worker 生命週期");
  return lifetime;
}

function dispatchFetch(listener, request) {
  const response = dispatchFetchIfHandled(listener, request);
  assert.ok(response, "符合 scope 的 GET 必須提供回應策略");
  return response;
}

function dispatchFetchIfHandled(listener, request) {
  let response;
  listener({
    request,
    respondWith: (promise) => {
      response = Promise.resolve(promise);
    },
  });
  return response;
}

test("App Shell 以有限批次安裝，且只接受成功回應", async () => {
  let active = 0;
  let maximum = 0;
  const worker = createWorker({
    fetch: async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      active -= 1;
      return new Response("shell", { status: 200 });
    },
  });
  await dispatchExtendable(worker.listeners.get("install"));
  const cache = worker.stores.get("flowday-local-shell-v19");
  assert.ok(cache.size > 100);
  assert.ok(maximum > 1);
  assert.ok(maximum <= 8, `安裝同時請求 ${maximum} 筆，超過分組上限`);
  assert.ok([...cache.values()].every((response) => response.ok));
});

test("App Shell 任一必要資源失敗時安裝失敗，錯誤回應不會寫入快取", async () => {
  const failingPath = `${workerBase}offline.html`;
  const worker = createWorker({
    fetch: async (request) => request.url === failingPath
      ? new Response("missing", { status: 404 })
      : new Response("shell", { status: 200 }),
  });
  await assert.rejects(
    dispatchExtendable(worker.listeners.get("install")),
    /App Shell resource failed \(404\)/,
  );
  const cache = worker.stores.get("flowday-local-shell-v19");
  assert.equal(cache?.has(failingPath) ?? false, false);
});

test("啟用新版只清除同環境舊 App Shell，不影響 Staging、Production 或其他 Cache", async () => {
  const worker = createWorker();
  await worker.open("flowday-local-shell-v17");
  await worker.open("flowday-local-shell-v19");
  await worker.open("flowday-staging-shell-v18");
  await worker.open("flowday-shell-v18");
  await worker.open("unrelated-runtime-cache");

  await dispatchExtendable(worker.listeners.get("activate"));

  assert.deepEqual(
    [...worker.stores.keys()].sort(),
    [
      "flowday-local-shell-v19",
      "flowday-shell-v18",
      "flowday-staging-shell-v18",
      "unrelated-runtime-cache",
    ].sort(),
  );
});

test("Navigation 404 不會覆蓋已知可用的離線首頁", async () => {
  const worker = createWorker({
    fetch: async () => new Response("not found", { status: 404 }),
  });
  const cache = await worker.open("flowday-local-shell-v19");
  await cache.put("./index.html", new Response("known good shell", { status: 200 }));
  const response = await dispatchFetch(worker.listeners.get("fetch"), {
    method: "GET",
    url: `${workerBase}missing-page`,
    mode: "navigate",
    destination: "document",
  });
  assert.equal(response.status, 404);
  assert.equal(await (await cache.match("./index.html")).text(), "known good shell");
});

test("成功 Navigation 會等待快取寫入完成後才結束回應生命週期", async () => {
  let releasePut;
  let putStarted;
  const started = new Promise((resolve) => {
    putStarted = resolve;
  });
  const barrier = new Promise((resolve) => {
    releasePut = resolve;
  });
  const worker = createWorker({
    fetch: async () => new Response("new shell", { status: 200 }),
    putHook: async (url) => {
      if (!url.endsWith("/index.html")) return;
      putStarted();
      await barrier;
    },
  });
  const responsePromise = dispatchFetch(worker.listeners.get("fetch"), {
    method: "GET",
    url: workerBase,
    mode: "navigate",
    destination: "document",
  });
  let settled = false;
  responsePromise.then(() => {
    settled = true;
  });
  await started;
  await Promise.resolve();
  assert.equal(settled, false);
  releasePut();
  assert.equal((await responsePromise).status, 200);
});

test("OAuth callback 永遠使用網路且不覆蓋離線 App Shell", async () => {
  let fetchCount = 0;
  const worker = createWorker({
    fetch: async () => {
      fetchCount += 1;
      return new Response("oauth callback", { status: 200 });
    },
  });
  const cache = await worker.open("flowday-local-shell-v19");
  await cache.put("./index.html", new Response("known good shell", { status: 200 }));
  const response = await dispatchFetch(worker.listeners.get("fetch"), {
    method: "GET",
    url: `${workerBase}?code=one-time-code&flowday_auth=callback#/auth/callback`,
    mode: "navigate",
    destination: "document",
  });
  assert.equal(await response.text(), "oauth callback");
  assert.equal(fetchCount, 1);
  assert.equal(await (await cache.match("./index.html")).text(), "known good shell");
});

test("OAuth 取消 callback 同樣不會污染離線 App Shell", async () => {
  const worker = createWorker({
    fetch: async () => new Response("oauth cancelled", { status: 200 }),
  });
  const cache = await worker.open("flowday-local-shell-v19");
  await cache.put("./index.html", new Response("known good shell", { status: 200 }));
  const response = await dispatchFetch(worker.listeners.get("fetch"), {
    method: "GET",
    url: `${workerBase}?error=access_denied&error_description=cancelled#/auth/callback`,
    mode: "navigate",
    destination: "document",
  });
  assert.equal(await response.text(), "oauth cancelled");
  assert.equal(await (await cache.match("./index.html")).text(), "known good shell");
});

test("Supabase 遠端 API 與同源代理路徑完全不進入 Service Worker 快取", async () => {
  let fetchCount = 0;
  const worker = createWorker({
    fetch: async () => {
      fetchCount += 1;
      return new Response("private data", { status: 200 });
    },
  });
  for (const url of [
    "https://slkjwutsaztuialmqqwp.supabase.co/rest/v1/things",
    `${workerBase}auth/v1/token`,
    `${workerBase}rest/v1/things`,
    `${workerBase}realtime/v1/websocket`,
    `${workerBase}storage/v1/object/private/file`,
    `${workerBase}functions/v1/sync`,
  ]) {
    const response = dispatchFetchIfHandled(worker.listeners.get("fetch"), {
      method: "GET",
      url,
      mode: "cors",
      destination: "",
    });
    assert.equal(response, undefined, url);
  }
  assert.equal(fetchCount, 0, "API 請求應交回瀏覽器網路層，不由 Worker 代送或快取");
  assert.equal(worker.stores.size, 0);
});

test("Staging Worker 不控制正式 Flowday scope", () => {
  const worker = createWorker();
  const response = dispatchFetchIfHandled(worker.listeners.get("fetch"), {
    method: "GET",
    url: "https://example.com/Flowday/#/week",
    mode: "navigate",
    destination: "document",
  });
  assert.equal(response, undefined);
});

test("離線時可從快取載入 v0.4 route 模組與 App Shell 首頁", async () => {
  let online = true;
  const worker = createWorker({
    fetch: async (request) => {
      if (!online) throw new Error("offline");
      return new Response(request.url, { status: 200 });
    },
  });
  await dispatchExtendable(worker.listeners.get("install"));
  online = false;

  for (const path of [
    "js/views/week.js",
    "js/views/calendar.js",
    "js/views/timetable.js",
    "js/views/today-plan.js",
    "js/views/inbox.js",
    "js/views/exams.js",
    "js/views/focus.js",
  ]) {
    const response = await dispatchFetch(worker.listeners.get("fetch"), {
      method: "GET",
      url: `${workerBase}${path}`,
      mode: "cors",
      destination: "script",
    });
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), `${workerBase}${path}`, path);
  }

  const navigation = await dispatchFetch(worker.listeners.get("fetch"), {
    method: "GET",
    url: `${workerBase}#/week`,
    mode: "navigate",
    destination: "document",
  });
  assert.equal(navigation.status, 200);
  assert.equal(await navigation.text(), `${workerBase}index.html`);
});
