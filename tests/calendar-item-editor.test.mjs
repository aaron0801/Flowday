import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildEventEditorPlan,
  eventEditorValues,
} from "../js/agenda/event-editor-plan.js";
import { buildAgendaItems } from "../js/agenda/model.js";
import { matchRoute } from "../js/route-definitions.js";

const ACCOUNT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COURSE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function idFactory() {
  let cursor = 0;
  return () => `${(++cursor).toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
}

test("個人行程使用本地日期區間且不建立 Assignment 副本", () => {
  const plan = buildEventEditorPlan({
    accountId: ACCOUNT_ID,
    generateId: idFactory(),
    values: {
      title: "參觀設計展",
      type: "personal-event",
      date: "2026-08-08",
      startTime: "13:30",
      endDate: "2026-08-09",
      endTime: "16:00",
      allDay: false,
      courseId: COURSE_ID,
      location: "台南美術館",
    },
  });
  assert.equal(plan.operations.length, 1);
  const thing = plan.operations[0].value;
  assert.equal(thing.type, "personal-event");
  assert.equal(thing.start_date, "2026-08-08");
  assert.equal(thing.end_date, "2026-08-09");
  assert.equal(thing.start_time, "13:30");
  assert.equal(thing.course_id, COURSE_ID);
  assert.equal(plan.operations[0].entityType, "things");
});

test("提醒使用 due date 職責，全天提醒不暗中加入時間", () => {
  const plan = buildEventEditorPlan({
    accountId: ACCOUNT_ID,
    generateId: idFactory(),
    values: {
      title: "攜帶學生證",
      type: "reminder",
      date: "2026-08-12",
      startTime: "08:00",
      allDay: true,
    },
  });
  const thing = plan.operations[0].value;
  assert.equal(thing.type, "reminder");
  assert.equal(thing.due_date, "2026-08-12");
  assert.equal(thing.due_time, null);
  assert.equal(thing.start_date, null);
  assert.equal(thing.all_day, true);
});

test("編輯安排保留 stable id，反向日期則阻止寫入", () => {
  const existing = {
    id: EVENT_ID,
    user_id: ACCOUNT_ID,
    type: "personal-event",
    status: "planned",
    title: "舊標題",
    start_date: "2026-08-10",
    end_date: "2026-08-10",
    all_day: true,
    priority: "normal",
    revision: 4,
    client_mutation_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  };
  const plan = buildEventEditorPlan({
    existing,
    accountId: ACCOUNT_ID,
    generateId: idFactory(),
    values: {
      title: "新標題",
      type: "personal-event",
      date: "2026-08-11",
      endDate: "2026-08-11",
      allDay: true,
    },
  });
  assert.equal(plan.targetThingId, EVENT_ID);
  assert.equal(plan.operations[0].value.revision, 4);
  assert.throws(() => buildEventEditorPlan({
    accountId: ACCOUNT_ID,
    generateId: idFactory(),
    values: {
      title: "錯誤區間",
      type: "personal-event",
      date: "2026-08-12",
      endDate: "2026-08-11",
      allDay: true,
    },
  }), /end date cannot be before start date/);
});

test("正式 Thing 會進入共用 Agenda 並連回可操作編輯頁", () => {
  const items = buildAgendaItems({
    things: [{
      id: EVENT_ID,
      title: "參觀設計展",
      type: "personal-event",
      status: "planned",
      start_date: "2026-08-08",
      end_date: "2026-08-08",
      all_day: true,
    }],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].route, `/calendar/items/${EVENT_ID}/edit`);
  assert.equal(items[0].categoryLabel, "個人行程");
});

test("行事曆新增與編輯 route 正確，表單具備防注入與未儲存保護", () => {
  assert.equal(matchRoute("#/calendar/new/2026-08-08").name, "calendar-item-new");
  assert.equal(matchRoute(`#/calendar/items/${EVENT_ID}/edit`).name, "calendar-item-edit");
  const source = readFileSync(new URL("../js/views/calendar-item-editor.js", import.meta.url), "utf8");
  assert.match(source, /setNavigationGuard/);
  assert.match(source, /executeTransactionPlan/);
  assert.match(source, /data-calendar-editor-save/);
  assert.doesNotMatch(source, /\.innerHTML\s*=/);
  const values = eventEditorValues(null, "2026-08-08");
  assert.equal(values.date, "2026-08-08");
  assert.equal(values.type, "personal-event");
});

test("Agenda runtime 從 canonical repository 投影考試、提醒、個人行程與專案階段", () => {
  const source = readFileSync(new URL("../js/agenda/runtime.js", import.meta.url), "utf8");
  for (const type of ["exam", "reminder", "personal-event", "project-stage"]) {
    assert.match(source, new RegExp(`\\"${type}\\"`));
  }
  assert.match(source, /things,/);
});
