import test from "node:test";
import assert from "node:assert/strict";

import {
  addSemesterDays,
  dayOffset,
  normalizeSemesterEntity,
  semesterContainsDate,
  semesterStatus,
} from "../js/semesters/domain.js";

const USER = "11111111-1111-4111-8111-111111111111";
const SEMESTER = "22222222-2222-4222-8222-222222222222";

function semester(extra = {}) {
  return {
    id: SEMESTER,
    user_id: USER,
    name: "115-1",
    academic_year: "115",
    term: "1",
    start_date: "2026-09-07",
    end_date: "2027-01-17",
    is_active: true,
    archived_at: null,
    ...extra,
  };
}

test("學期實體接受跨年日期並正規化 current 狀態", () => {
  const result = normalizeSemesterEntity(semester(), {
    accountId: USER,
    now: "2026-08-01T00:00:00.000Z",
  });
  assert.equal(result.start_date, "2026-09-07");
  assert.equal(result.end_date, "2027-01-17");
  assert.equal(semesterStatus(result), "current");
  assert.equal(semesterContainsDate(result, "2027-01-01"), true);
  assert.equal(semesterContainsDate(result, "2027-01-18"), false);
});

test("非目前學期以 archived_at 明確區分草稿與封存，Tombstone 不冒充歷史", () => {
  assert.equal(semesterStatus(semester({ is_active: false })), "draft");
  assert.equal(semesterStatus(semester({
    is_active: false,
    archived_at: "2027-02-01T00:00:00.000Z",
  })), "archived");
  assert.equal(semesterStatus(semester({ deleted_at: "2027-02-01T00:00:00.000Z" })), null);
});

test("目前學期正規化時會清除 archived_at，非目前學期保留合法封存時間", () => {
  const nowCurrent = normalizeSemesterEntity(semester({
    archived_at: "2027-02-01T00:00:00.000Z",
  }), { accountId: USER });
  assert.equal(nowCurrent.archived_at, null);

  const archived = normalizeSemesterEntity(semester({
    is_active: false,
    archived_at: "2027-02-01T00:00:00.000Z",
  }), { accountId: USER });
  assert.equal(archived.archived_at, "2027-02-01T00:00:00.000Z");
});

test("無效日期、逆序日期與跨帳號資料被拒絕", () => {
  assert.throws(
    () => normalizeSemesterEntity(semester({ start_date: "2026-02-30" }), { accountId: USER }),
    /valid YYYY-MM-DD/,
  );
  assert.throws(
    () => normalizeSemesterEntity(semester({ end_date: "2026-09-01" }), { accountId: USER }),
    /cannot be before/,
  );
  assert.throws(
    () => normalizeSemesterEntity(semester({ user_id: "another-account" }), { accountId: USER }),
    /active account/,
  );
});

test("日期位移以本地工作日期計算並正確跨月跨年", () => {
  assert.equal(dayOffset("2026-12-31", "2027-01-02"), 2);
  assert.equal(addSemesterDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addSemesterDays("2027-01-01", -1), "2026-12-31");
});
