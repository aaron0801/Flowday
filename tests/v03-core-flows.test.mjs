import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { installDemoData } from "../js/data/demo-seed.js";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { isWithinQuietHours } from "../js/notifications/service.js";
import { threeWayMerge } from "../js/sync/sync-engine.js";
import {
  needsFirstUseOnboarding,
  readLegacyMigrationDecision,
  saveLegacyMigrationDecision,
} from "../js/views/onboarding.js";

globalThis.IDBKeyRange = IDBKeyRange;

async function setup(label = "v03") {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `${label}-${crypto.randomUUID()}`,
    accountId: "user-a",
  });
  const repository = new FlowdayRepository(local, { accountId: "user-a" });
  await repository.initialize();
  return { local, repository };
}

test("首次使用狀態同時辨識本機完成紀錄與雲端偏好", async () => {
  const { local, repository } = await setup("onboarding");
  const runtime = { local, repository };
  assert.equal(await needsFirstUseOnboarding(runtime), true);
  await repository.mutate("user_preferences", {
    id: crypto.randomUUID(),
    values: { onboardingComplete: true },
  });
  assert.equal(await needsFirstUseOnboarding(runtime), false);
  local.close();
});

test("多筆偏好 hydration 不會因第一筆未完成而重跑 onboarding", async () => {
  const { local, repository } = await setup("onboarding-multiple");
  await repository.mutate("user_preferences", {
    id: crypto.randomUUID(),
    values: { theme: "dark" },
  });
  await repository.mutate("user_preferences", {
    id: crypto.randomUUID(),
    values: { onboardingComplete: true },
  });
  assert.equal(await needsFirstUseOnboarding({ local, repository }), false);
  local.close();
});

test("Migration 決策同時保存到帳號偏好並可恢復本機 marker", async () => {
  const { local, repository } = await setup("migration-decision");
  const runtime = { local, repository };
  const inspection = {
    checksum: "stable-checksum",
    summary: { sourceVersion: "flowday-v0.2.1" },
  };
  const marker = await saveLegacyMigrationDecision(runtime, inspection, "merged");
  assert.equal(marker.fingerprintVersion, 2);
  assert.equal(repository.list("user_preferences")[0]
    .values.legacyMigrationDecisions[inspection.checksum].decision, "merged");
  await local.putMetadata("legacyDecision", null);
  const restored = await readLegacyMigrationDecision(runtime, inspection);
  assert.equal(restored.decision, "merged");
  assert.equal((await local.getMetadata("legacyDecision")).checksum, inspection.checksum);
  local.close();
});

test("重新登入同帳號可由來源版本 marker 恢復已完成 Migration", async () => {
  const { local, repository } = await setup("migration-source-marker");
  const runtime = { local, repository };
  const emptyInspection = {
    checksum: null,
    summary: { sourceVersion: "flowday-v0.2.1" },
  };
  await saveLegacyMigrationDecision(runtime, emptyInspection, "empty");
  await local.putMetadata("legacyDecision", null);
  const laterInspection = {
    checksum: "compatibility-key-created-after-onboarding",
    summary: { sourceVersion: "flowday-v0.2.1" },
  };
  const restored = await readLegacyMigrationDecision(runtime, laterInspection);
  assert.equal(restored.decision, "empty");
  assert.equal(restored.sourceVersion, "flowday-v0.2.1");
  assert.equal((await local.getMetadata("legacyDecision")).decision, "empty");
  local.close();
});

test("示範資料只能明確載入且不會重複加入", async () => {
  const { local, repository } = await setup("demo");
  assert.equal(repository.list("courses").length, 0);
  const result = await installDemoData(repository);
  assert.equal(result.installed, true);
  assert.equal(repository.list("courses").length, 5);
  assert.equal(repository.list("assignments").length, 6);
  assert.ok(repository.list("courses").every((item) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id)));
  const second = await installDemoData(repository);
  assert.equal(second.installed, false);
  assert.equal(repository.list("assignments").length, 6);
  local.close();
});

test("Outbox 保留衝突所需的 base entity", async () => {
  const { local, repository } = await setup("base-entity");
  const id = crypto.randomUUID();
  await repository.mutate("courses", { id, name: "初始課程" });
  await local.removeOutbox((await local.listOutbox())[0].sequence);
  const first = repository.get("courses", id);
  await repository.mutate("courses", { ...first, name: "本機更新" }, {
    baseRevision: first.revision,
  });
  const mutation = (await local.listOutbox())[0];
  assert.equal(mutation.baseEntity.name, "初始課程");
  assert.equal(mutation.payload.name, "本機更新");
  local.close();
});

test("三方合併只自動合併互不衝突的欄位", () => {
  const base = { id: "a", title: "原標題", priority: "normal", revision: 1 };
  const safe = threeWayMerge(
    base,
    { ...base, title: "本機標題" },
    { ...base, priority: "high", revision: 2 },
  );
  assert.equal(safe.canMerge, true);
  assert.equal(safe.merged.title, "本機標題");
  assert.equal(safe.merged.priority, "high");
  const conflict = threeWayMerge(
    base,
    { ...base, title: "本機標題" },
    { ...base, title: "雲端標題", revision: 2 },
  );
  assert.equal(conflict.canMerge, false);
  assert.deepEqual(conflict.conflictingFields, ["title"]);
});

test("勿擾時間支援跨午夜與日間區間", () => {
  const late = new Date(2026, 6, 27, 23, 30);
  const early = new Date(2026, 6, 28, 7, 30);
  const noon = new Date(2026, 6, 28, 12, 0);
  assert.equal(isWithinQuietHours(late, { start: "22:00", end: "08:00" }), true);
  assert.equal(isWithinQuietHours(early, { start: "22:00", end: "08:00" }), true);
  assert.equal(isWithinQuietHours(noon, { start: "22:00", end: "08:00" }), false);
  assert.equal(isWithinQuietHours(noon, { start: "09:00", end: "17:00" }), true);
});
