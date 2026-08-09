import test from "node:test";
import assert from "node:assert/strict";

import { buildSemesterCopyPlan } from "../js/semesters/copy-plan.js";
import { createSemesterService } from "../js/semesters/service.js";

const USER = "11111111-1111-4111-8111-111111111111";
const SOURCE = "22222222-2222-4222-8222-222222222222";
const COURSE = "33333333-3333-4333-8333-333333333333";
const RULE = "44444444-4444-4444-8444-444444444444";

function fakeRepository(seed = {}) {
  const types = ["semesters", "courses", "course_schedule_rules", "things"];
  const maps = new Map(types.map((type) => [type, new Map()]));
  Object.entries(seed).forEach(([type, rows]) => {
    if (!maps.has(type)) maps.set(type, new Map());
    rows.forEach((row) => maps.get(type).set(row.id, structuredClone(row)));
  });
  const ensure = (type) => {
    if (!maps.has(type)) maps.set(type, new Map());
    return maps.get(type);
  };
  return {
    accountId: USER,
    batches: [],
    get(type, id, { includeDeleted = false } = {}) {
      const value = ensure(type).get(id) ?? null;
      if (!value || (!includeDeleted && value.deleted_at)) return null;
      return structuredClone(value);
    },
    list(type, { includeDeleted = false } = {}) {
      return [...ensure(type).values()]
        .filter((row) => includeDeleted || !row.deleted_at)
        .map((row) => structuredClone(row));
    },
    snapshot() {
      return Object.fromEntries([...maps].map(([type, rows]) => [
        type,
        [...rows.values()].map((row) => structuredClone(row)),
      ]));
    },
    async mutateBatch(mutations) {
      this.batches.push(structuredClone(mutations));
      return mutations.map((mutation) => {
        const previous = ensure(mutation.entityType).get(mutation.entity.id);
        const value = {
          ...structuredClone(mutation.entity),
          user_id: USER,
          revision: Number(previous?.revision ?? 0) + 1,
          deleted_at: mutation.operation === "delete"
            ? "2026-08-01T01:00:00.000Z"
            : mutation.entity.deleted_at ?? null,
          client_mutation_id: mutation.clientMutationId,
        };
        ensure(mutation.entityType).set(value.id, value);
        return structuredClone(value);
      });
    },
  };
}

function sourceSeed(extra = {}) {
  return {
    semesters: [{
      id: SOURCE,
      user_id: USER,
      name: "115-1",
      academic_year: "115",
      term: "1",
      start_date: "2026-09-07",
      end_date: "2027-01-17",
      is_active: true,
      archived_at: null,
      revision: 1,
    }],
    courses: [{
      id: COURSE,
      user_id: USER,
      semester_id: SOURCE,
      name: "視覺設計",
      teacher: "林老師",
      color: "blue",
      room: "N001",
      schedule: [{ legacy: true }],
      pinned: true,
      sort_order: 2,
      revision: 1,
    }],
    course_schedule_rules: [{
      id: RULE,
      user_id: USER,
      course_id: COURSE,
      semester_id: SOURCE,
      weekday: 3,
      start_time: "10:10",
      end_time: "12:00",
      week_pattern: "odd",
      week_numbers: [],
      valid_from: "2026-09-14",
      valid_until: "2027-01-10",
      location: "N001",
      revision: 1,
    }],
    things: [{
      id: "55555555-5555-4555-8555-555555555555",
      user_id: USER,
      semester_id: SOURCE,
      course_id: COURSE,
      type: "assignment",
      status: "completed",
      title: "正式期末作業",
    }],
    ...extra,
  };
}

function target(extra = {}) {
  return {
    name: "116-1",
    academic_year: "116",
    term: "1",
    start_date: "2027-09-06",
    end_date: "2028-01-16",
    ...extra,
  };
}

test("複製計畫只包含非啟用學期、課程與固定課表，不複製正式作業狀態", () => {
  const seed = sourceSeed();
  const plan = buildSemesterCopyPlan({
    sourceSemester: seed.semesters[0],
    targetSemester: target({
      is_active: true,
      archived_at: "2027-06-01T00:00:00.000Z",
    }),
    courses: seed.courses,
    scheduleRules: seed.course_schedule_rules,
    accountId: USER,
    operationId: "copy-115-1-to-116-1",
    now: "2027-07-01T00:00:00.000Z",
  });
  assert.equal(plan.draft, true);
  assert.equal(plan.operations[0].entityType, "semesters");
  assert.equal(plan.operations[0].value.is_active, false);
  assert.equal(plan.operations[0].value.archived_at, null);
  assert.deepEqual(plan.operations.map((item) => item.entityType), [
    "semesters",
    "courses",
    "course_schedule_rules",
  ]);
  assert.equal(plan.operations.some((item) => item.entityType === "things"), false);
  assert.equal(plan.operations[1].value.pinned, false);
  assert.deepEqual(plan.operations[1].value.schedule, []);
  assert.equal(plan.operations[2].value.valid_from, "2027-09-13");
  assert.equal(plan.operations[2].value.valid_until, "2028-01-09");
});

test("相同 operation 產生 stable IDs，不同 operation 不會互相覆蓋", () => {
  const seed = sourceSeed();
  const input = {
    sourceSemester: seed.semesters[0],
    targetSemester: target(),
    courses: seed.courses,
    scheduleRules: seed.course_schedule_rules,
    accountId: USER,
    operationId: "stable-copy",
    now: "2027-07-01T00:00:00.000Z",
  };
  const first = buildSemesterCopyPlan(input);
  const retry = buildSemesterCopyPlan(input);
  const next = buildSemesterCopyPlan({ ...input, operationId: "new-copy" });
  assert.deepEqual(
    first.operations.map((item) => [item.id, item.value.client_mutation_id]),
    retry.operations.map((item) => [item.id, item.value.client_mutation_id]),
  );
  assert.notEqual(first.targetSemesterId, next.targetSemesterId);
});

test("來源課程或課表跨帳號時停止複製，不產生部分計畫", () => {
  const seed = sourceSeed();
  assert.throws(() => buildSemesterCopyPlan({
    sourceSemester: seed.semesters[0],
    targetSemester: target(),
    courses: [{ ...seed.courses[0], user_id: "another-account" }],
    scheduleRules: seed.course_schedule_rules,
    accountId: USER,
    operationId: "cross-account-course",
  }), /來源課程不屬於目前帳號/);
  assert.throws(() => buildSemesterCopyPlan({
    sourceSemester: seed.semesters[0],
    targetSemester: target(),
    courses: seed.courses,
    scheduleRules: [{ ...seed.course_schedule_rules[0], user_id: "another-account" }],
    accountId: USER,
    operationId: "cross-account-rule",
  }), /來源課表不屬於目前帳號/);
});

test("複製服務以單一 Repository transaction 寫入，重試不新增 Outbox", async () => {
  const repository = fakeRepository(sourceSeed());
  const service = createSemesterService(repository, {
    now: () => "2027-07-01T00:00:00.000Z",
  });
  const input = {
    sourceSemesterId: SOURCE,
    targetSemester: target(),
    operationId: "copy-once",
  };
  const first = await service.copySemester(input);
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(repository.batches.length, 1);
  assert.equal(repository.batches[0].length, 3);
  const retry = await service.copySemester(input);
  assert.equal(retry.duplicate, true);
  assert.equal(repository.batches.length, 1);
});

test("若穩定目標 ID 已有其他資料，複製停止且不覆蓋", () => {
  const seed = sourceSeed();
  const preview = buildSemesterCopyPlan({
    sourceSemester: seed.semesters[0],
    targetSemester: target(),
    courses: seed.courses,
    scheduleRules: seed.course_schedule_rules,
    accountId: USER,
    operationId: "collision",
    now: "2027-07-01T00:00:00.000Z",
  });
  const repository = fakeRepository(sourceSeed({
    semesters: [...seed.semesters, {
      ...preview.operations[0].value,
      client_mutation_id: "99999999-9999-4999-8999-999999999999",
    }],
  }));
  const service = createSemesterService(repository, {
    now: () => "2027-07-01T00:00:00.000Z",
  });
  assert.throws(() => service.previewCopy({
    sourceSemesterId: SOURCE,
    targetSemester: target(),
    operationId: "collision",
  }), /避免覆蓋/);
  assert.equal(repository.batches.length, 0);
});

test("切換目前學期在單一 transaction 取消舊 current", async () => {
  const nextId = "66666666-6666-4666-8666-666666666666";
  const repository = fakeRepository(sourceSeed({
    semesters: [
      ...sourceSeed().semesters,
      {
        id: nextId,
        user_id: USER,
        name: "116-1",
        start_date: "2027-09-06",
        end_date: "2028-01-16",
        is_active: false,
        archived_at: "2027-07-01T00:00:00.000Z",
      },
    ],
  }));
  const service = createSemesterService(repository, {
    now: () => "2027-08-01T00:00:00.000Z",
  });
  const result = await service.setCurrent(nextId, { operationId: "activate-116-1" });
  assert.equal(result.ok, true);
  assert.equal(repository.batches.length, 1);
  assert.equal(repository.batches[0].length, 2);
  assert.equal(repository.get("semesters", SOURCE).is_active, false);
  assert.equal(repository.get("semesters", SOURCE).archived_at, "2027-08-01T00:00:00.000Z");
  assert.equal(repository.get("semesters", nextId).is_active, true);
  assert.equal(repository.get("semesters", nextId).archived_at, null);
});

test("封存後目前 selector 排除；Tombstone 前需封存且可安全恢復", async () => {
  const repository = fakeRepository(sourceSeed());
  const service = createSemesterService(repository, {
    now: () => "2027-02-01T00:00:00.000Z",
  });
  await assert.rejects(
    () => service.trashSemester(SOURCE, { operationId: "trash-active" }),
    /先封存/,
  );
  await service.archiveSemester(SOURCE, { operationId: "archive" });
  assert.equal(service.current(), null);
  assert.equal(repository.get("semesters", SOURCE).archived_at, "2027-02-01T00:00:00.000Z");
  assert.equal(repository.batches[0][0].operation, "upsert");
  assert.equal(repository.list("courses").length, 1);
  assert.equal(service.searchHistory("115-1").length, 1);
  await service.trashSemester(SOURCE, { operationId: "trash" });
  assert.equal(repository.get("semesters", SOURCE), null);
  assert.ok(repository.get("semesters", SOURCE, { includeDeleted: true }).deleted_at);
  await service.restoreSemester(SOURCE, { operationId: "restore" });
  assert.equal(repository.get("semesters", SOURCE).is_active, false);
  assert.equal(repository.get("semesters", SOURCE).archived_at, "2027-02-01T00:00:00.000Z");
  assert.equal(service.searchHistory("115-1").length, 1);
});

test("草稿可明確封存且不會成為 Tombstone", async () => {
  const draftId = "77777777-7777-4777-8777-777777777777";
  const repository = fakeRepository(sourceSeed({
    semesters: [{
      id: draftId,
      user_id: USER,
      name: "116-1 草稿",
      start_date: "2027-09-06",
      end_date: "2028-01-16",
      is_active: false,
      archived_at: null,
    }],
  }));
  const service = createSemesterService(repository, {
    now: () => "2027-08-01T00:00:00.000Z",
  });
  await service.archiveSemester(draftId, { operationId: "archive-draft" });
  const archived = repository.get("semesters", draftId);
  assert.equal(archived.is_active, false);
  assert.equal(archived.archived_at, "2027-08-01T00:00:00.000Z");
  assert.equal(archived.deleted_at, null);
  assert.equal(service.searchHistory("草稿")[0].status, "archived");
});

test("完全相同學期儲存與已封存重試不建立重複交易", async () => {
  const repository = fakeRepository(sourceSeed());
  const service = createSemesterService(repository, {
    now: () => "2027-02-01T00:00:00.000Z",
  });
  const same = await service.saveSemester(sourceSeed().semesters[0], { operationId: "same" });
  assert.equal(same.duplicate, true);
  assert.equal(repository.batches.length, 0);
  await service.archiveSemester(SOURCE, { operationId: "archive-once" });
  const retry = await service.archiveSemester(SOURCE, { operationId: "archive-again" });
  assert.equal(retry.duplicate, true);
  assert.equal(repository.batches.length, 1);
});
