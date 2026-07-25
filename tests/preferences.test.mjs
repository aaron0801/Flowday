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
    courseSort: "最近到期",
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
    courseSort: "最近到期",
    preserveAssignmentFilters: true,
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
    courseSort: "最需要處理",
    preserveAssignmentFilters: false,
    pinnedCourseIds: [],
  });
  assert.deepEqual(loadPreferences(), {
    displayName: "Aaron",
    greetingEnabled: true,
    theme: "auto",
    assignmentSort: "最快到期",
    courseSort: "最需要處理",
    preserveAssignmentFilters: false,
    pinnedCourseIds: [],
  });
  delete globalThis.window;
});

test("損毀偏好會安全回退", () => {
  const storage = memoryStorage();
  storage.setItem(preferencesStorageKey, "{broken");
  globalThis.window = { localStorage: storage };
  assert.deepEqual(loadPreferences(), {});
  delete globalThis.window;
});
