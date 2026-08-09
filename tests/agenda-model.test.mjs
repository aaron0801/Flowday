import test from "node:test";
import assert from "node:assert/strict";
import {
  agendaItemFromThing,
  agendaItemFromAssignment,
  agendaItemFromSchoolEvent,
  agendaItemsFromAssignmentTasks,
  buildAgendaItems,
  createAgendaItemViewModel,
  isAgendaItemViewModel,
} from "../js/agenda/model.js";

test("作業會轉成不修改正式 state 的 AgendaItemViewModel", () => {
  const assignment = {
    id: "a-1",
    courseId: "c-1",
    title: "期末模型",
    dueAt: "2026-07-31T23:59",
    status: "進行中",
    displayStatus: "進行中",
    priority: "高",
    progress: 40,
    estimatedMinutes: 150,
  };
  const before = structuredClone(assignment);
  const item = agendaItemFromAssignment(assignment, {
    course: { id: "c-1", name: "家具設計", color: "blue" },
  });
  assert.equal(item.id, "assignment:a-1");
  assert.equal(item.startDate, "2026-07-31");
  assert.equal(item.startTime, "23:59");
  assert.equal(item.courseName, "家具設計");
  assert.equal(item.route, "/assignments/a-1");
  assert.equal(item.dateRole, "due");
  assert.equal(item.metadata.estimatedMinutes, 150);
  assert.equal(isAgendaItemViewModel(item), true);
  assert.deepEqual(assignment, before);
});

test("沒有截止日的作業保留為無日期，不暗中使用今天", () => {
  const item = agendaItemFromAssignment({
    id: "a-undated",
    title: "閱讀報告",
    dueAt: "",
    status: "未開始",
  });
  assert.equal(item.hasDate, false);
  assert.equal(item.startDate, "");
  assert.equal(item.startTime, "");
  assert.match(item.accessibilityLabel, /未設定日期/);
});

test("排程子任務使用獨立 stable id，不複製成正式作業", () => {
  const items = agendaItemsFromAssignmentTasks({
    id: "a-1",
    title: "期末模型",
    courseId: "c-1",
    subtasks: [
      {
        id: "t-1",
        title: "模型上色",
        scheduledDate: "2026-07-29",
        plannedStartTime: "14:30",
        estimatedMinutes: 75,
        planOrder: 2,
        done: false,
      },
      { id: "t-2", title: "拍照", scheduledDate: null, done: false },
    ],
  }, {
    course: { name: "家具設計", color: "blue" },
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "assignment-task:t-1");
  assert.equal(items[0].startDate, "2026-07-29");
  assert.equal(items[0].startTime, "14:30");
  assert.equal(items[0].endTime, "15:45");
  assert.equal(items[0].allDay, false);
  assert.equal(items[0].metadata.assignmentId, "a-1");
  assert.equal(items[0].metadata.estimatedMinutes, 75);
  assert.equal(items[0].metadata.planOrder, 2);
});

test("校務多日事件保留完整日期區間與處理狀態", () => {
  const item = agendaItemFromSchoolEvent({
    id: "school-1",
    title: "加退選",
    startDate: "2026-09-14",
    endDate: "2026-09-18",
    allDay: true,
    category: "add-drop",
    importance: "critical",
    userStatus: "handled",
    academicYear: "115",
    semester: "115-1",
  });
  assert.equal(item.startDate, "2026-09-14");
  assert.equal(item.endDate, "2026-09-18");
  assert.equal(item.completed, true);
  assert.equal(item.route, "/school-calendar");
});

test("統一 Thing 的 snake_case 持久化欄位可直接建立 Agenda 投影", () => {
  const assignment = agendaItemFromThing({
    id: "thing-assignment",
    title: "視覺設計作業",
    type: "assignment",
    status: "in-progress",
    due_date: "2026-08-05",
    due_time: "23:59",
    course_id: "course-a",
    priority: "high",
    completed_at: null,
    revision: 4,
  });
  assert.equal(assignment.startDate, "2026-08-05");
  assert.equal(assignment.startTime, "23:59");
  assert.equal(assignment.dateRole, "due");
  assert.equal(assignment.categoryLabel, "作業");
  assert.equal(assignment.statusLabel, "進行中");
  assert.equal(assignment.courseId, "course-a");
  assert.equal(assignment.route, "/assignments/thing-assignment");

  const courseSession = agendaItemFromThing({
    id: "thing-course",
    title: "基礎設計",
    type: "course-session",
    status: "planned",
    start_date: "2026-08-06",
    start_time: "09:00",
    end_date: "2026-08-06",
    end_time: "11:00",
  });
  assert.equal(courseSession.startDate, "2026-08-06");
  assert.equal(courseSession.startTime, "09:00");
  assert.equal(courseSession.endTime, "11:00");
  assert.equal(courseSession.categoryLabel, "課程");
});

test("反向日期區間會拒絕，不讓錯誤事件進入時間視圖", () => {
  assert.throws(() => createAgendaItemViewModel({
    id: "bad-range",
    title: "錯誤日期",
    startDate: "2026-08-02",
    endDate: "2026-08-01",
  }), RangeError);
});

test("metadata 會複製並凍結，來源後續修改不會污染 ViewModel", () => {
  const metadata = { room: "N001" };
  const item = createAgendaItemViewModel({
    id: "thing-1",
    title: "討論",
    startDate: "2026-07-29",
    metadata,
  });
  metadata.room = "N999";
  assert.equal(item.metadata.room, "N001");
  assert.equal(Object.isFrozen(item.metadata), true);
  assert.equal(Object.isFrozen(item), true);
});

test("buildAgendaItems 預設不納入隱藏校務事件且可保留無日期作業", () => {
  const items = buildAgendaItems({
    courses: [{ id: "c-1", name: "英文", color: "green" }],
    assignments: [{
      id: "a-1",
      courseId: "c-1",
      title: "簡報",
      dueAt: "",
      status: "未開始",
      subtasks: [],
    }],
    schoolEvents: [
      {
        id: "visible",
        title: "開學",
        startDate: "2026-09-14",
        endDate: "2026-09-14",
        category: "class-start",
        importance: "high",
        userStatus: "pending",
        isHidden: false,
      },
      {
        id: "hidden",
        title: "隱藏事件",
        startDate: "2026-09-15",
        endDate: "2026-09-15",
        category: "other",
        importance: "low",
        userStatus: "pending",
        isHidden: true,
      },
    ],
  });
  assert.deepEqual(items.map((item) => item.id), [
    "assignment:a-1",
    "school-event:visible",
  ]);
});
