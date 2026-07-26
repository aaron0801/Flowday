import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { SyncEngine, cloudPayload, nextRetry } from "../js/sync/sync-engine.js";

globalThis.IDBKeyRange = IDBKeyRange;

async function setup(rpc) {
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

test("雲端 payload 不包含本機 namespace 欄位或 user_id", () => {
  assert.deepEqual(
    cloudPayload({ id: "a", user_id: "user-a", _key: "private", title: "作業" }),
    { id: "a", title: "作業" },
  );
  assert.ok(new Date(nextRetry(0)).getTime() > Date.now());
});
