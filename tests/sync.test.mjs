import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { SyncEngine, cloudPayload, nextRetry } from "../js/sync/sync-engine.js";
import { SyncCoordinator } from "../js/sync/sync-coordinator.js";
import {
  databaseStatusLabel,
  networkStatusLabel,
  realtimeStatusMessage,
  syncStatusLabel,
} from "../js/sync/sync-presentation.js";

globalThis.IDBKeyRange = IDBKeyRange;

async function setup(rpc, { cloudSchemaVersion } = {}) {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `sync-${crypto.randomUUID()}`,
    accountId: "user-a",
  });
  const repository = new FlowdayRepository(local, { accountId: "user-a" });
  await repository.initialize();
  const client = {
    rpc,
    from: () => ({
      select: () => ({
        eq: async () => ({ data: [], error: null }),
      }),
    }),
  };
  const sync = new SyncEngine({
    client,
    repository,
    localDatabase: local,
    accountId: "user-a",
    isOnline: () => true,
    ...(cloudSchemaVersion ? { cloudSchemaVersion } : {}),
  });
  repository.syncEngine = sync;
  return { local, repository, sync };
}

test("Outbox 成功套用後移除並記錄最後同步", async () => {
  const { local, repository, sync } = await setup(async () => ({
    data: { status: "applied", entity: { revision: 1 } },
    error: null,
  }));
  await repository.mutate("courses", { id: crypto.randomUUID(), name: "家具設計" });
  assert.equal((await local.listOutbox()).length, 1);
  assert.equal((await sync.sync("test")).ok, true);
  assert.equal((await local.listOutbox()).length, 0);
  assert.ok((await local.getMetadata("lastSuccessfulSync")).at);
  local.close();
});

test("server revision 不一致時保留本機資料並建立 conflict", async () => {
  const { local, repository, sync } = await setup(async () => ({
    data: {
      status: "conflict",
      server_revision: 3,
      server_entity: { id: "course-a", name: "雲端名稱", revision: 3 },
    },
    error: null,
  }));
  const entity = await repository.mutate("courses", { id: "course-a", name: "本機名稱" });
  const result = await sync.sync("test");
  assert.equal(result.conflicts, 1);
  assert.equal(repository.get("courses", entity.id).name, "本機名稱");
  assert.equal((await local.listConflicts()).length, 1);
  assert.equal((await local.listOutbox())[0].status, "conflict");
  local.close();
});

test("等價的 server echo 只更新 revision，不建立 0 欄位衝突", async () => {
  let rpcCalls = 0;
  const { local, repository, sync } = await setup(async (_name, parameters) => {
    rpcCalls += 1;
    return {
      data: {
        status: "conflict",
        server_revision: 4,
        server_entity: {
          ...parameters.payload,
          id: parameters.entity_id,
          user_id: "user-a",
          revision: 4,
          created_at: "2026-08-01T00:00:00.000Z",
          updated_at: "2026-08-10T00:00:00.000Z",
          client_mutation_id: crypto.randomUUID(),
        },
      },
      error: null,
    };
  });
  await repository.mutate("courses", { id: "course-echo", name: "視覺設計" });

  const result = await sync.sync("server-echo");

  assert.equal(result.ok, true);
  assert.equal(result.conflicts, 0);
  assert.equal(rpcCalls, 1);
  assert.equal((await local.listOutbox()).length, 0);
  assert.equal((await local.listConflicts()).length, 0);
  assert.equal(repository.get("courses", "course-echo").revision, 4);
  local.close();
});

test("舊的等價回音衝突不會覆蓋同一筆資料後續的本機修改", async () => {
  const { local, repository, sync } = await setup(async () => ({ data: null, error: null }));
  const base = {
    id: "course-echo-following",
    user_id: "user-a",
    name: "原課程",
    room: "T0101",
    revision: 1,
    created_at: "2026-08-01T00:00:00.000Z",
    updated_at: "2026-08-01T00:00:00.000Z",
  };
  await repository.applyRemoteRows("courses", [base]);
  const firstLocal = await repository.mutate("courses", {
    ...repository.get("courses", base.id),
    name: "本機新名稱",
  });
  const firstMutation = (await local.listOutbox())[0];
  await repository.mutate("courses", {
    ...firstLocal,
    room: "T0202",
  });
  const followingMutation = (await local.listOutbox())[1];
  const serverEcho = {
    ...firstLocal,
    user_id: "user-a",
    revision: 2,
    updated_at: "2026-08-10T00:00:00.000Z",
  };
  await local.updateOutbox(firstMutation.sequence, { status: "conflict" });
  await local.putConflict({
    entityType: "courses",
    entityId: base.id,
    baseRevision: 1,
    baseEntity: base,
    localEntity: firstLocal,
    serverEntity: serverEcho,
    serverRevision: 2,
    mutationSequence: firstMutation.sequence,
  });

  assert.equal(await sync.resolveEquivalentConflicts(), 1);

  const remaining = await local.listOutbox();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].sequence, followingMutation.sequence);
  assert.equal(remaining[0].baseRevision, 2);
  assert.equal(remaining[0].payload.room, "T0202");
  assert.equal(repository.get("courses", base.id).room, "T0202");
  assert.equal((await local.listConflicts()).length, 0);
  await sync.stop();
  local.close();
});

test("不同欄位的本機與雲端修改會自動三方合併", async () => {
  let rpcCalls = 0;
  let server = {
    id: "course-merge",
    user_id: "user-a",
    name: "原課程",
    room: "T0101",
    revision: 1,
    created_at: "2026-08-01T00:00:00.000Z",
    updated_at: "2026-08-01T00:00:00.000Z",
    deleted_at: null,
    client_mutation_id: crypto.randomUUID(),
    last_modified_device_id: null,
  };
  const { local, repository, sync } = await setup(async (_name, parameters) => {
    rpcCalls += 1;
    if (rpcCalls === 1) {
      server = { ...server, room: "T0202", revision: 2 };
      return {
        data: { status: "conflict", server_revision: 2, server_entity: server },
        error: null,
      };
    }
    server = {
      ...server,
      ...parameters.payload,
      revision: 3,
      client_mutation_id: parameters.client_mutation_id,
    };
    return { data: { status: "applied", entity: server }, error: null };
  });
  await repository.applyRemoteRows("courses", [server]);
  await repository.mutate("courses", { ...repository.get("courses", server.id), name: "本機新名稱" });

  const result = await sync.sync("three-way-merge");

  assert.equal(result.conflicts, 0);
  assert.equal(rpcCalls, 2);
  assert.equal(repository.get("courses", server.id).name, "本機新名稱");
  assert.equal(repository.get("courses", server.id).room, "T0202");
  assert.equal((await local.listConflicts()).length, 0);
  local.close();
});

test("離線時不丟棄 Outbox", async () => {
  const { local, repository, sync } = await setup(async () => {
    throw new Error("should not call");
  });
  sync.isOnline = () => false;
  await repository.mutate("courses", { id: crypto.randomUUID(), name: "離線課程" });
  assert.equal((await sync.sync()).offline, true);
  assert.equal((await local.listOutbox()).length, 1);
  local.close();
});

test("中斷在 sending 的 mutation 啟動後會以相同 operation id 安全重試", async () => {
  const mutationIds = [];
  const { local, repository, sync } = await setup(async (_name, parameters) => {
    mutationIds.push(parameters.client_mutation_id);
    return {
      data: {
        status: "applied",
        entity: {
          ...parameters.payload,
          id: parameters.entity_id,
          user_id: "user-a",
          revision: 1,
        },
      },
      error: null,
    };
  });
  await repository.mutate("courses", { id: "course-recover", name: "復原測試" });
  const mutation = (await local.listOutbox())[0];
  await local.updateOutbox(mutation.sequence, { status: "sending" });

  const result = await sync.sync("restart");

  assert.equal(result.ok, true);
  assert.deepEqual(mutationIds, [mutation.clientMutationId]);
  assert.equal((await local.listOutbox()).length, 0);
  local.close();
});

test("尚待同步的本機 entity 不會被 pull 的較新 remote row 覆蓋", async () => {
  const { local, repository, sync } = await setup(async () => ({ data: null, error: null }));
  const localEntity = await repository.mutate("courses", {
    id: "course-protected",
    name: "尚未同步的本機名稱",
    revision: 1,
  });
  sync.client.from = () => ({
    select() { return this; },
    eq: async () => ({
      data: [{
        ...localEntity,
        name: "較新的雲端名稱",
        revision: 2,
      }],
      error: null,
    }),
  });

  await sync.pullAll();

  assert.equal(repository.get("courses", localEntity.id).name, "尚未同步的本機名稱");
  await sync.stop();
  local.close();
});

test("只更新 server metadata 不重繪 View，語意內容改變才通知 Repository", async () => {
  const { local, repository, sync } = await setup(async () => ({ data: null, error: null }));
  let notifications = 0;
  repository.subscribe((_snapshot, action) => {
    if (action === "remote") notifications += 1;
  });
  const original = {
    id: "course-notify",
    user_id: "user-a",
    name: "品牌設計",
    revision: 1,
    updated_at: "2026-08-01T00:00:00.000Z",
  };
  await repository.applyRemoteRows("courses", [original]);
  const stored = repository.get("courses", original.id, { includeDeleted: true });
  await repository.applyRemoteRows("courses", [{
    ...stored,
    revision: 2,
    updated_at: "2026-08-02T00:00:00.000Z",
  }]);
  const metadataUpdated = repository.get("courses", original.id, { includeDeleted: true });
  await repository.applyRemoteRows("courses", [{
    ...metadataUpdated,
    name: "品牌識別設計",
    revision: 3,
    updated_at: "2026-08-03T00:00:00.000Z",
  }]);

  assert.equal(notifications, 2);
  assert.equal(repository.get("courses", original.id).revision, 3);
  await sync.stop();
  local.close();
});

test("雲端 payload 不包含本機 namespace 欄位或 user_id", () => {
  assert.deepEqual(
    cloudPayload({ id: "a", user_id: "user-a", _key: "private", title: "作業" }),
    { id: "a", title: "作業" },
  );
  assert.ok(new Date(nextRetry(0)).getTime() > Date.now());
});

test("Cloud Schema 1 不會丟棄或誤送 Schema 2 Entity", async () => {
  let rpcCalls = 0;
  const { local, repository, sync } = await setup(async () => {
    rpcCalls += 1;
    return { data: null, error: null };
  }, { cloudSchemaVersion: 1 });
  await repository.mutate("things", {
    id: crypto.randomUUID(),
    title: "等待 Cloud Schema 2 的事情",
  });
  await sync.flushOutbox();
  assert.equal(rpcCalls, 0);
  assert.equal((await local.listOutbox()).length, 1);
  assert.equal((await local.listOutbox())[0].status, "pending");
  local.close();
});

test("Cloud Schema 1 尚有不支援的 Outbox 時不得顯示已同步", async () => {
  const { local, repository, sync } = await setup(async () => ({
    data: { status: "applied", entity: { revision: 1 } },
    error: null,
  }), { cloudSchemaVersion: 1 });
  await repository.mutate("things", {
    id: crypto.randomUUID(),
    type: "assignment",
    title: "等待 Cloud Schema 2",
  });

  const result = await sync.sync("schema-gate-test");

  assert.equal(result.ok, true);
  assert.equal(result.fullySynced, false);
  assert.equal(result.pending, 1);
  assert.equal(sync.state().status, "waiting-sync");
  assert.equal(sync.state().pendingOutbox, 1);
  assert.equal((await local.listOutbox()).length, 1);
  local.close();
});

test("Cloud Schema 2 使用 v2 原子 Mutation RPC", async () => {
  const rpcNames = [];
  const { local, repository } = await setup(async () => ({
    data: null,
    error: null,
  }));
  const sync = new SyncEngine({
    client: {
      async rpc(name) {
        rpcNames.push(name);
        return {
          data: { status: "applied", entity: { revision: 1 } },
          error: null,
        };
      },
      from: () => ({
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
      }),
    },
    repository,
    localDatabase: local,
    accountId: "user-a",
    cloudSchemaVersion: 2,
  });
  repository.syncEngine = sync;
  await repository.mutate("things", {
    id: crypto.randomUUID(),
    title: "可同步的統一事情",
  });
  await sync.flushOutbox();
  assert.deepEqual(rpcNames, ["apply_entity_mutation_v2"]);
  assert.equal((await local.listOutbox()).length, 0);
  local.close();
});

test("停止 SyncEngine 後不再排程、同步或啟動 Realtime", async () => {
  let channelCalls = 0;
  const { local, repository, sync } = await setup(async () => ({
    data: { status: "applied", entity: { revision: 1 } },
    error: null,
  }));
  sync.client.channel = () => {
    channelCalls += 1;
    return {
      on() { return this; },
      subscribe() { return this; },
    };
  };

  await sync.stop();
  sync.schedule("stopped");
  sync.startRealtime();
  const result = await sync.sync("stopped");
  await repository.mutate("courses", { id: crypto.randomUUID(), name: "停止後本機操作" });

  assert.deepEqual(result, { ok: false, stopped: true });
  assert.equal(channelCalls, 0);
  assert.equal(sync.timer, null);
  assert.equal((await local.listOutbox()).length, 1);
  local.close();
});

test("Realtime 中斷只降級即時更新，不覆蓋一般同步狀態", async () => {
  const { local, sync } = await setup(async () => ({ data: null, error: null }));
  let subscriptionCallback;
  sync.status = "synced";
  sync.client.channel = () => ({
    on() { return this; },
    subscribe(callback) {
      subscriptionCallback = callback;
      return this;
    },
  });
  sync.startRealtime();
  subscriptionCallback("CHANNEL_ERROR", new Error("socket unavailable"));

  assert.equal(sync.state().status, "synced");
  assert.equal(sync.state().realtimeStatus, "unavailable");
  assert.match(sync.state().realtimeError, /socket unavailable/);
  await sync.stop();
  local.close();
});

test("Realtime 非預期關閉會排程降級同步與單一路徑重連", async () => {
  const { local, sync } = await setup(async () => ({ data: null, error: null }));
  let subscriptionCallback;
  sync.client.channel = () => ({
    on() { return this; },
    subscribe(callback) {
      subscriptionCallback = callback;
      return this;
    },
  });
  sync.startRealtime();
  subscriptionCallback("CLOSED");

  assert.equal(sync.state().realtimeStatus, "disconnected");
  assert.ok(sync.timer);
  assert.ok(sync.realtimeTimer);
  await sync.stop();
  local.close();
});

test("SyncCoordinator 只綁定一次 lifecycle listener 並可完整解除", async () => {
  const windowTarget = new EventTarget();
  const documentTarget = new EventTarget();
  documentTarget.visibilityState = "visible";
  const calls = [];
  const syncEngine = {
    state() { return { lastSuccessfulSync: null }; },
    startRealtime() { calls.push("realtime"); },
    restartRealtime() { calls.push("restart-realtime"); },
    schedule(reason) { calls.push(reason); },
    sync(reason) { calls.push(reason); return Promise.resolve({ ok: true }); },
  };
  const coordinator = new SyncCoordinator({
    syncEngine,
    windowTarget,
    documentTarget,
    intervalMs: 60_000,
  });

  assert.equal(coordinator.start(), true);
  assert.equal(coordinator.start(), false);
  windowTarget.dispatchEvent(new Event("online"));
  documentTarget.dispatchEvent(new Event("visibilitychange"));
  assert.equal(coordinator.stop(), true);
  windowTarget.dispatchEvent(new Event("online"));

  assert.deepEqual(calls, [
    "realtime",
    "coordinator-start",
    "restart-realtime",
    "online",
    "foreground",
  ]);
});

test("session restore 已同步後啟動 Coordinator 不會立即重複 pull/push", () => {
  const calls = [];
  const syncEngine = {
    state() { return { lastSuccessfulSync: "2026-08-22T00:00:00.000Z" }; },
    startRealtime() { calls.push("realtime"); },
    schedule(reason) { calls.push(reason); },
  };
  const coordinator = new SyncCoordinator({
    syncEngine,
    windowTarget: new EventTarget(),
    documentTarget: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    intervalMs: 60_000,
  });
  coordinator.start();
  coordinator.stop();
  assert.deepEqual(calls, ["realtime"]);
});

test("一般同步、網路、資料庫與 Realtime 狀態使用分離且可理解的文案", () => {
  assert.equal(syncStatusLabel("synced"), "已同步");
  assert.equal(networkStatusLabel("offline"), "離線");
  assert.equal(databaseStatusLabel("available"), "可使用");
  const message = realtimeStatusMessage("unavailable");
  assert.match(message, /即時更新暫時無法連線/);
  assert.match(message, /資料仍安全保存在此裝置/);
  assert.match(message, /一般同步會繼續運作/);
  assert.doesNotMatch(message, /realtime-unavailable|CHANNEL_ERROR/);
});
