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
import { sha256, stableJson } from "../js/data/checksum.js";
import { LOCAL_DB_SCHEMA_VERSION } from "../js/data/schema.js";
import { readFile } from "node:fs/promises";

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
  assert.equal(backup.schemaVersion, LOCAL_DB_SCHEMA_VERSION);
  assert.doesNotMatch(JSON.stringify(backup), /must-not-export|refresh_token/);
  repository.local.close();
});

test("Schema 3 備份摘要計算 canonical 作業、考試與 item blocks", async () => {
  const repository = await repositoryFor("user-schema-3");
  const assignmentId = crypto.randomUUID();
  const examId = crypto.randomUUID();
  await repository.mutateBatch([
    {
      entityType: "things",
      entity: { id: assignmentId, type: "assignment", title: "期末作業", status: "not-started" },
    },
    {
      entityType: "things",
      entity: { id: examId, type: "exam", title: "期末考", status: "planned" },
    },
    {
      entityType: "item_blocks",
      entity: { id: crypto.randomUUID(), thing_id: assignmentId, block_type: "task", content: "完成草稿" },
    },
  ]);
  const inspection = await inspectBackup(await createBackup(repository));
  assert.equal(inspection.valid, true);
  assert.equal(inspection.summary.assignments, 1);
  assert.equal(inspection.summary.exams, 1);
  assert.equal(inspection.summary.things, 2);
  assert.equal(inspection.summary.assignmentBlocks, 1);
  repository.local.close();
});

test("既有 Schema 2 備份仍可通過相容性檢查", async () => {
  const repository = await repositoryFor("user-schema-2");
  const backup = await createBackup(repository);
  backup.schemaVersion = 2;
  const payload = { ...backup };
  delete payload.checksum;
  backup.checksum = await sha256(stableJson(payload));
  assert.equal((await inspectBackup(backup)).valid, true);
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

test("資料管理清楚區分完整性校驗與加密，並顯示待同步數量", async () => {
  const source = await readFile(new URL("../js/views/data-management.js", import.meta.url), "utf8");
  assert.match(source, /完整性校驗碼/);
  assert.doesNotMatch(source, /加密驗證碼/);
  assert.match(source, /本機待同步/);
  assert.match(source, /listOutbox/);
});
