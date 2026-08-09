import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import {
  createLocalDatabase,
  localDatabaseName,
} from "../js/data/indexed-db.js";

globalThis.IDBKeyRange = IDBKeyRange;

function account(id, appId = `test-${crypto.randomUUID()}`) {
  return createLocalDatabase({
    indexedDB,
    appId,
    accountId: id,
    deviceId: crypto.randomUUID(),
  });
}

test("IndexedDB 名稱包含 app id 與 schema 版本", () => {
  assert.equal(localDatabaseName("flowday-staging"), "flowday-staging:flowday-local-v3");
});

test("本機 mutation 以單一 transaction 同時寫入 entity、outbox 與 snapshot", async () => {
  const db = await account("user-a");
  const first = await db.writeMutation({
    entityType: "courses",
    entity: { id: crypto.randomUUID(), user_id: "user-a", name: "家具設計", revision: 0 },
  });
  const second = await db.writeMutation({
    entityType: "courses",
    entity: { ...first, name: "家具設計（二）" },
    baseRevision: 0,
  });
  assert.equal((await db.getEntity("courses", first.id)).name, "家具設計（二）");
  assert.equal((await db.listOutbox()).length, 2);
  assert.equal(second.user_id, "user-a");
  db.close();
});

test("不同帳號共用裝置時資料互相隔離", async () => {
  const appId = `test-isolation-${crypto.randomUUID()}`;
  const userA = await account("user-a", appId);
  const userB = await account("user-b", appId);
  const entityId = crypto.randomUUID();
  await userA.writeMutation({
    entityType: "assignments",
    entity: { id: entityId, user_id: "user-a", title: "A 的作業" },
  });
  await userB.writeMutation({
    entityType: "assignments",
    entity: { id: entityId, user_id: "user-b", title: "B 的作業" },
  });
  assert.equal((await userA.getEntity("assignments", entityId)).title, "A 的作業");
  assert.equal((await userB.getEntity("assignments", entityId)).title, "B 的作業");
  userA.close();
  userB.close();
});

test("拒絕把其他帳號 user_id 寫入目前 namespace", async () => {
  const db = await account("user-a");
  await assert.rejects(
    () => db.writeMutation({
      entityType: "courses",
      entity: { id: crypto.randomUUID(), user_id: "user-b", name: "不應寫入" },
    }),
    /must match the active account/,
  );
  assert.equal((await db.listEntities("courses")).length, 0);
  db.close();
});

test("刪除使用 tombstone 並可從垃圾桶復原", async () => {
  const db = await account("user-a");
  const entity = await db.writeMutation({
    entityType: "assignments",
    entity: { id: crypto.randomUUID(), user_id: "user-a", title: "可復原作業" },
  });
  await db.writeMutation({
    entityType: "assignments",
    entity,
    operation: "delete",
  });
  assert.equal(await db.getEntity("assignments", entity.id), null);
  assert.equal((await db.listTrash()).length, 1);
  await db.restoreEntity("assignments", entity.id);
  assert.equal((await db.getEntity("assignments", entity.id)).deleted_at, null);
  assert.equal((await db.listTrash()).length, 0);
  db.close();
});

test("清除帳號資料包含沒有 accountId index 的 metadata，且不影響其他帳號", async () => {
  const appId = `test-clear-${crypto.randomUUID()}`;
  const userA = await account("user-a", appId);
  const userB = await account("user-b", appId);
  await userA.putAccount({ email: "a@example.com" });
  await userA.putMetadata("lastKnownGood", { private: "A" });
  await userA.writeMutation({
    entityType: "courses",
    entity: { id: crypto.randomUUID(), user_id: "user-a", name: "A 的課程" },
  });
  await userB.putAccount({ email: "b@example.com" });
  await userB.putMetadata("lastKnownGood", { private: "B" });
  await userB.writeMutation({
    entityType: "courses",
    entity: { id: crypto.randomUUID(), user_id: "user-b", name: "B 的課程" },
  });

  await userA.clearAccountData();

  assert.equal(await userA.getAccount(), null);
  assert.equal(await userA.getMetadata("lastKnownGood"), null);
  assert.equal((await userA.listEntities("courses")).length, 0);
  assert.equal((await userA.listOutbox()).length, 0);
  assert.equal((await userB.getMetadata("lastKnownGood")).private, "B");
  assert.equal((await userB.listEntities("courses")).length, 1);
  userA.close();
  userB.close();
});
