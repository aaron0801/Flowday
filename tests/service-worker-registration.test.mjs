import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {
  location: { hash: "#/" },
};

const { prepareServiceWorkerUpdate, reconcileWaitingWorker } = await import(
  "../js/pwa/service-worker-registration.js"
);

test("PWA 更新只在同步成功且沒有未儲存資料、Outbox 或衝突時放行", async () => {
  const reasons = [];
  let reads = 0;
  const readiness = await prepareServiceWorkerUpdate({
    runtime: {
      sync: {
        sync: async (reason) => reasons.push(reason),
      },
    },
    readBlockers: async () => ({
      hasUnsavedGuard: false,
      outbox: reads++ === 0 ? 1 : 0,
      conflicts: 0,
    }),
  });
  assert.deepEqual(reasons, ["app-update"]);
  assert.equal(readiness.safe, true);
});

test("PWA 更新同步失敗時保留目前版本，不進入套用階段", async () => {
  const expected = new Error("offline");
  let blockerReads = 0;
  const readiness = await prepareServiceWorkerUpdate({
    runtime: {
      sync: {
        sync: async () => {
          throw expected;
        },
      },
    },
    readBlockers: async () => {
      blockerReads += 1;
      return { hasUnsavedGuard: false, outbox: 1, conflicts: 0 };
    },
  });
  assert.equal(readiness.safe, false);
  assert.equal(readiness.reason, "sync-failed");
  assert.equal(readiness.error, expected);
  assert.equal(blockerReads, 1);
});

test("PWA 更新等待同步逾時會有限結束並恢復按鈕所需狀態", async () => {
  const startedAt = Date.now();
  const readiness = await prepareServiceWorkerUpdate({
    runtime: {
      syncCoordinator: {
        syncNow: () => new Promise(() => {}),
      },
      sync: {},
    },
    readBlockers: async () => ({
      hasUnsavedGuard: false,
      outbox: 1,
      conflicts: 0,
    }),
    timeoutMs: 20,
  });
  assert.equal(readiness.safe, false);
  assert.equal(readiness.reason, "sync-failed");
  assert.match(readiness.error.message, /逾時/);
  assert.ok(Date.now() - startedAt < 500, "更新同步逾時必須有限結束");
});

test("同一部署的 waiting worker 不強制中斷啟動，也不顯示假更新", async () => {
  const messages = [];
  let prompts = 0;
  const result = await reconcileWaitingWorker({
    postMessage: (message) => messages.push(message),
    scriptURL: "https://example.test/service-worker.js?v=current",
  }, {
    currentBuildId: "commit-current",
    readBuildIdentity: async () => "commit-current",
    onUpdate: () => { prompts += 1; },
  });
  assert.deepEqual(result, { action: "ignore-current", availableBuildId: "commit-current" });
  assert.deepEqual(messages, []);
  assert.equal(prompts, 0);
});

test("真正不同部署只提示一次", async () => {
  let prompts = 0;
  const worker = {
    postMessage() {},
    scriptURL: "https://example.test/service-worker.js?v=next-once",
  };
  const options = {
    currentBuildId: "commit-current",
    readBuildIdentity: async () => "commit-next-once",
    onUpdate: () => { prompts += 1; },
  };
  const first = await reconcileWaitingWorker(worker, options);
  const second = await reconcileWaitingWorker(worker, options);
  assert.equal(first.action, "prompt");
  assert.equal(second.action, "already-prompted");
  assert.equal(prompts, 1);
});

test("PWA 更新在 Outbox 或衝突仍存在時不會放行", async () => {
  for (const blockers of [
    { hasUnsavedGuard: true, outbox: 0, conflicts: 0 },
    { hasUnsavedGuard: false, outbox: 1, conflicts: 0 },
    { hasUnsavedGuard: false, outbox: 0, conflicts: 1 },
  ]) {
    const readiness = await prepareServiceWorkerUpdate({
      runtime: null,
      readBlockers: async () => blockers,
    });
    assert.equal(readiness.safe, false);
    assert.deepEqual(readiness.blockers, blockers);
  }
});

test("PWA 更新無法讀取安全條件時保留目前版本", async () => {
  const expected = new Error("indexed db unavailable");
  const readiness = await prepareServiceWorkerUpdate({
    runtime: null,
    readBlockers: async () => {
      throw expected;
    },
  });
  assert.equal(readiness.safe, false);
  assert.equal(readiness.reason, "readiness-failed");
  assert.equal(readiness.error, expected);
});
