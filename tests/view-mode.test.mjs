import test from "node:test";
import assert from "node:assert/strict";
import {
  captureVisibleAnchor,
  restoreVisibleAnchor,
} from "../js/utils/view-mode.js";

function card(id, top, bottom) {
  return {
    dataset: { assignmentId: id },
    getBoundingClientRect: () => ({ top, bottom }),
  };
}

test("顯示模式切換會記住第一張可見卡片", () => {
  const cards = [
    card("hidden", -120, -20),
    card("visible", 48, 160),
    card("next", 172, 284),
  ];
  const root = { querySelectorAll: () => cards };
  assert.deepEqual(
    captureVisibleAnchor(root, "[data-assignment-id]", "assignmentId"),
    { id: "visible", offset: 48 },
  );
});

test("顯示模式切換後以同一張卡片回復視線位置", () => {
  const cards = [card("visible", 112, 224)];
  const root = { querySelectorAll: () => cards };
  const calls = [];
  globalThis.requestAnimationFrame = (callback) => callback();
  globalThis.window = {
    scrollBy: (options) => calls.push(options),
  };
  restoreVisibleAnchor(
    root,
    "[data-assignment-id]",
    "assignmentId",
    { id: "visible", offset: 48 },
  );
  assert.deepEqual(calls, [{ top: 64, left: 0, behavior: "auto" }]);
  delete globalThis.requestAnimationFrame;
  delete globalThis.window;
});
