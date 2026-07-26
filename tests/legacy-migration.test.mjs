import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import {
  inspectLegacyData,
  migrateLegacyData,
} from "../js/data/legacy-migration.js";

globalThis.IDBKeyRange = IDBKeyRange;

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

async function setup() {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `migration-${crypto.randomUUID()}`,
    accountId: "user-a",
  });
  const repository = new FlowdayRepository(local, { accountId: "user-a" });
  await repository.initialize();
  return { local, repository };
}

test("舊版資料盤點使用真實 v0.2.1 key 且不虛構課程或作業", async () => {
  const storage = memoryStorage({
    "flowday.preferences.v1": JSON.stringify({ displayName: "小海", theme: "dark" }),
    "flowday.school-calendar.v1": JSON.stringify({
      eventOverrides: { "school-event-1": { userStatus: "handled", isHidden: false } },
    }),
  });
  const inspection = await inspectLegacyData({ storage });
  assert.equal(inspection.summary.courseCount, 0);
  assert.equal(inspection.summary.assignmentCount, 0);
  assert.equal(inspection.summary.schoolStateCount, 1);
  assert.match(inspection.summary.note, /未將課程與作業保存/);
});

test("同一批舊資料依 checksum 只遷移一次", async () => {
  const { local, repository } = await setup();
  const storage = memoryStorage({
    "flowday.preferences.v1": JSON.stringify({ displayName: "小海" }),
  });
  const inspection = await inspectLegacyData({ storage });
  const first = await migrateLegacyData({ repository, localDatabase: local, inspection });
  const second = await migrateLegacyData({ repository, localDatabase: local, inspection });
  assert.equal(first.imported, true);
  assert.equal(second.reason, "duplicate");
  assert.equal(repository.list("user_preferences").length, 1);
  local.close();
});
