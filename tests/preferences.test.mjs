import test from "node:test";
import assert from "node:assert/strict";
import {
  loadPreferences,
  normalizePreferences,
  preferencesStorageKey,
  savePreferences,
} from "../js/utils/preferences.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

test("名稱會整理空白並限制 20 字", () => {
  const result = normalizePreferences({
    displayName: `  Aaron   ${"名".repeat(30)}  `,
    greetingEnabled: true,
    theme: "dark",
  });
  assert.equal(result.displayName.length, 20);
  assert.equal(result.displayName.startsWith("Aaron 名"), true);
});

test("只持久化裝置偏好，不持久化作業資料", () => {
  globalThis.window = { localStorage: memoryStorage() };
  savePreferences({
    displayName: "小海",
    greetingEnabled: false,
    theme: "light",
    assignmentSort: "優先度",
    assignmentViewMode: "compact",
    courseSort: "最近到期",
    courseViewMode: "compact",
    preserveAssignmentFilters: true,
    pinnedCourseIds: ["course-a", "course-a"],
    assignments: [{ id: "不得儲存" }],
  });
  const stored = JSON.parse(window.localStorage.getItem(preferencesStorageKey));
  assert.deepEqual(stored, {
    displayName: "小海",
    greetingEnabled: false,
    theme: "light",
    fontSize: "standard",
    reduceMotion: false,
    timeZone: "system",
    dateFormat: "month-day",
    weekStart: "monday",
    defaultDeadline: "23:59",
    summaryNotifications: {
      morningEnabled: true,
      morningTime: "08:00",
      eveningEnabled: true,
      eveningTime: "20:00",
      weeklyEnabled: true,
      weeklyWeekday: 1,
      weeklyTime: "08:00",
    },
    homeModules: {
      brief: true,
      preclass: true,
      focus: true,
      today: true,
      tomorrow: true,
      schoolReminders: true,
      overdue: true,
      upcoming: true,
      weekImportant: true,
    },
    courseColorMode: "standard",
    parserPersonalRules: [],
    courseAliases: [],
    assignmentSort: "優先度",
    assignmentViewMode: "compact",
    courseSort: "最近到期",
    courseViewMode: "compact",
    preserveAssignmentFilters: true,
    showOperationErrors: true,
    diagnosticRetentionDays: 30,
    pinnedCourseIds: ["course-a"],
    savedSmartViews: [],
  });
  delete globalThis.window;
});

test("重新載入偏好可取得相同值", () => {
  globalThis.window = { localStorage: memoryStorage() };
  savePreferences({
    displayName: "Aaron",
    greetingEnabled: true,
    theme: "auto",
    assignmentSort: "最快到期",
    assignmentViewMode: "detailed",
    courseSort: "最需要處理",
    courseViewMode: "detailed",
    preserveAssignmentFilters: false,
    showOperationErrors: true,
    diagnosticRetentionDays: 30,
    pinnedCourseIds: [],
    savedSmartViews: [],
  });
  assert.deepEqual(loadPreferences(), {
    displayName: "Aaron",
    greetingEnabled: true,
    theme: "auto",
    fontSize: "standard",
    reduceMotion: false,
    timeZone: "system",
    dateFormat: "month-day",
    weekStart: "monday",
    defaultDeadline: "23:59",
    summaryNotifications: {
      morningEnabled: true,
      morningTime: "08:00",
      eveningEnabled: true,
      eveningTime: "20:00",
      weeklyEnabled: true,
      weeklyWeekday: 1,
      weeklyTime: "08:00",
    },
    homeModules: {
      brief: true,
      preclass: true,
      focus: true,
      today: true,
      tomorrow: true,
      schoolReminders: true,
      overdue: true,
      upcoming: true,
      weekImportant: true,
    },
    courseColorMode: "standard",
    parserPersonalRules: [],
    courseAliases: [],
    assignmentSort: "最快到期",
    assignmentViewMode: "detailed",
    courseSort: "最需要處理",
    courseViewMode: "detailed",
    preserveAssignmentFilters: false,
    showOperationErrors: true,
    diagnosticRetentionDays: 30,
    pinnedCourseIds: [],
    savedSmartViews: [],
  });
  delete globalThis.window;
});

test("舊版偏好會補上兩種顯示模式且保留既有設定", () => {
  const migrated = normalizePreferences({
    displayName: "小海",
    theme: "dark",
    courseSort: "最近到期",
  });
  assert.equal(migrated.displayName, "小海");
  assert.equal(migrated.theme, "dark");
  assert.equal(migrated.courseSort, "最近到期");
  assert.equal(migrated.assignmentViewMode, "detailed");
  assert.equal(migrated.courseViewMode, "detailed");
  assert.equal(migrated.showOperationErrors, true);
  assert.equal(migrated.diagnosticRetentionDays, 30);
  assert.deepEqual(migrated.savedSmartViews, []);
  assert.equal(migrated.weekStart, "monday");
  assert.equal(migrated.defaultDeadline, "23:59");
  assert.equal(migrated.fontSize, "standard");
  assert.equal(migrated.summaryNotifications.weeklyWeekday, 1);
});

test("v0.4 個人偏好會正規化且不清除既有名稱、主題與智慧檢視", () => {
  const result = normalizePreferences({
    displayName: "小海",
    theme: "dark",
    savedSmartViews: [{ id: "view-1", label: "本週高優先", conditions: { query: "高優先" } }],
    fontSize: "extra-large",
    reduceMotion: true,
    timeZone: "Asia/Taipei",
    dateFormat: "iso",
    weekStart: "sunday",
    defaultDeadline: "18:30",
    homeModules: { schoolReminders: false },
    courseColorMode: "high-contrast",
    courseAliases: [
      { alias: " 視傳 ", courseId: "course-design" },
      { alias: "視傳", courseId: "duplicate" },
      { alias: "", courseId: "course-empty" },
    ],
    parserPersonalRules: [
      { trigger: " 期末提案 ", instruction: " 確認是否包含展板 " },
      { trigger: "期末提案", instruction: "確認是否包含展板" },
    ],
    summaryNotifications: {
      morningEnabled: false,
      morningTime: "07:45",
      eveningEnabled: true,
      eveningTime: "99:99",
      weeklyEnabled: false,
      weeklyWeekday: 6,
      weeklyTime: "09:30",
    },
  });
  assert.equal(result.displayName, "小海");
  assert.equal(result.theme, "dark");
  assert.equal(result.savedSmartViews[0].id, "view-1");
  assert.equal(result.fontSize, "extra-large");
  assert.equal(result.reduceMotion, true);
  assert.equal(result.timeZone, "Asia/Taipei");
  assert.equal(result.dateFormat, "iso");
  assert.equal(result.weekStart, "sunday");
  assert.equal(result.defaultDeadline, "18:30");
  assert.equal(result.homeModules.schoolReminders, false);
  assert.equal(result.homeModules.focus, true);
  assert.equal(result.courseColorMode, "high-contrast");
  assert.deepEqual(result.courseAliases, [{ alias: "視傳", courseId: "course-design" }]);
  assert.deepEqual(result.parserPersonalRules, [{ trigger: "期末提案", instruction: "確認是否包含展板" }]);
  assert.deepEqual(result.summaryNotifications, {
    morningEnabled: false,
    morningTime: "07:45",
    eveningEnabled: true,
    eveningTime: "20:00",
    weeklyEnabled: false,
    weeklyWeekday: 6,
    weeklyTime: "09:30",
  });
});

test("不合法的時區、日期格式與時間會安全回退", () => {
  const result = normalizePreferences({
    timeZone: "Mars/Olympus",
    dateFormat: "taiwan-only",
    weekStart: "friday",
    defaultDeadline: "25:61",
    fontSize: "tiny",
    courseColorMode: "rainbow",
  });
  assert.equal(result.timeZone, "system");
  assert.equal(result.dateFormat, "month-day");
  assert.equal(result.weekStart, "monday");
  assert.equal(result.defaultDeadline, "23:59");
  assert.equal(result.fontSize, "standard");
  assert.equal(result.courseColorMode, "standard");
});

test("損毀偏好會安全回退", () => {
  const storage = memoryStorage();
  storage.setItem(preferencesStorageKey, "{broken");
  globalThis.window = { localStorage: storage };
  assert.deepEqual(loadPreferences(), {});
  delete globalThis.window;
});
