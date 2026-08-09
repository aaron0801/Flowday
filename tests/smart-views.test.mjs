import test from "node:test";
import assert from "node:assert/strict";

import {
  buildGlobalSearchIndex,
  selectGlobalSearchResults,
} from "../js/command-center/search-index.js";
import { createAgendaItemViewModel } from "../js/agenda/model.js";
import {
  DEFAULT_SMART_VIEWS,
  createSavedSmartView,
  normalizeSavedSmartViews,
  removeSavedSmartView,
  selectSmartViewResults,
  smartViewConditionsFromCommandQuery,
} from "../js/command-center/smart-views.js";
import { parseCommandQuery } from "../js/command-center/query.js";

const REFERENCE = new Date(2026, 6, 29, 12);
const snapshot = {
  courses: [{
    id: "course-design",
    name: "品牌設計",
    teacher: "林怡君老師",
    room: "T棟 0802",
    platform_url: "https://moodle.example/course/brand",
    common_links: [{ label: "品牌雲端", url: "https://drive.example/course-brand" }],
    notes: "每週三攜帶色票",
    schedule: [{ weekday: 3, startTime: "09:00", url: "https://meet.example/course" }],
  }],
  things: [
    {
      id: "inbox",
      type: "inbox-item",
      title: "老師補充公告",
      status: "inbox",
      priority: "normal",
      created_at: "2026-07-29T09:00:00Z",
      updated_at: "2026-07-29T09:00:00Z",
    },
    {
      id: "assignment-today",
      type: "assignment",
      title: "品牌識別手冊",
      status: "in-progress",
      priority: "high",
      course_id: "course-design",
      due_date: "2026-07-29",
      due_time: "23:59",
      notes: "備註：封面留白要再確認",
      source_text: "原始公告：請上傳 PDF 與原始檔",
      created_at: "2026-07-27T08:00:00Z",
      updated_at: "2026-07-29T10:00:00Z",
    },
    {
      id: "exam-tomorrow",
      type: "exam",
      title: "設計史期中考",
      status: "planned",
      priority: "critical",
      course_id: "course-design",
      start_date: "2026-07-30",
      start_time: "10:00",
      location: "N棟 101",
      created_at: "2026-07-20T08:00:00Z",
      updated_at: "2026-07-28T08:00:00Z",
    },
    {
      id: "waiting",
      type: "assignment",
      title: "等待組員照片",
      status: "waiting",
      priority: "normal",
      due_date: "2026-08-03",
      created_at: "2026-07-18T08:00:00Z",
      updated_at: "2026-07-18T08:00:00Z",
    },
    {
      id: "next-week",
      type: "assignment",
      title: "下週提案",
      status: "not-started",
      priority: "normal",
      due_date: "2026-08-05",
      created_at: "2026-07-29T11:00:00Z",
      updated_at: "2026-07-29T11:00:00Z",
    },
    {
      id: "undated",
      type: "assignment",
      title: "未排日期作業",
      status: "not-started",
      priority: "low",
      created_at: "2026-07-10T08:00:00Z",
      updated_at: "2026-07-10T08:00:00Z",
    },
    {
      id: "overdue",
      type: "assignment",
      title: "逾期海報",
      status: "not-started",
      priority: "high",
      due_date: "2026-07-28",
      created_at: "2026-07-09T08:00:00Z",
      updated_at: "2026-07-09T08:00:00Z",
    },
    {
      id: "completed",
      type: "assignment",
      title: "完成草圖",
      status: "completed",
      priority: "normal",
      due_date: "2026-07-20",
      completed_at: "2026-07-20T12:00:00Z",
      created_at: "2026-07-01T08:00:00Z",
      updated_at: "2026-07-20T12:00:00Z",
    },
  ],
  item_blocks: [
    {
      id: "deliverable",
      thing_id: "assignment-today",
      block_type: "deliverable",
      content: "A2 實體展板",
      source_text: "需現場繳交 A2 展板",
      completed: false,
      scheduled_date: "2026-07-29",
    },
  ],
  assignment_details: [{
    id: "detail",
    thing_id: "assignment-today",
    submission_platform: "Moodle",
    submission_url: "https://moodle.example/assignment/42",
    delivery_specification: "A2 直式、300dpi、CMYK",
    filename_rule: "學號_姓名_期末",
  }],
  exam_details: [{
    id: "exam-detail",
    thing_id: "exam-tomorrow",
    scope: "包浩斯至後現代",
    room: "N棟 101",
    allowed_items: ["黑色原子筆"],
  }],
  item_links: [{
    id: "link",
    thing_id: "assignment-today",
    label: "繳交網址",
    url: "https://drive.example/final",
  }],
  item_attachments: [{
    id: "attachment",
    thing_id: "assignment-today",
    name: "規格範例.pdf",
    external_url: "https://files.example/spec.pdf",
  }],
  tags: [{ id: "tag-print", name: "印刷送件" }],
  thing_tags: [{ id: "relation", thing_id: "assignment-today", tag_id: "tag-print" }],
};
const schoolEvents = [{
  id: "school-add-drop",
  title: "加退選截止",
  description: "日間部學生適用",
  startDate: "2026-08-10",
  endDate: "2026-08-10",
  category: "add-drop",
  semester: "115-1",
  audience: ["daytime-undergraduate"],
  importance: "critical",
  userStatus: "pending",
  isHidden: false,
  sourceText: "學生選課加退選截止",
}, {
  id: "school-current",
  title: "校務活動週",
  description: "跨日活動",
  startDate: "2026-07-27",
  endDate: "2026-07-31",
  category: "school-event",
  semester: "115-1",
  audience: ["all"],
  importance: "normal",
  userStatus: "pending",
  isHidden: false,
}];

test("全域搜尋索引涵蓋作業、課程、老師、教室、考試與校務", () => {
  const expected = new Map([
    ["品牌識別手冊", "assignment-today"],
    ["林怡君老師", "course:course-design"],
    ["T棟 0802", "course:course-design"],
    ["drive.example/course-brand", "course:course-design"],
    ["每週三攜帶色票", "course:course-design"],
    ["包浩斯", "exam-tomorrow"],
    ["N棟 101", "exam-tomorrow"],
    ["加退選截止", "school-event:school-add-drop"],
  ]);
  for (const [query, id] of expected) {
    const result = selectGlobalSearchResults(snapshot, query, {
      schoolEvents,
      reference: REFERENCE,
    });
    assert.equal(result.items.some((item) => item.id === id), true, query);
  }
});

test("課表規則產生的課程節次可被日期自然語言與智慧視圖找到", () => {
  const agendaItems = [createAgendaItemViewModel({
    id: "course-occurrence",
    sourceId: "course-rule",
    sourceType: "timetable",
    title: "品牌設計課",
    subtitle: "T 棟 0802",
    startDate: "2026-07-29",
    startTime: "09:00",
    endTime: "11:00",
    courseId: "course-design",
    courseName: "品牌設計",
    route: "/courses/course-design",
    metadata: { thingType: "course-session" },
  })];
  const result = selectGlobalSearchResults(snapshot, "今天有哪些課", {
    agendaItems,
    reference: REFERENCE,
  });
  assert.deepEqual(result.items.map((item) => item.id), [
    "agenda:timetable:course-occurrence",
  ]);
  const today = selectSmartViewResults(snapshot, "today", {
    agendaItems,
    reference: REFERENCE,
  });
  assert.equal(today.items.some((item) => item.id === "agenda:timetable:course-occurrence"), true);
});

test("全文索引涵蓋備註、標籤、原始公告、網址、日期與交付規格", () => {
  for (const query of [
    "封面留白",
    "印刷送件",
    "原始公告",
    "drive.example/final",
    "2026-07-29",
    "7月29日",
    "300dpi",
    "規格範例.pdf",
    "需要上傳原始檔",
  ]) {
    const result = selectGlobalSearchResults(snapshot, query, { reference: REFERENCE });
    assert.equal(result.items.some((item) => item.id === "assignment-today"), true, query);
  }
});

test("搜尋索引不修改 canonical snapshot，且課程本體可獨立開啟", () => {
  const original = structuredClone(snapshot);
  const index = buildGlobalSearchIndex(snapshot, { schoolEvents });
  const course = index.find((item) => item.id === "course:course-design");
  assert.equal(course.route, "/courses/course-design");
  assert.deepEqual(snapshot, original);
});

test("十四個預設智慧視圖都有穩定 id 與可理解標籤", () => {
  assert.equal(DEFAULT_SMART_VIEWS.length, 14);
  assert.deepEqual(DEFAULT_SMART_VIEWS.map((view) => view.label), [
    "收件匣",
    "現在要做",
    "今天",
    "明天",
    "三天內",
    "本週",
    "下週",
    "等待中",
    "沒有日期",
    "逾期",
    "已完成",
    "最近新增",
    "最近修改",
    "需要實體交付",
  ]);
  assert.equal(new Set(DEFAULT_SMART_VIEWS.map((view) => view.id)).size, 14);
});

test("日期、狀態與交付智慧視圖使用同一份搜尋索引", () => {
  const cases = new Map([
    ["inbox", ["inbox"]],
    ["today", ["school-current", "assignment-today"]],
    ["tomorrow", ["school-current", "exam-tomorrow"]],
    ["three-days", ["school-current", "assignment-today", "exam-tomorrow"]],
    ["waiting", ["waiting"]],
    ["undated", ["undated"]],
    ["overdue", ["overdue"]],
    ["completed", ["completed"]],
    ["physical-delivery", ["assignment-today"]],
  ]);
  for (const [view, expected] of cases) {
    const result = selectSmartViewResults(snapshot, view, {
      schoolEvents,
      reference: REFERENCE,
    });
    assert.deepEqual(result.items.map((item) => item.entityId), expected, view);
  }
});

test("本週與下週以本地週一到週日計算且最近新增／修改排序穩定", () => {
  const thisWeek = selectSmartViewResults(snapshot, "this-week", {
    schoolEvents,
    reference: REFERENCE,
  });
  assert.deepEqual(thisWeek.items.map((item) => item.entityId), [
    "school-current",
    "overdue",
    "assignment-today",
    "exam-tomorrow",
  ]);
  const nextWeek = selectSmartViewResults(snapshot, "next-week", { reference: REFERENCE });
  assert.deepEqual(nextWeek.items.map((item) => item.entityId), ["waiting", "next-week"]);
  const recent = selectSmartViewResults(snapshot, "recent-created", { reference: REFERENCE });
  assert.equal(recent.items[0].entityId, "next-week");
  const modified = selectSmartViewResults(snapshot, "recent-updated", { reference: REFERENCE });
  assert.equal(modified.items[0].entityId, "next-week");
});

test("自訂智慧視圖可組合文字、類型、課程與未完成交付條件", () => {
  const custom = {
    id: "custom-brand",
    label: "本週品牌設計作業",
    conditions: {
      query: "品牌",
      types: ["assignment"],
      dateView: "this-week",
      courseId: "course-design",
      incompleteDeliverables: true,
    },
  };
  const result = selectSmartViewResults(snapshot, custom, { reference: REFERENCE });
  assert.deepEqual(result.items.map((item) => item.entityId), ["assignment-today"]);
});

test("儲存視圖會正規化、去重、限制數量且不寫入作業本體", () => {
  const before = structuredClone(snapshot.things);
  const saved = createSavedSmartView({
    label: "  需要   上傳原始檔  ",
    conditions: { query: "原始檔", types: ["assignment", "assignment"] },
  }, [], {
    generateId: () => "saved-1",
    now: "2026-07-29T12:00:00.000Z",
  });
  assert.equal(saved.label, "需要 上傳原始檔");
  assert.deepEqual(saved.conditions.types, ["assignment"]);
  assert.deepEqual(snapshot.things, before);
  assert.throws(() => createSavedSmartView({
    label: "需要 上傳原始檔",
    conditions: {},
  }, [saved]), /同名/);
  assert.deepEqual(removeSavedSmartView([saved], "saved-1"), []);
  assert.equal(normalizeSavedSmartViews(Array.from({ length: 40 }, (_, index) => ({
    id: `view-${index}`,
    label: `視圖 ${index}`,
  }))).length, 30);
});

test("自然語言查詢儲存時保留日期與類型語意，不把命令詞當全文", () => {
  const parsed = parseCommandQuery("本週品牌設計作業", { reference: REFERENCE });
  const conditions = smartViewConditionsFromCommandQuery(parsed);
  assert.equal(conditions.query, "品牌設計");
  assert.deepEqual(conditions.types, ["assignment"]);
  assert.equal(conditions.dateView, "this-week");

  const missingStart = smartViewConditionsFromCommandQuery(
    parseCommandQuery("尚未安排開始日", { reference: REFERENCE }),
  );
  assert.equal(missingStart.missingStartDate, true);
  assert.equal(missingStart.query, "");

  const unfinishedDelivery = smartViewConditionsFromCommandQuery(
    parseCommandQuery("仍有交付項目未完成", { reference: REFERENCE }),
  );
  assert.equal(unfinishedDelivery.incompleteDeliverables, true);

  const originalFile = smartViewConditionsFromCommandQuery(
    parseCommandQuery("需要上傳原始檔", { reference: REFERENCE }),
  );
  assert.equal(originalFile.query, "原始檔");
});

test("一萬筆歷史資料搜尋維持可用且不遺漏唯一結果", () => {
  const largeSnapshot = {
    courses: [],
    things: Array.from({ length: 10_000 }, (_, index) => ({
      id: `history-${index}`,
      type: "assignment",
      title: index === 9_999 ? "唯一命中：畢業展最終送件" : `歷史作業 ${index}`,
      status: index % 5 === 0 ? "completed" : "not-started",
      priority: "normal",
      due_date: "2026-12-31",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    })),
  };
  const started = performance.now();
  const result = selectGlobalSearchResults(largeSnapshot, "畢業展最終送件", {
    reference: REFERENCE,
  });
  const elapsed = performance.now() - started;
  assert.deepEqual(result.items.map((item) => item.entityId), ["history-9999"]);
  assert.ok(elapsed < 1_500, `10,000 筆搜尋耗時 ${elapsed.toFixed(1)}ms`);
});
