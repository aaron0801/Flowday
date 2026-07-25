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
    assignmentSort: "優先度",
    assignmentViewMode: "compact",
    courseSort: "最近到期",
    courseViewMode: "compact",
    preserveAssignmentFilters: true,
    showOperationErrors: true,
    diagnosticRetentionDays: 30,
    pinnedCourseIds: ["course-a"],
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
  });
  assert.deepEqual(loadPreferences(), {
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
});

test("損毀偏好會安全回退", () => {
  const storage = memoryStorage();
  storage.setItem(preferencesStorageKey, "{broken");
  globalThis.window = { localStorage: storage };
  assert.deepEqual(loadPreferences(), {});
  delete globalThis.window;
});
