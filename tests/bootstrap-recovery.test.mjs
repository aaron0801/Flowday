import test from "node:test";
import assert from "node:assert/strict";
import {
  bootstrapRecoveryAuthState,
  bootstrapRecoveryPrimaryLabel,
  completeCachedAccounts,
  createBootstrapRecoveryLock,
} from "../js/auth/bootstrap-recovery.js";
import { renderLogin } from "../js/views/login.js";

function fakeLoginRoot() {
  const controls = new Map();
  return {
    markup: "",
    controls,
    replaceChildren() {
      this.markup = "";
      controls.clear();
    },
    insertAdjacentHTML(_position, markup) {
      this.markup += markup;
      for (const selector of ["[data-auth-google]", "[data-auth-offline]"]) {
        const attribute = selector.slice(1, -1);
        if (markup.includes(attribute)) {
          controls.set(selector, {
            listeners: [],
            addEventListener(type, handler) {
              this.listeners.push({ type, handler });
            },
          });
        }
      }
    },
    querySelector(selector) {
      return controls.get(selector) ?? null;
    },
  };
}

test("啟動復原只允許具有完整 IndexedDB cache 的帳號離線進入", () => {
  const accounts = completeCachedAccounts([
    { id: "complete", hasCompleteCache: true },
    { id: "partial", hasCompleteCache: false },
    { id: "", hasCompleteCache: true },
    null,
  ]);
  assert.deepEqual(accounts.map((account) => account.id), ["complete"]);
  assert.equal(bootstrapRecoveryAuthState({ offlineAvailable: true }).status, "offline-available");
  assert.equal(bootstrapRecoveryAuthState().status, "error");
});

test("啟動復原依環境提供真實 Google 重試或本機重新啟動文案", () => {
  assert.equal(
    bootstrapRecoveryPrimaryLabel({ supabase: { enabled: true } }),
    "重新嘗試 Google 登入",
  );
  assert.equal(
    bootstrapRecoveryPrimaryLabel({ supabase: { enabled: false } }),
    "重新嘗試啟動",
  );
});

test("登入畫面不會顯示沒有 handler 的假按鈕，離線入口只對完整 cache 開放", () => {
  const unavailable = fakeLoginRoot();
  renderLogin(unavailable, {
    authState: { status: "offline-available" },
    cachedAccounts: [{ id: "partial", hasCompleteCache: false }],
  });
  assert.doesNotMatch(unavailable.markup, /data-auth-google/);
  assert.doesNotMatch(unavailable.markup, /data-auth-offline/);
  assert.match(unavailable.markup, /登入服務尚未準備好/);

  const ready = fakeLoginRoot();
  const onGoogle = () => {};
  const onOffline = () => {};
  renderLogin(ready, {
    authState: { status: "offline-available" },
    cachedAccounts: [{ id: "complete", hasCompleteCache: true }],
    googleLabel: "重新嘗試 Google 登入",
    onGoogle,
    onOffline,
  });
  assert.match(ready.markup, /重新嘗試 Google 登入/);
  assert.match(ready.markup, /data-auth-offline/);
  assert.equal(ready.controls.get("[data-auth-google]").listeners[0].handler, onGoogle);
  assert.equal(ready.controls.get("[data-auth-offline]").listeners[0].handler, onOffline);
});

test("啟動復原鎖會阻止快速連點重複初始化，失敗後仍可安全重試", async () => {
  const lock = createBootstrapRecoveryLock();
  let release;
  let calls = 0;
  const first = lock.run(async () => {
    calls += 1;
    await new Promise((resolve) => { release = resolve; });
    return "ready";
  });
  const duplicate = await lock.run(async () => {
    calls += 1;
  });
  assert.deepEqual(duplicate, { ok: false, reason: "already-running" });
  assert.equal(calls, 1);
  release();
  assert.deepEqual(await first, { ok: true, value: "ready" });

  const failed = await lock.run(async () => {
    throw new Error("temporary failure");
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, "failed");
  assert.equal(lock.pending, false);
  assert.deepEqual(await lock.run(async () => "recovered"), { ok: true, value: "recovered" });
});
