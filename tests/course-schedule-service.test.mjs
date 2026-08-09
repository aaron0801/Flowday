import test from "node:test";
import assert from "node:assert/strict";

import { createCourseScheduleService } from "../js/courses/schedule-service.js";

const USER = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";
const SEMESTER = "33333333-3333-4333-8333-333333333333";
const RULE = "44444444-4444-4444-8444-444444444444";
const EXCEPTION = "55555555-5555-4555-8555-555555555555";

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
          revision: Number(previous?.revision ?? 0) + 1,
          deleted_at: mutation.operation === "delete"
            ? "2026-08-01T12:00:00.000Z"
            : null,
          client_mutation_id: mutation.clientMutationId ?? `mutation-${this.batches.length}`,
        };
        ensure(mutation.entityType).set(row.id, row);
        return structuredClone(row);
      });
    },
  };
}

function seedRepository(extra = {}) {
  return fakeRepository({
    courses: [{ id: COURSE, user_id: USER, name: "視覺設計", color: "blue" }],
    semesters: [{
      id: SEMESTER,
      user_id: USER,
      name: "115-1",
      start_date: "2026-09-07",
      end_date: "2027-01-17",
    }],
    course_schedule_rules: [],
    course_occurrence_exceptions: [],
    ...extra,
  });
}

function ruleInput(extra = {}) {
  return {
    id: RULE,
    course_id: COURSE,
    semester_id: SEMESTER,
    weekday: 3,
    start_time: "10:10",
    end_time: "12:00",
    week_pattern: "all",
    location: "N001",
    ...extra,
  };
}

test("課程規則透過既有 repository transaction contract 儲存", async () => {
  const repository = seedRepository();
  const service = createCourseScheduleService(repository);
  const result = await service.saveRule(ruleInput());
  assert.equal(result.ok, true);
  assert.equal(result.duplicate, false);
  assert.equal(repository.batches.length, 1);
  assert.equal(repository.batches[0].length, 1);
  assert.equal(repository.batches[0][0].entityType, "course_schedule_rules");
  assert.equal(repository.batches[0][0].baseRevision, 0);
  assert.equal(repository.batches[0][0].entity.client_mutation_id, undefined);
  assert.equal(service.listRules()[0].week_pattern, "all");
});

test("完全相同規則重複儲存不建立 Outbox mutation", async () => {
  const existing = {
    ...ruleInput(),
    user_id: USER,
    week_numbers: [],
    valid_from: null,
    valid_until: null,
    online_url: null,
    deleted_at: null,
    revision: 3,
  };
  const repository = seedRepository({ course_schedule_rules: [existing] });
  const service = createCourseScheduleService(repository);
  const result = await service.saveRule(ruleInput());
  assert.equal(result.duplicate, true);
  assert.equal(repository.batches.length, 0);
  assert.equal(result.entity.revision, 3);
});

test("不存在的課程或學期不可產生孤立規則", async () => {
  const repository = seedRepository();
  const service = createCourseScheduleService(repository);
  await assert.rejects(() => service.saveRule(ruleInput({ course_id: "missing" })), /課程不存在/);
  await assert.rejects(() => service.saveRule(ruleInput({ semester_id: "missing" })), /學期不存在/);
  assert.equal(repository.batches.length, 0);
});

test("臨時異動重複進入時以 rule + occurrence date 去重", async () => {
  const existingRule = {
    ...ruleInput(),
    user_id: USER,
    week_numbers: [],
    valid_from: null,
    valid_until: null,
    online_url: null,
    deleted_at: null,
    revision: 1,
  };
  const existingException = {
    id: EXCEPTION,
    user_id: USER,
    schedule_rule_id: RULE,
    occurrence_date: "2026-09-09",
    exception_type: "room-change",
    replacement_date: null,
    replacement_start_time: null,
    replacement_end_time: null,
    replacement_location: "N002",
    notes: null,
    deleted_at: null,
    revision: 2,
  };
  const repository = seedRepository({
    course_schedule_rules: [existingRule],
    course_occurrence_exceptions: [existingException],
  });
  const service = createCourseScheduleService(repository);
  const result = await service.saveException({
    id: "different-client-id",
    schedule_rule_id: RULE,
    occurrence_date: "2026-09-09",
    exception_type: "換教室",
    replacement_location: "N002",
  });
  assert.equal(result.duplicate, true);
  assert.equal(result.entity.id, EXCEPTION);
  assert.equal(repository.batches.length, 0);
});

test("臨時異動更新保留 stable id，但不沿用 client mutation id", async () => {
  const existingRule = {
    ...ruleInput(),
    user_id: USER,
    week_numbers: [],
    deleted_at: null,
    revision: 1,
  };
  const existingException = {
    id: EXCEPTION,
    user_id: USER,
    schedule_rule_id: RULE,
    occurrence_date: "2026-09-09",
    exception_type: "room-change",
    replacement_location: "N002",
    client_mutation_id: "old-mutation",
    revision: 4,
  };
  const repository = seedRepository({
    course_schedule_rules: [existingRule],
    course_occurrence_exceptions: [existingException],
  });
  const service = createCourseScheduleService(repository);
  const result = await service.saveException({
    schedule_rule_id: RULE,
    occurrence_date: "2026-09-09",
    exception_type: "room-change",
    replacement_location: "N003",
  });
  assert.equal(result.duplicate, false);
  assert.equal(result.entity.id, EXCEPTION);
  assert.equal(repository.batches[0][0].baseRevision, 4);
  assert.equal(repository.batches[0][0].entity.client_mutation_id, undefined);
});

test("刪除上課規則會在同一 transaction 先建立例外 tombstone", async () => {
  const existingRule = {
    ...ruleInput(),
    user_id: USER,
    week_numbers: [],
    revision: 1,
  };
  const existingException = {
    id: EXCEPTION,
    user_id: USER,
    schedule_rule_id: RULE,
    occurrence_date: "2026-09-09",
    exception_type: "cancelled",
    revision: 1,
  };
  const repository = seedRepository({
    course_schedule_rules: [existingRule],
    course_occurrence_exceptions: [existingException],
  });
  const service = createCourseScheduleService(repository);
  const result = await service.removeRule(RULE);
  assert.equal(result.ok, true);
  assert.equal(repository.batches.length, 1);
  assert.deepEqual(repository.batches[0].map((item) => [item.entityType, item.operation]), [
    ["course_occurrence_exceptions", "delete"],
    ["course_schedule_rules", "delete"],
  ]);
  assert.equal(service.listRules().length, 0);
  assert.equal(service.listExceptions().length, 0);
});

test("service materialize 只讀取 canonical repository 實體", () => {
  const existingRule = {
    ...ruleInput(),
    user_id: USER,
    week_numbers: [],
    revision: 1,
  };
  const repository = seedRepository({ course_schedule_rules: [existingRule] });
  const service = createCourseScheduleService(repository);
  const result = service.materialize({
    startDate: "2026-09-07",
    endDate: "2026-09-20",
  });
  assert.deepEqual(result.occurrences.map((item) => item.date), ["2026-09-09", "2026-09-16"]);
  assert.equal(result.occurrences[0].courseName, "視覺設計");
  assert.equal(repository.batches.length, 0);
});

test("跨帳號資料不可透過 service 寫入", async () => {
  const repository = seedRepository();
  const service = createCourseScheduleService(repository);
  await assert.rejects(() => service.saveRule({
    ...ruleInput(),
    user_id: "another-user",
  }), /active account/);
  assert.equal(repository.batches.length, 0);
});
