import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("主要畫面只能透過 durable actions 修改正式資料", async () => {
  const files = [
    "js/modals/assignment-form.js",
    "js/modals/course-form.js",
    "js/modals/task-actions.js",
    "js/views/assignment-edit.js",
    "js/views/assignment-detail.js",
    "js/views/completed-assignments.js",
    "js/views/home.js",
    "js/views/quick-paste.js",
    "js/views/course-detail.js",
    "js/views/settings.js",
  ];
  for (const file of files) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(
      source,
      /from ["']\.\.\/state\.js["'][\s\S]{0,300}\b(createAssignment|updateAssignment|deleteAssignment|createCourse|updateCourse|deleteCourse|toggleSubtask|toggleDelivery|updatePreferences)\b/,
      `${file} 仍直接由記憶體 state 寫正式資料`,
    );
  }
});
