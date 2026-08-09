import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { ENVIRONMENTS } from "../js/config/environments.js";

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => storage.get(String(key)) ?? null,
    setItem: (key, value) => storage.set(String(key), String(value)),
    removeItem: (key) => storage.delete(String(key)),
    clear: () => storage.clear(),
  },
});

const {
  initializeFlowdayRuntime,
} = await import("../js/platform/runtime.js");
const {
  listTrash,
  permanentlyDeleteTrashItem,
  restoreTrashItem,
} = await import("../js/data/trash-service.js");

async function runtimeFor(label) {
  return initializeFlowdayRuntime({
    config: {
      ...ENVIRONMENTS.local,
      appId: `trash-schema3-${label}-${crypto.randomUUID()}`,
    },
  });
}

test("Schema 3 作業從垃圾桶復原時一併復原 detail、block 與 link", async () => {
  const runtime = await runtimeFor("restore");
  const thingId = crypto.randomUUID();
  const detailId = crypto.randomUUID();
  const blockId = crypto.randomUUID();
  const linkId = crypto.randomUUID();
  await runtime.repository.mutateBatch([
    { entityType: "things", entity: { id: thingId, type: "assignment", title: "期末作業", status: "not-started" } },
    { entityType: "assignment_details", entity: { id: detailId, thing_id: thingId } },
    { entityType: "item_blocks", entity: { id: blockId, thing_id: thingId, block_type: "task", content: "完成草稿" } },
    { entityType: "item_links", entity: { id: linkId, thing_id: thingId, label: "Moodle", url: "https://example.edu" } },
  ]);
  await runtime.repository.remove("assignment_details", detailId);
  await runtime.repository.remove("item_blocks", blockId);
  await runtime.repository.remove("item_links", linkId);
  await runtime.repository.remove("things", thingId);

  const trash = await listTrash();
  const parent = trash.find((item) => item.entityType === "things" && item.entityId === thingId);
  assert.equal(parent.typeLabel, "作業");
  assert.equal(parent.title, "期末作業");
  assert.equal(trash.find((item) => item.entityId === blockId).hiddenByParent, true);

  assert.equal(await restoreTrashItem("things", thingId), true);
  assert.ok(runtime.repository.get("things", thingId));
  assert.ok(runtime.repository.get("assignment_details", detailId));
  assert.ok(runtime.repository.get("item_blocks", blockId));
  assert.ok(runtime.repository.get("item_links", linkId));
  runtime.local.close();
});

test("本機永久刪除 canonical parent 時先清除其已刪除 children", async () => {
  const runtime = await runtimeFor("purge");
  const thingId = crypto.randomUUID();
  const blockId = crypto.randomUUID();
  await runtime.repository.mutateBatch([
    { entityType: "things", entity: { id: thingId, type: "exam", title: "期中考", status: "planned" } },
    { entityType: "item_blocks", entity: { id: blockId, thing_id: thingId, block_type: "task", content: "複習第一章" } },
  ]);
  await runtime.repository.remove("item_blocks", blockId);
  await runtime.repository.remove("things", thingId);
  await permanentlyDeleteTrashItem("things", thingId);
  assert.equal(runtime.repository.get("things", thingId, { includeDeleted: true }), null);
  assert.equal(runtime.repository.get("item_blocks", blockId, { includeDeleted: true }), null);
  assert.equal((await runtime.local.listTrash()).length, 0);
  runtime.local.close();
});

test("課程復原會帶回同次刪除的課表規則與臨時異動", async () => {
  const runtime = await runtimeFor("course");
  const courseId = crypto.randomUUID();
  const ruleId = crypto.randomUUID();
  const exceptionId = crypto.randomUUID();
  await runtime.repository.mutateBatch([
    { entityType: "courses", entity: { id: courseId, name: "資訊設計" } },
    { entityType: "course_schedule_rules", entity: { id: ruleId, course_id: courseId, weekday: 3 } },
    { entityType: "course_occurrence_exceptions", entity: { id: exceptionId, schedule_rule_id: ruleId, exception_type: "cancelled" } },
  ]);
  await runtime.repository.remove("course_occurrence_exceptions", exceptionId);
  await runtime.repository.remove("course_schedule_rules", ruleId);
  await runtime.repository.remove("courses", courseId);
  await restoreTrashItem("courses", courseId);
  assert.ok(runtime.repository.get("courses", courseId));
  assert.ok(runtime.repository.get("course_schedule_rules", ruleId));
  assert.ok(runtime.repository.get("course_occurrence_exceptions", exceptionId));
  runtime.local.close();
});
