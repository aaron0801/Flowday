import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

import {
  createLocalDatabase,
  localDatabaseName,
} from "../js/data/indexed-db.js";
import {
  ENTITY_TYPES,
  LOCAL_DB_SCHEMA_VERSION,
  UNIFIED_ENTITY_TYPES,
  entityTypesForCloudSchema,
} from "../js/data/schema.js";

globalThis.IDBKeyRange = IDBKeyRange;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", resolve, { once: true });
    transaction.addEventListener("abort", () => reject(transaction.error), { once: true });
    transaction.addEventListener("error", () => reject(transaction.error), { once: true });
  });
}

async function createLegacyV2(appId) {
  const name = localDatabaseName(appId, 2);
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.addEventListener("upgradeneeded", () => {
      const db = request.result;
      db.createObjectStore("accounts", { keyPath: "id" });
      db.createObjectStore("entities", { keyPath: "_key" });
      db.createObjectStore("metadata", { keyPath: "key" });
      db.createObjectStore("outbox", { keyPath: "sequence", autoIncrement: true });
      db.createObjectStore("conflicts", { keyPath: "key" });
      db.createObjectStore("snapshots", { keyPath: "key" });
      db.createObjectStore("migration_journal", { keyPath: "key" });
      db.createObjectStore("trash", { keyPath: "key" });
      db.createObjectStore("drafts", { keyPath: "key" });
    });
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });
  return database;
}

async function seedLegacyV2(database) {
  const transaction = database.transaction(
    [
      "accounts",
      "entities",
      "metadata",
      "outbox",
      "conflicts",
      "migration_journal",
      "drafts",
    ],
    "readwrite",
  );
  transaction.objectStore("accounts").put({
    id: "user-a",
    email: "masked@example.invalid",
    hasCompleteCache: true,
  });
  transaction.objectStore("entities").put({
    _key: "user-a|assignments|assignment-a",
    _accountId: "user-a",
    _entityType: "assignments",
    id: "assignment-a",
    user_id: "user-a",
    title: "不能遺失的作業",
    revision: 3,
    deleted_at: null,
  });
  transaction.objectStore("metadata").put({
    key: "user-a|lastKnownGood",
    accountId: "user-a",
    value: { preserved: true },
  });
  transaction.objectStore("outbox").put({
    sequence: 17,
    accountId: "user-a",
    entityType: "assignments",
    entityId: "assignment-a",
    clientMutationId: "mutation-a",
    status: "pending",
  });
  transaction.objectStore("conflicts").put({
    key: "user-a|conflict:assignments:assignment-a",
    accountId: "user-a",
    entityType: "assignments",
    entityId: "assignment-a",
    resolvedAt: null,
  });
  transaction.objectStore("migration_journal").put({
    key: "user-a|migration:legacy-checksum",
    accountId: "user-a",
    checksum: "legacy-checksum",
    status: "completed",
  });
  transaction.objectStore("drafts").put({
    key: "user-a|assignment-form",
    accountId: "user-a",
    value: { title: "尚未送出的草稿" },
  });
  await transactionDone(transaction);
}

test("Local Schema 3 保留 Schema 2 的 entity、Outbox、Conflict、草稿與復原點", async () => {
  const appId = `schema3-copy-${crypto.randomUUID()}`;
  const legacy = await createLegacyV2(appId);
  await seedLegacyV2(legacy);
  legacy.close();

  const local = await createLocalDatabase({
    indexedDB,
    appId,
    accountId: "user-a",
  });
  assert.equal(LOCAL_DB_SCHEMA_VERSION, 3);
  assert.equal(
    (await local.getEntity("assignments", "assignment-a")).title,
    "不能遺失的作業",
  );
  assert.equal((await local.listOutbox()).length, 1);
  assert.equal((await local.listOutbox())[0].sequence, 17);
  assert.equal((await local.listConflicts()).length, 1);
  assert.deepEqual(await local.getDraft("assignment-form"), {
    title: "尚未送出的草稿",
  });
  assert.deepEqual(await local.getMetadata("lastKnownGood"), {
    preserved: true,
  });
  assert.equal(
    (await local.findMigrationByChecksum("legacy-checksum")).status,
    "completed",
  );
  local.close();

  const source = await requestResult(indexedDB.open(localDatabaseName(appId, 2)));
  const sourceTransaction = source.transaction("entities", "readonly");
  const sourceRows = await requestResult(
    sourceTransaction.objectStore("entities").getAll(),
  );
  await transactionDone(sourceTransaction);
  assert.equal(sourceRows.length, 1, "Schema 2 原始資料庫不可被刪除或清空");
  source.close();
});

test("Local Schema 3 Migration 可重複開啟且不複製 Outbox", async () => {
  const appId = `schema3-idempotent-${crypto.randomUUID()}`;
  const legacy = await createLegacyV2(appId);
  await seedLegacyV2(legacy);
  legacy.close();

  const first = await createLocalDatabase({ indexedDB, appId, accountId: "user-a" });
  assert.equal((await first.listOutbox()).length, 1);
  first.close();
  const second = await createLocalDatabase({ indexedDB, appId, accountId: "user-a" });
  assert.equal((await second.listOutbox()).length, 1);
  second.close();
});

test("Migration journal checksum 以帳號隔離", async () => {
  const appId = `schema3-journal-${crypto.randomUUID()}`;
  const userA = await createLocalDatabase({ indexedDB, appId, accountId: "user-a" });
  const userB = await createLocalDatabase({ indexedDB, appId, accountId: "user-b" });
  await userA.putMigrationJournal({ checksum: "same-payload", status: "completed" });
  await userB.putMigrationJournal({ checksum: "same-payload", status: "completed" });
  assert.equal((await userA.findMigrationByChecksum("same-payload")).accountId, "user-a");
  assert.equal((await userB.findMigrationByChecksum("same-payload")).accountId, "user-b");
  userA.close();
  userB.close();
});

test("Repository 可辨識新舊 Entity，Cloud Schema 1 仍只同步舊型別", () => {
  assert.ok(UNIFIED_ENTITY_TYPES.includes("things"));
  assert.ok(UNIFIED_ENTITY_TYPES.includes("semesters"));
  assert.ok(ENTITY_TYPES.includes("inbox_items"));
  assert.equal(entityTypesForCloudSchema(1).includes("things"), false);
  assert.equal(entityTypesForCloudSchema(2).includes("things"), true);
});
