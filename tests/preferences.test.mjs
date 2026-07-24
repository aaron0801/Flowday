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

test("只持久化名稱、問候與主題", () => {
  globalThis.window = { localStorage: memoryStorage() };
  savePreferences({
    displayName: "小海",
    greetingEnabled: false,
    theme: "light",
    assignments: [{ id: "不得儲存" }],
  });
  const stored = JSON.parse(window.localStorage.getItem(preferencesStorageKey));
  assert.deepEqual(stored, {
    displayName: "小海",
    greetingEnabled: false,
    theme: "light",
  });
  delete globalThis.window;
});

test("重新載入偏好可取得相同值", () => {
  globalThis.window = { localStorage: memoryStorage() };
  savePreferences({ displayName: "Aaron", greetingEnabled: true, theme: "auto" });
  assert.deepEqual(loadPreferences(), {
    displayName: "Aaron",
    greetingEnabled: true,
    theme: "auto",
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
