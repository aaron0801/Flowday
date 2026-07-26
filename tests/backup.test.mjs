import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import {
  createBackup,
  importBackup,
  inspectBackup,
  restoreBeforeImport,
} from "../js/data/backup.js";

globalThis.IDBKeyRange = IDBKeyRange;

async function repositoryFor(accountId) {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `backup-${crypto.randomUUID()}`,
    accountId,
  });
  const repository = new FlowdayRepository(local, { accountId });
  await repository.initialize();
  return repository;
}

test("備份 checksum 可驗證且不包含 OAuth token 或 session", async () => {
  const repository = await repositoryFor("user-a");
  await repository.mutate("profiles", {
    id: crypto.randomUUID(),
    email_hint: "a***@example.com",
    access_token: "must-not-export",
  });
  const backup = await createBackup(repository);
  const inspection = await inspectBackup(backup);
  assert.equal(inspection.valid, true);
  assert.doesNotMatch(JSON.stringify(backup), /must-not-export|refresh_token/);
  repository.local.close();
});

test("備份內容被修改後 checksum 失敗", async () => {
  const repository = await repositoryFor("user-a");
  const backup = await createBackup(repository);
  backup.entities.courses.push({ id: "tampered" });
  assert.equal((await inspectBackup(backup)).valid, false);
  repository.local.close();
});

test("匯入前建立復原點並可合併資料", async () => {
  const source = await repositoryFor("user-a");
  await source.mutate("courses", { id: crypto.randomUUID(), name: "英文" });
  const inspection = await inspectBackup(await createBackup(source));
  const target = await repositoryFor("user-b");
  const result = await importBackup(target, inspection, { mode: "merge" });
  assert.equal(result.importedCount, 1);
  assert.equal(target.list("courses")[0].user_id, "user-b");
  assert.ok(await target.local.getMetadata("lastKnownGood"));
  source.local.close();
  target.local.close();
});

test("覆蓋匯入會建立 tombstone，且可從匯入前復原點回復", async () => {
  const source = await repositoryFor("user-a");
  await source.mutate("courses", { id: crypto.randomUUID(), name: "備份課程" });
  const inspection = await inspectBackup(await createBackup(source));
  const target = await repositoryFor("user-b");
  const localOnly = await target.mutate("courses", {
    id: crypto.randomUUID(),
    name: "原本課程",
  });

  await importBackup(target, inspection, { mode: "replace" });
  assert.equal(target.get("courses", localOnly.id), null);
  assert.equal(target.list("courses").some((item) => item.name === "備份課程"), true);

  const restored = await restoreBeforeImport(target);
  assert.equal(restored.ok, true);
  assert.equal(target.list("courses").some((item) => item.name === "原本課程"), true);
  source.local.close();
  target.local.close();
});
