import test from "node:test";
import assert from "node:assert/strict";

import { FocusTimer, focusTimerSnapshot, formatFocusTime } from "../js/focus/timer.js";

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}

test("倒數以絕對時間計算，頁面切換與背景暫停不會讓計時變慢", () => {
  let now = 1_000_000;
  const storage = new MemoryStorage();
  const timer = new FocusTimer({ accountId: "account-a", storage, now: () => now });
  timer.start({ thingId: "thing-1", durationMinutes: 25 });
  now += 5 * 60 * 1000;
  const restored = new FocusTimer({ accountId: "account-a", storage, now: () => now });
  assert.equal(restored.snapshot().elapsedSeconds, 300);
  assert.equal(restored.snapshot().remainingSeconds, 1200);
});

test("暫停與繼續只累積實際運行時間", () => {
  let now = 2_000_000;
  const timer = new FocusTimer({ accountId: "account-a", storage: new MemoryStorage(), now: () => now });
  timer.start({ thingId: "thing-1", durationMinutes: 50 });
  now += 120_000;
  timer.pause();
  now += 600_000;
  assert.equal(timer.snapshot().elapsedSeconds, 120);
  timer.resume();
  now += 60_000;
  assert.equal(timer.snapshot().elapsedSeconds, 180);
});

test("正向計時完成後回傳可寫入正式資料的分鐘數", () => {
  let now = 3_000_000;
  const timer = new FocusTimer({ accountId: "account-a", storage: new MemoryStorage(), now: () => now });
  timer.start({ thingId: "thing-1", itemBlockId: "block-1", mode: "countup" });
  now += 61_000;
  const result = timer.finish();
  assert.equal(result.actualMinutes, 2);
  assert.equal(result.itemBlockId, "block-1");
  assert.equal(timer.snapshot().active, false);
});

test("不同帳號 namespace 不會讀到另一個人的計時狀態", () => {
  const storage = new MemoryStorage();
  const first = new FocusTimer({ accountId: "account-a", storage, now: () => 1_000 });
  const second = new FocusTimer({ accountId: "account-b", storage, now: () => 1_000 });
  first.start({ thingId: "thing-1", durationMinutes: 25 });
  assert.equal(second.snapshot().active, false);
});

test("損毀暫存安全回退且格式化不顯示 NaN", () => {
  const storage = new MemoryStorage();
  storage.setItem("flowday.focus-timer.v1.account-a", "{broken");
  const timer = new FocusTimer({ accountId: "account-a", storage });
  assert.equal(timer.snapshot().active, false);
  assert.equal(formatFocusTime(Number.NaN), "00:00");
  assert.equal(formatFocusTime(3661), "1:01:01");
  assert.equal(focusTimerSnapshot(null).active, false);
});
