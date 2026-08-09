import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  quickPasteNeedsInbox,
  quickPasteSummaryHeading,
} from "../js/parser/quick-paste-policy.js";
import {
  cancelledQuickPasteTask,
  createQuickPasteParseTask,
} from "../js/parser/quick-paste-worker-client.js";

class FakeWorker {
  static instances = [];

  constructor(url, options) {
    this.url = url;
    this.options = options;
    this.listeners = new Map();
    this.terminated = false;
    this.posted = null;
    FakeWorker.instances.push(this);
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  removeEventListener(type, listener) {
    if (this.listeners.get(type) === listener) this.listeners.delete(type);
  }

  postMessage(value) {
    this.posted = structuredClone(value);
  }

  terminate() {
    this.terminated = true;
  }

  emit(type, value) {
    this.listeners.get(type)?.(value);
  }
}

test("課程通知、校務通知與未知內容預設先進收件匣", () => {
  for (const type of ["course-notice", "school-notice", "unknown"]) {
    assert.equal(quickPasteNeedsInbox({ intent: { type }, shouldCreate: true }), true);
  }
  assert.equal(quickPasteNeedsInbox({ intent: { type: "create" }, shouldCreate: false }), true);
  assert.equal(quickPasteNeedsInbox({ intent: { type: "create" }, shouldCreate: true }), false);
  assert.equal(
    quickPasteSummaryHeading({ intent: { type: "course-notice" }, shouldCreate: false }, 1),
    "已整理 1 份候選內容",
  );
  assert.equal(
    quickPasteSummaryHeading({ intent: { type: "create" }, shouldCreate: true }, 2),
    "看起來包含 2 份作業",
  );
});

test("可取消 Parser task 會真正終止 Worker 並保留取消結果", async () => {
  FakeWorker.instances.length = 0;
  const task = createQuickPasteParseTask({
    sourceText: "老師公告改到下週再說",
  }, {
    WorkerCtor: FakeWorker,
    workerUrl: "worker.js",
  });
  const worker = FakeWorker.instances[0];
  assert.equal(worker.options.type, "module");
  assert.equal(worker.posted.sourceText, "老師公告改到下週再說");
  assert.equal(task.cancel("user-cancelled"), true);
  const result = await task.promise;
  assert.equal(cancelledQuickPasteTask(result), true);
  assert.equal(result.reason, "user-cancelled");
  assert.equal(worker.terminated, true);
  assert.equal(task.cancel("again"), false);
});

test("Parser Worker 完成後回傳純資料並自動結束", async () => {
  FakeWorker.instances.length = 0;
  const task = createQuickPasteParseTask({ sourceText: "下週交模型" }, {
    WorkerCtor: FakeWorker,
    workerUrl: "worker.js",
  });
  const worker = FakeWorker.instances[0];
  worker.emit("message", {
    data: {
      id: task.id,
      status: "complete",
      result: { assignments: [{ title: { value: "模型" } }] },
    },
  });
  const result = await task.promise;
  assert.equal(result.status, "complete");
  assert.equal(result.result.assignments[0].title.value, "模型");
  assert.equal(worker.terminated, true);
});

test("路由或 timeout 的 AbortSignal 會終止 Worker 並回傳可辨識錯誤", async () => {
  FakeWorker.instances.length = 0;
  const controller = new AbortController();
  const task = createQuickPasteParseTask({ sourceText: "很長的公告" }, {
    WorkerCtor: FakeWorker,
    workerUrl: "worker.js",
    signal: controller.signal,
  });
  const worker = FakeWorker.instances[0];
  controller.abort("timeout");
  await assert.rejects(task.promise, (error) => error.name === "TimeoutError");
  assert.equal(worker.terminated, true);
});

test("快速貼上摘要以收件匣為主要操作，強制建立另行二次確認", async () => {
  const source = await readFile(new URL("../js/views/quick-paste.js", import.meta.url), "utf8");
  assert.match(source, /data-summary-inbox/);
  assert.match(source, /加入收件匣/);
  assert.match(source, /data-summary-force-create/);
  assert.match(source, /仍要建立成作業/);
  assert.match(source, /buildInboxCreatePlan/);
  assert.match(source, /setNavigationGuard\(null\)/);
  assert.match(source, /source\.readOnly = enabled/);
});

test("快速貼上 Worker 與 policy 都納入離線 App Shell", async () => {
  const worker = await readFile(new URL("../service-worker.js", import.meta.url), "utf8");
  for (const path of [
    "./js/parser/quick-paste-policy.js",
    "./js/parser/quick-paste-worker-client.js",
    "./js/parser/quick-paste-worker.js",
  ]) {
    assert.match(worker, new RegExp(path.replaceAll(".", "\\.")));
  }
});
