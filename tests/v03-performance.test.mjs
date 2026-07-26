import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import { schoolEventFingerprint } from "../js/school-calendar/fingerprint.js";
import {
  __resetSchoolCalendarForTests,
  initializeSchoolCalendar,
  selectSchoolCalendarEvents,
  setSchoolCalendarUi,
} from "../js/school-calendar/store.js";
import {
  clearAllData,
  createAssignment,
  createCourse,
  restoreDemoData,
  selectAssignmentList,
  setAssignmentAdvancedFilters,
  setAssignmentSearchQuery,
} from "../js/state.js";
import { SyncEngine } from "../js/sync/sync-engine.js";

globalThis.IDBKeyRange = IDBKeyRange;

const schoolDataset = JSON.parse(await readFile(
  new URL("../data/school-calendars/stust-115.json", import.meta.url),
  "utf8",
));

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function seedAssignmentState(count) {
  clearAllData();
  const courses = Array.from({ length: 30 }, (_, index) => createCourse({
    name: `效能課程 ${index + 1}`,
    teacher: `老師 ${index + 1}`,
    color: ["blue", "green", "purple", "orange", "pink"][index % 5],
  }));
  for (let index = 0; index < count; index += 1) {
    createAssignment({
      title: `效能作業 ${String(index + 1).padStart(4, "0")}`,
      courseId: courses[index % courses.length],
      dueDate: `2030-${String((index % 12) + 1).padStart(2, "0")}-${String((index % 27) + 1).padStart(2, "0")}`,
      priority: ["高", "中", "低"][index % 3],
      subtasks: [{ id: `perf-task-${count}-${index}`, title: `完成步驟 ${index + 1}` }],
    });
  }
}

test("100、300、1000 份作業的初次 selector、篩選與搜尋維持可互動", (context) => {
  const measurements = [];
  try {
    for (const count of [100, 300, 1000]) {
      seedAssignmentState(count);
      let startedAt = performance.now();
      const initial = selectAssignmentList();
      const initialMs = performance.now() - startedAt;

      setAssignmentAdvancedFilters({ highPriorityOnly: true });
      startedAt = performance.now();
      const filtered = selectAssignmentList();
      const filterMs = performance.now() - startedAt;

      setAssignmentSearchQuery("099");
      startedAt = performance.now();
      selectAssignmentList();
      const searchMs = performance.now() - startedAt;
      measurements.push({ count, initialMs, filterMs, searchMs });

      assert.equal(initial.totalCount, count);
      assert.ok(filtered.assignments.length <= count);
      assert.ok(initialMs < 750, `${count} 份作業初次 selector 過慢：${initialMs.toFixed(1)}ms`);
      assert.ok(filterMs < 750, `${count} 份作業篩選過慢：${filterMs.toFixed(1)}ms`);
      assert.ok(searchMs < 750, `${count} 份作業搜尋過慢：${searchMs.toFixed(1)}ms`);
      setAssignmentSearchQuery("");
      setAssignmentAdvancedFilters({ highPriorityOnly: false });
    }
  } finally {
    restoreDemoData();
  }
  context.diagnostic(measurements
    .map(({ count, initialMs, filterMs, searchMs }) =>
      `${count} 份：初次 ${initialMs.toFixed(1)}ms／篩選 ${filterMs.toFixed(1)}ms／搜尋 ${searchMs.toFixed(1)}ms`)
    .join("\n"));
});

function expandedSchoolDataset(count) {
  const events = Array.from({ length: count }, (_, index) => {
    const source = structuredClone(schoolDataset.events[index % schoolDataset.events.length]);
    const event = {
      ...source,
      id: `performance-school-event-${index + 1}`,
      title: `${source.title} ${index + 1}`,
      sourcePosition: `performance-row-${index + 1}`,
      sourceText: `${source.sourceText}（效能測試 ${index + 1}）`,
    };
    event.sourceFingerprint = schoolEventFingerprint(event);
    return event;
  });
  return {
    ...structuredClone(schoolDataset),
    events,
  };
}

test("72 與 1000 筆校務事件的載入、搜尋與月份切換維持可互動", async (context) => {
  const measurements = [];
  globalThis.window = { localStorage: memoryStorage(), location: { hash: "#/school-calendar" } };
  for (const count of [72, 1000]) {
    __resetSchoolCalendarForTests();
    const dataset = count === 72 ? structuredClone(schoolDataset) : expandedSchoolDataset(count);
    let startedAt = performance.now();
    assert.equal(await initializeSchoolCalendar({ data: dataset }), true);
    const initialMs = performance.now() - startedAt;

    setSchoolCalendarUi({ searchQuery: "期", semester: "all", filter: "all" });
    startedAt = performance.now();
    selectSchoolCalendarEvents();
    const searchMs = performance.now() - startedAt;

    startedAt = performance.now();
    setSchoolCalendarUi({ month: "2027-01", viewMode: "month", selectedDate: "" });
    selectSchoolCalendarEvents();
    const monthSwitchMs = performance.now() - startedAt;
    measurements.push({ count, initialMs, searchMs, monthSwitchMs });

    assert.ok(initialMs < 1500, `${count} 筆校務資料載入過慢：${initialMs.toFixed(1)}ms`);
    assert.ok(searchMs < 500, `${count} 筆校務搜尋過慢：${searchMs.toFixed(1)}ms`);
    assert.ok(monthSwitchMs < 500, `${count} 筆月曆切換過慢：${monthSwitchMs.toFixed(1)}ms`);
  }
  context.diagnostic(measurements
    .map(({ count, initialMs, searchMs, monthSwitchMs }) =>
      `${count} 筆：載入 ${initialMs.toFixed(1)}ms／搜尋 ${searchMs.toFixed(1)}ms／月份切換 ${monthSwitchMs.toFixed(1)}ms`)
    .join("\n"));
});

test("IndexedDB 1000 筆批次寫入與 100 筆同步批次完成且 Outbox 清空", async (context) => {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `performance-${crypto.randomUUID()}`,
    accountId: "performance-user",
    deviceId: crypto.randomUUID(),
  });
  const repository = new FlowdayRepository(local, { accountId: "performance-user" });
  await repository.initialize();
  const mutations = Array.from({ length: 1000 }, (_, index) => ({
    entityType: "assignments",
    entity: {
      id: crypto.randomUUID(),
      title: `IndexedDB 效能作業 ${index + 1}`,
      status: "not-started",
      due_date: null,
    },
  }));
  let startedAt = performance.now();
  await repository.mutateBatch(mutations);
  const indexedDbWriteMs = performance.now() - startedAt;
  assert.equal(repository.list("assignments").length, 1000);
  assert.equal((await local.listOutbox()).length, 1000);

  const firstHundred = (await local.listOutbox()).slice(0, 100);
  const firstHundredIds = new Set(firstHundred.map((item) => item.sequence));
  for (const mutation of (await local.listOutbox()).slice(100)) {
    await local.updateOutbox(mutation.sequence, { status: "deferred" });
  }
  const client = {
    rpc: async () => ({ data: { status: "applied" }, error: null }),
    from: () => ({
      select: () => ({
        eq: async () => ({ data: [], error: null }),
      }),
    }),
  };
  const sync = new SyncEngine({
    client,
    repository,
    localDatabase: local,
    accountId: "performance-user",
    isOnline: () => true,
  });
  startedAt = performance.now();
  const syncResult = await sync.sync("performance");
  const syncBatchMs = performance.now() - startedAt;
  assert.equal(syncResult.ok, true);
  const remaining = await local.listOutbox();
  assert.equal(remaining.some((item) => firstHundredIds.has(item.sequence)), false);
  assert.equal(remaining.length, 900);
  assert.ok(indexedDbWriteMs < 5000, `IndexedDB 1000 筆批次寫入過慢：${indexedDbWriteMs.toFixed(1)}ms`);
  assert.ok(syncBatchMs < 5000, `100 筆同步批次過慢：${syncBatchMs.toFixed(1)}ms`);
  context.diagnostic(
    `IndexedDB 1000 筆批次 ${indexedDbWriteMs.toFixed(1)}ms／同步 100 筆 ${syncBatchMs.toFixed(1)}ms`,
  );
  local.close();
});
