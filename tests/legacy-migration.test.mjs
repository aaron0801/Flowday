import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import {
  inspectLegacyData,
  migrateLegacyData,
  needsLegacyMigrationDecision,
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

test("建立空白帳號後，舊相容 key 的背景更新不會再次觸發移轉", async () => {
  const storage = memoryStorage({
    "flowday.preferences.v1": JSON.stringify({ displayName: "小海" }),
    "flowday.school-calendar.v1": JSON.stringify({
      eventOverrides: {},
      lastImportAt: "2026-08-01T00:00:00.000Z",
    }),
  });
  const firstInspection = await inspectLegacyData({ storage });
  const decision = {
    decision: "empty",
    checksum: firstInspection.checksum,
    sourceVersion: firstInspection.summary.sourceVersion,
    fingerprintVersion: 2,
    at: "2026-08-01T00:00:00.000Z",
  };
  storage.setItem("flowday.school-calendar.v1", JSON.stringify({
    eventOverrides: {},
    lastImportAt: "2026-08-02T00:00:00.000Z",
  }));
  const refreshedInspection = await inspectLegacyData({ storage });

  assert.equal(refreshedInspection.checksum, firstInspection.checksum);
  assert.equal(needsLegacyMigrationDecision(refreshedInspection, decision), false);
});

test("同一來源版本由新版 App 更新相容資料時不會重跑移轉", async () => {
  const storage = memoryStorage({
    "flowday.preferences.v1": JSON.stringify({ displayName: "小海" }),
    "flowday.school-calendar.v1": JSON.stringify({ eventOverrides: {} }),
  });
  const firstInspection = await inspectLegacyData({ storage });
  storage.setItem("flowday.school-calendar.v1", JSON.stringify({
    eventOverrides: { "new-event": { userStatus: "handled" } },
  }));
  const changedInspection = await inspectLegacyData({ storage });
  assert.notEqual(changedInspection.checksum, firstInspection.checksum);
  assert.equal(needsLegacyMigrationDecision(changedInspection, {
    decision: "merged",
    checksum: firstInspection.checksum,
    fingerprintVersion: 2,
    sourceVersion: firstInspection.summary.sourceVersion,
  }), false);
  assert.equal(needsLegacyMigrationDecision({
    ...changedInspection,
    summary: { ...changedInspection.summary, sourceVersion: "flowday-v0.2.2" },
  }, {
    decision: "merged",
    checksum: firstInspection.checksum,
    fingerprintVersion: 2,
    sourceVersion: firstInspection.summary.sourceVersion,
  }), true);
});

test("尚未處理或選擇稍後時，新一批舊資料仍可再次提示", async () => {
  const inspection = { hasData: true, checksum: "new-checksum" };
  assert.equal(needsLegacyMigrationDecision(inspection, null), true);
  assert.equal(needsLegacyMigrationDecision(inspection, {
    decision: "later",
    checksum: "old-checksum",
  }), true);
  assert.equal(needsLegacyMigrationDecision(inspection, {
    decision: "later",
    checksum: "new-checksum",
  }), false);
});
