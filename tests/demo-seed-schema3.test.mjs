import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

import { parseCommandQuery, selectCommandResults } from "../js/command-center/query.js";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { installFirstUseDemoData } from "../js/views/onboarding.js";

globalThis.IDBKeyRange = IDBKeyRange;

async function setup() {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `demo-schema3-${crypto.randomUUID()}`,
    accountId: "local-preview",
  });
  const repository = new FlowdayRepository(local, { accountId: "local-preview" });
  await repository.initialize();
  let projectedSnapshot = null;
  const runtime = {
    local,
    repository,
    schema3Migration: null,
    legacyProjection: {
      project(snapshot) {
        projectedSnapshot = snapshot;
      },
    },
  };
  return {
    local,
    repository,
    runtime,
    projectedSnapshot: () => projectedSnapshot,
  };
}

test("首次載入 Demo Seed 後同一工作階段立即建立 Schema 3 canonical entities", async () => {
  const {
    local,
    repository,
    runtime,
    projectedSnapshot,
  } = await setup();

  const result = await installFirstUseDemoData(runtime);

  assert.equal(result.seed.installed, true);
  assert.equal(result.migration.ok, true);
  assert.equal(result.migration.migrated, true);
  assert.equal(runtime.schema3Migration.ok, true);
  assert.equal(
    repository.list("things").filter((thing) => thing.type === "assignment").length,
    repository.list("assignments").length,
  );
  assert.equal(
    repository.list("item_blocks").length,
    repository.list("assignment_blocks").length,
  );
  assert.equal(projectedSnapshot()?.things?.length, repository.list("things").length);

  const search = selectCommandResults(
    repository.list("things"),
    parseCommandQuery("作業"),
    { includeTerminal: true },
  );
  assert.ok(search.items.length > 0, "Demo 作業應在同一 session 可由 Command Center 搜尋");
  local.close();
});

test("Demo Seed 後重試 canonical migration 不重複建立資料或 Outbox", async () => {
  const { local, repository, runtime } = await setup();
  await installFirstUseDemoData(runtime);
  const counts = {
    things: repository.list("things", { includeDeleted: true }).length,
    details: repository.list("assignment_details", { includeDeleted: true }).length,
    blocks: repository.list("item_blocks", { includeDeleted: true }).length,
    outbox: (await local.listOutbox()).length,
  };

  const retry = await installFirstUseDemoData(runtime);

  assert.equal(retry.seed.installed, false);
  assert.equal(retry.seed.reason, "account-not-empty");
  assert.equal(retry.migration.ok, true);
  assert.equal(retry.migration.migrated, false);
  assert.equal(retry.migration.reason, "duplicate");
  assert.equal(repository.list("things", { includeDeleted: true }).length, counts.things);
  assert.equal(
    repository.list("assignment_details", { includeDeleted: true }).length,
    counts.details,
  );
  assert.equal(repository.list("item_blocks", { includeDeleted: true }).length, counts.blocks);
  assert.equal((await local.listOutbox()).length, counts.outbox);
  local.close();
});
