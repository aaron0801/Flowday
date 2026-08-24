import test from "node:test";
import assert from "node:assert/strict";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

import { createPreclassService } from "../js/courses/preclass-service.js";
import { createLocalDatabase } from "../js/data/indexed-db.js";
import { FlowdayRepository } from "../js/data/repository.js";
import {
  PRECLASS_SOURCE_TYPES,
  carryOverrideItemId,
  courseOccurrenceThingId,
  coursePackingTemplateThingId,
} from "../js/courses/preclass-domain.js";

const USER = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";
const SEMESTER = "33333333-3333-4333-8333-333333333333";
const RULE = "44444444-4444-4444-8444-444444444444";
const EVENT = "55555555-5555-4555-8555-555555555555";

globalThis.IDBKeyRange = IDBKeyRange;

function fakeRepository(seed = {}) {
  const maps = new Map(Object.entries(seed).map(([type, rows]) => [
    type,
    new Map(rows.map((row) => [row.id, structuredClone(row)])),
  ]));
  const ensure = (type) => {
    if (!maps.has(type)) maps.set(type, new Map());
    return maps.get(type);
  };
  return {
    accountId: USER,
    batches: [],
    syncCalls: 0,
    get(type, id, { includeDeleted = false } = {}) {
      const row = ensure(type).get(id);
      if (!row || (!includeDeleted && row.deleted_at)) return null;
      return structuredClone(row);
    },
    list(type, { includeDeleted = false } = {}) {
      return [...ensure(type).values()]
        .filter((row) => includeDeleted || !row.deleted_at)
        .map((row) => structuredClone(row));
    },
    async mutateBatch(mutations) {
      this.batches.push(structuredClone(mutations));
      return mutations.map((mutation) => {
        const previous = ensure(mutation.entityType).get(mutation.entity.id);
        const row = {
          ...structuredClone(mutation.entity),
          user_id: USER,
          created_at: previous?.created_at ?? "2026-08-01T00:00:00.000Z",
          updated_at: "2026-08-01T01:00:00.000Z",
          revision: Number(previous?.revision ?? 0) + 1,
          deleted_at: mutation.operation === "delete"
            ? "2026-08-01T01:00:00.000Z"
            : null,
          client_mutation_id: `batch-${this.batches.length}-${mutation.entity.id}`,
        };
        ensure(mutation.entityType).set(row.id, row);
        return structuredClone(row);
      });
    },
  };
}

function occurrence(extra = {}) {
  return {
    id: `course-occurrence:${RULE}:2026-09-09`,
    scheduleRuleId: RULE,
    courseId: COURSE,
    courseName: "視覺設計",
    originalDate: "2026-09-09",
    date: "2026-09-09",
    startTime: "10:10",
    endTime: "12:00",
    location: "N001",
    status: "scheduled",
    cancelled: false,
    ...extra,
  };
}

function repository(extra = {}) {
  return fakeRepository({
    courses: [{ id: COURSE, user_id: USER, name: "視覺設計", teacher: "陳老師" }],
    semesters: [{
      id: SEMESTER,
      user_id: USER,
      name: "115-1",
      start_date: "2026-09-07",
      end_date: "2027-01-17",
    }],
    course_schedule_rules: [{
      id: RULE,
      user_id: USER,
      course_id: COURSE,
      semester_id: SEMESTER,
      weekday: 3,
      start_time: "10:10",
      end_time: "12:00",
      week_pattern: "all",
      week_numbers: [],
      location: "N001",
    }],
    course_occurrence_exceptions: [],
    things: [{
      id: EVENT,
      user_id: USER,
      title: "系展",
      type: "personal-event",
      status: "planned",
    }],
    item_blocks: [],
    thing_reminders: [],
    item_links: [],
    ...extra,
  });
}

test("新增課程固定攜帶物品在單一 transaction 建立模板 Thing 與 packing block", async () => {
  const repo = repository();
  const service = createPreclassService(repo, { now: () => new Date("2026-08-01T00:00:00.000Z") });
  const result = await service.saveCourseCarryItem({ courseId: COURSE, content: "色票" });
  assert.equal(result.ok, true);
  assert.equal(result.targetThingId, coursePackingTemplateThingId(COURSE));
  assert.equal(repo.batches.length, 1);
  assert.deepEqual(repo.batches[0].map((row) => row.entityType), ["things", "item_blocks"]);
  assert.equal(repo.get("things", result.targetThingId).source, PRECLASS_SOURCE_TYPES.courseTemplate);
  assert.equal(repo.get("item_blocks", result.entity.id).block_type, "packing-item");
});

test("相同課程固定物品重複儲存不建立第二筆 mutation", async () => {
  const repo = repository();
  const service = createPreclassService(repo);
  const first = await service.saveCourseCarryItem({ courseId: COURSE, content: "色票" });
  const second = await service.saveCourseCarryItem({ courseId: COURSE, content: "色票" });
  assert.equal(first.entity.id, second.entity.id);
  assert.equal(second.duplicate, true);
  assert.equal(repo.batches.length, 1);
});

test("指定堂次攜帶物品只建立 occurrence container，不修改 recurrence 規則或例外", async () => {
  const repo = repository();
  const service = createPreclassService(repo);
  const beforeRule = repo.get("course_schedule_rules", RULE);
  const result = await service.saveOccurrenceCarryItem({
    occurrence: occurrence(),
    content: "老師指定海報",
  });
  assert.equal(result.targetThingId, courseOccurrenceThingId(occurrence()));
  assert.deepEqual(repo.batches[0].map((row) => row.entityType), ["things", "item_blocks"]);
  assert.deepEqual(repo.get("course_schedule_rules", RULE), beforeRule);
  assert.equal(repo.list("course_occurrence_exceptions").length, 0);
});

test("完成課程模板物品會建立該堂課 override，模板本身維持未完成", async () => {
  const repo = repository();
  const service = createPreclassService(repo);
  const templateResult = await service.saveCourseCarryItem({ courseId: COURSE, content: "色票" });
  const completed = await service.completeCarryItem({
    itemId: templateResult.entity.id,
    occurrence: occurrence(),
  });
  const occurrenceTarget = courseOccurrenceThingId(occurrence());
  const overrideId = carryOverrideItemId(occurrenceTarget, templateResult.entity.id);
  assert.equal(completed.entity.id, overrideId);
  assert.equal(completed.entity.completed, true);
  assert.equal(repo.get("item_blocks", templateResult.entity.id).completed, false);
  assert.equal(repo.get("item_blocks", overrideId).thing_id, occurrenceTarget);
  assert.deepEqual(repo.batches[1].map((row) => row.entityType), ["things", "item_blocks"]);
});

test("復原同一堂課模板物品沿用 override stable id", async () => {
  const repo = repository();
  const service = createPreclassService(repo);
  const template = (await service.saveCourseCarryItem({ courseId: COURSE, content: "色票" })).entity;
  const completed = await service.completeCarryItem({ itemId: template.id, occurrence: occurrence() });
  const reopened = await service.reopenCarryItem({ itemId: template.id, occurrence: occurrence() });
  assert.equal(reopened.entity.id, completed.entity.id);
  assert.equal(reopened.entity.completed, false);
  assert.equal(repo.get("item_blocks", template.id).completed, false);
});

test("一般事件攜帶物品直接完成與復原，不需要課表 occurrence", async () => {
  const repo = repository();
  const service = createPreclassService(repo);
  const item = (await service.saveThingCarryItem({ thingId: EVENT, content: "學生證" })).entity;
  assert.equal((await service.completeCarryItem({ itemId: item.id })).entity.completed, true);
  assert.equal((await service.reopenCarryItem({ itemId: item.id })).entity.completed, false);
  assert.equal(repo.get("things", EVENT).title, "系展");
});

test("packing reminder 與完成狀態分開保存，且固定 recurrence reminder 會被拒絕", async () => {
  const repo = repository();
  const service = createPreclassService(repo);
  const item = (await service.saveOccurrenceCarryItem({ occurrence: occurrence(), content: "色票" })).entity;
  const reminder = await service.savePackingReminder({
    scope: "occurrence",
    occurrence: occurrence(),
    offsetMinutes: 120,
  });
  assert.equal(reminder.entity.thing_id, courseOccurrenceThingId(occurrence()));
  assert.equal(reminder.entity.offset_minutes, 120);
  assert.equal(repo.get("item_blocks", item.id).completed, false);
  await service.completeCarryItem({ itemId: item.id });
  assert.equal(repo.get("thing_reminders", reminder.entity.id).enabled, true);
  await assert.rejects(() => service.savePackingReminder({
    scope: "course",
    courseId: COURSE,
    offsetMinutes: 120,
  }), /實際上課日期/);
});

test("刪除攜帶物品建立 Tombstone，不刪除關聯課程或事件", async () => {
  const repo = repository();
  const service = createPreclassService(repo);
  const item = (await service.saveThingCarryItem({ thingId: EVENT, content: "學生證" })).entity;
  const result = await service.removeCarryItem(item.id);
  assert.equal(result.ok, true);
  assert.equal(repo.get("item_blocks", item.id), null);
  assert.ok(repo.get("item_blocks", item.id, { includeDeleted: true }).deleted_at);
  assert.equal(repo.get("things", EVENT).title, "系展");
});

test("service 完全由本機 Repository 計算課前卡片，無網路依賴；無課表則回 null", () => {
  const repo = repository({
    things: [{
      id: EVENT,
      user_id: USER,
      title: "系展",
      type: "personal-event",
      status: "planned",
    }, {
      id: "66666666-6666-4666-8666-666666666666",
      user_id: USER,
      title: "海報",
      type: "assignment",
      status: "not-started",
      course_id: COURSE,
      due_date: "2026-09-10",
    }],
  });
  const service = createPreclassService(repo, {
    now: () => new Date(2026, 8, 9, 8, 0),
  });
  const card = service.preclassCard();
  assert.equal(card.courseName, "視覺設計");
  assert.equal(card.teacher, "陳老師");
  assert.equal(card.assignments.length, 1);
  assert.equal(repo.syncCalls, 0);

  const empty = repository({ course_schedule_rules: [] });
  assert.equal(createPreclassService(empty, {
    now: () => new Date(2026, 8, 9, 8, 0),
  }).preclassCard(), null);
});

test("今天沒有課時不預告隔天第一堂課", () => {
  const service = createPreclassService(repository(), {
    now: () => new Date(2026, 8, 8, 8, 0),
  });
  assert.equal(service.preclassCard(), null);
});

test("首頁下一堂課只依今天時間顯示上課前、進行中與下課後狀態", () => {
  const repo = repository();
  assert.equal(createPreclassService(repo, {
    now: () => new Date(2026, 8, 9, 8, 0),
  }).preclassCard()?.courseName, "視覺設計");
  assert.equal(createPreclassService(repo, {
    now: () => new Date(2026, 8, 9, 10, 30),
  }).preclassCard()?.courseName, "視覺設計");
  assert.equal(createPreclassService(repo, {
    now: () => new Date(2026, 8, 9, 12, 1),
  }).preclassCard(), null);
});

test("星期日不預告隔天星期一課程", () => {
  const mondayRule = {
    ...repository().get("course_schedule_rules", RULE),
    id: "77777777-7777-4777-8777-777777777777",
    weekday: 1,
  };
  const repo = repository({ course_schedule_rules: [mondayRule] });
  assert.equal(createPreclassService(repo, {
    now: () => new Date(2026, 8, 13, 8, 0),
  }).preclassCard(), null);
});

test("缺少課程、事件或指定日期時不建立孤立資料", async () => {
  const repo = repository({ courses: [] });
  const service = createPreclassService(repo);
  await assert.rejects(() => service.saveCourseCarryItem({ courseId: COURSE, content: "色票" }), /課程不存在/);
  await assert.rejects(() => service.saveThingCarryItem({ thingId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", content: "學生證" }), /事件不存在/);
  assert.equal(repo.batches.length, 0);
});

test("真實 IndexedDB Repository 離線 transaction 會同時留下 entity 與 Outbox", async () => {
  const local = await createLocalDatabase({
    indexedDB,
    appId: `preclass-offline-${crypto.randomUUID()}`,
    accountId: USER,
    deviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  });
  const repo = new FlowdayRepository(local, { accountId: USER });
  await repo.initialize();
  await repo.mutateBatch([
    {
      entityType: "courses",
      entity: { id: COURSE, user_id: USER, name: "視覺設計" },
    },
    {
      entityType: "semesters",
      entity: {
        id: SEMESTER,
        user_id: USER,
        name: "115-1",
        start_date: "2026-09-07",
        end_date: "2027-01-17",
      },
    },
    {
      entityType: "course_schedule_rules",
      entity: {
        id: RULE,
        user_id: USER,
        course_id: COURSE,
        semester_id: SEMESTER,
        weekday: 3,
        start_time: "10:10",
        end_time: "12:00",
        week_pattern: "all",
        week_numbers: [],
      },
    },
  ]);
  const before = (await local.listOutbox()).length;
  const result = await createPreclassService(repo).saveOccurrenceCarryItem({
    occurrence: occurrence(),
    content: "色票",
  });
  assert.equal(repo.get("things", result.targetThingId).source, PRECLASS_SOURCE_TYPES.occurrence);
  assert.equal(repo.get("item_blocks", result.entity.id).content, "色票");
  assert.equal((await local.listOutbox()).length, before + 2);
  local.close();
});
