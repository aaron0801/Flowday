import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {
  location: { hash: "#/" },
};

const { prepareServiceWorkerUpdate } = await import(
  "../js/pwa/service-worker-registration.js"
);

test("PWA 更新只在同步成功且沒有未儲存資料、Outbox 或衝突時放行", async () => {
  const reasons = [];
  const readiness = await prepareServiceWorkerUpdate({
    runtime: {
      sync: {
        sync: async (reason) => reasons.push(reason),
      },
    },
    readBlockers: async () => ({
      hasUnsavedGuard: false,
      outbox: 0,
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
      return {};
    },
  });
  assert.equal(readiness.safe, false);
  assert.equal(readiness.reason, "sync-failed");
  assert.equal(readiness.error, expected);
  assert.equal(blockerReads, 0);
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
