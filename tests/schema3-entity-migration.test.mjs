import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import {
  inspectSchema3Migration,
  migrateSchema2EntitiesToSchema3,
} from "../js/data/schema3-migration.js";

globalThis.IDBKeyRange = IDBKeyRange;

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const ASSIGNMENT_ID = "22222222-2222-4222-8222-222222222222";
const BLOCK_ID = "33333333-3333-4333-8333-333333333333";

async function setup(label) {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `schema3-entities-${label}-${crypto.randomUUID()}`,
    accountId: ACCOUNT_ID,
  });
  const repository = new FlowdayRepository(local, { accountId: ACCOUNT_ID });
  await repository.initialize();
  return { local, repository };
}

async function seedLegacy(repository, overrides = {}) {
  await repository.mutateBatch([
    {
      entityType: "assignments",
      entity: {
        id: ASSIGNMENT_ID,
        user_id: ACCOUNT_ID,
        title: "家具設計期末模型",
        status: "in-progress",
        priority: "high",
        due_date: "2026-08-05",
        due_time: "23:59",
        has_time: true,
        next_action: BLOCK_ID,
        progress: 30,
        source_type: "parser",
        original_announcement: "老師公告原文",
        parser_version: "2.0.0",
        parser_metadata: { warnings: [] },
        ...overrides,
      },
    },
    {
      entityType: "assignment_blocks",
      entity: {
        id: BLOCK_ID,
        user_id: ACCOUNT_ID,
        assignment_id: ASSIGNMENT_ID,
        block_type: "task",
        content: "模型上色",
        completed: false,
        sort_order: 0,
      },
    },
  ]);
}

test("Schema 2 作業與區塊以相同 UUID 遷移到統一事情模型", async () => {
  const { local, repository } = await setup("stable-id");
  await seedLegacy(repository);
  const result = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(result.ok, true);
  assert.equal(result.verification.missingThings.length, 0);
  assert.equal(repository.get("things", ASSIGNMENT_ID).id, ASSIGNMENT_ID);
  assert.equal(repository.get("things", ASSIGNMENT_ID).legacy_source_id, ASSIGNMENT_ID);
  assert.equal(
    repository.get("things", ASSIGNMENT_ID).legacy_payload.next_action,
    BLOCK_ID,
  );
  assert.equal(
    repository.get("assignment_details", ASSIGNMENT_ID).thing_id,
    ASSIGNMENT_ID,
  );
  assert.equal(repository.get("item_blocks", BLOCK_ID).id, BLOCK_ID);
  assert.equal(repository.get("item_blocks", BLOCK_ID).thing_id, ASSIGNMENT_ID);
  local.close();
});

test("Schema 3 Entity Migration 重複執行不建立第二份資料或 Outbox", async () => {
  const { local, repository } = await setup("idempotent");
  await seedLegacy(repository);
  const first = await migrateSchema2EntitiesToSchema3({ repository });
  const outboxAfterFirst = await local.listOutbox();
  const second = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(first.migrated, true);
  assert.equal(second.reason, "duplicate");
  assert.equal(repository.list("things").length, 1);
  assert.equal(repository.list("assignment_details").length, 1);
  assert.equal(repository.list("item_blocks").length, 1);
  assert.equal((await local.listOutbox()).length, outboxAfterFirst.length);
  local.close();
});

test("已刪除資料保留 Tombstone，不會在改版後重新出現", async () => {
  const { local, repository } = await setup("tombstone");
  await seedLegacy(repository);
  await repository.remove("assignment_blocks", BLOCK_ID);
  await repository.remove("assignments", ASSIGNMENT_ID);
  const result = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(result.ok, true);
  assert.equal(repository.get("things", ASSIGNMENT_ID), null);
  assert.ok(repository.get("things", ASSIGNMENT_ID, { includeDeleted: true }).deleted_at);
  assert.ok(repository.get("item_blocks", BLOCK_ID, { includeDeleted: true }).deleted_at);
  local.close();
});

test("不合法日期保留舊資料並列入問題，不虛構新日期", async () => {
  const { local, repository } = await setup("invalid-date");
  await seedLegacy(repository, {
    due_date: "2026-02-30",
    due_time: null,
    has_time: false,
  });
  const inspection = await inspectSchema3Migration({
    localDatabase: local,
    accountId: ACCOUNT_ID,
  });
  assert.equal(inspection.issues[0].code, "invalid-assignment");
  assert.match(inspection.issues[0].reason, /due_date/);
  const result = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "source-issues");
  assert.equal(result.journal, undefined);
  assert.equal(repository.get("things", ASSIGNMENT_ID), null);
  assert.equal(repository.get("assignments", ASSIGNMENT_ID).due_date, "2026-02-30");
  assert.equal(
    (await local.findMigrationByChecksum(result.inspection.checksum)).status,
    "completed-with-issues",
  );
  local.close();
});

test("無法遷移的父作業不會產生孤立的正式區塊", async () => {
  const { local, repository } = await setup("invalid-parent-block");
  await seedLegacy(repository, {
    due_date: "2026-02-30",
    due_time: null,
    has_time: false,
  });

  const inspection = await inspectSchema3Migration({
    localDatabase: local,
    accountId: ACCOUNT_ID,
  });

  assert.ok(inspection.issues.some((issue) => (
    issue.code === "invalid-assignment" && issue.entityId === ASSIGNMENT_ID
  )));
  assert.ok(inspection.issues.some((issue) => (
    issue.code === "missing-assignment" && issue.entityId === BLOCK_ID
  )));
  assert.equal(
    inspection.mutations.some((mutation) => (
      mutation.entityType === "item_blocks" && mutation.entity.id === BLOCK_ID
    )),
    false,
  );

  const result = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(result.ok, false);
  assert.equal(repository.get("item_blocks", BLOCK_ID), null);
  assert.ok(repository.get("assignment_blocks", BLOCK_ID));
  local.close();
});

test("既有 canonical 內容與 legacy 來源不一致時 Migration 不會誤報成功", async () => {
  const { local, repository } = await setup("content-mismatch");
  await seedLegacy(repository);
  const first = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(first.ok, true);
  const thing = repository.get("things", ASSIGNMENT_ID);
  await repository.mutate("things", { ...thing, title: "被錯誤覆寫的標題" }, {
    baseRevision: thing.revision,
  });
  const inspection = await inspectSchema3Migration({
    localDatabase: local,
    accountId: ACCOUNT_ID,
  });
  const verification = await import("../js/data/schema3-migration.js")
    .then(({ verifySchema3Migration }) => verifySchema3Migration({ localDatabase: local, inspection }));
  assert.equal(verification.ok, false);
  assert.deepEqual(verification.assignmentMismatches[0].fields, ["title"]);
  local.close();
});

test("Migration 前建立 lastKnownGood 並記錄數量與 checksum", async () => {
  const { local, repository } = await setup("journal");
  await seedLegacy(repository);
  const result = await migrateSchema2EntitiesToSchema3({ repository });
  const snapshot = await local.getMetadata("lastKnownGood");
  assert.equal(snapshot.reason, "before-local-schema3-entity-migration");
  assert.equal(result.journal.sourceCounts.assignments, 1);
  assert.equal(result.journal.targetCounts.things, 1);
  assert.equal(result.journal.checksum.length, 64);
  local.close();
});

test("既有 lastKnownGood 不會被 Schema 3 Migration 覆蓋", async () => {
  const { local, repository } = await setup("preserve-recovery");
  await seedLegacy(repository);
  await local.putMetadata("lastKnownGood", {
    reason: "before-user-import",
    snapshot: { courses: [{ id: "important" }] },
  });
  const result = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(result.ok, true);
  assert.deepEqual(await local.getMetadata("lastKnownGood"), {
    reason: "before-user-import",
    snapshot: { courses: [{ id: "important" }] },
  });
  assert.ok(await local.getMetadata(result.journal.recoveryMetadataId));
  local.close();
});

test("中斷後可從 running journal 冪等續跑，且不重建已有的 Thing", async () => {
  const { local, repository } = await setup("resume-running");
  await seedLegacy(repository);
  const inspection = await inspectSchema3Migration({
    localDatabase: local,
    accountId: ACCOUNT_ID,
  });
  const thingMutation = inspection.mutations.find((item) => item.entityType === "things");
  await repository.mutateBatch([thingMutation]);
  await local.putMigrationJournal({
    checksum: inspection.checksum,
    migrationId: inspection.migrationId,
    status: "running",
  });
  const beforeThingOutbox = (await local.listOutbox())
    .filter((item) => item.entityType === "things").length;

  const result = await migrateSchema2EntitiesToSchema3({ repository });

  assert.equal(result.ok, true);
  assert.equal(result.journal.status, "completed");
  assert.equal(repository.list("things").length, 1);
  assert.equal(repository.list("assignment_details").length, 1);
  assert.equal(repository.list("item_blocks").length, 1);
  assert.equal(
    (await local.listOutbox()).filter((item) => item.entityType === "things").length,
    beforeThingOutbox,
  );
  local.close();
});

test("completed journal 仍會重新驗證，不會把缺漏的正式資料誤報成功", async () => {
  const { local, repository } = await setup("verify-completed");
  await seedLegacy(repository);
  const first = await migrateSchema2EntitiesToSchema3({ repository });
  assert.equal(first.ok, true);
  await local.permanentlyDelete("things", ASSIGNMENT_ID);

  const second = await migrateSchema2EntitiesToSchema3({ repository });

  assert.equal(second.ok, false);
  assert.equal(second.reason, "verification-failed");
  assert.deepEqual(second.verification.missingThings, [ASSIGNMENT_ID]);
  assert.equal(
    (await local.findMigrationByChecksum(first.inspection.checksum)).status,
    "failed",
  );
  local.close();
});
